-- Correzione: la guardia delle scadenze (gest_scadenze_guardia) lascia cambiare i campi di collegamento alla Contabilità
-- solo alle funzioni di sistema (gest.sistema = '1'), come fa già gest_cont_scrivi_competenza. Le due funzioni che scrivono
-- vengono ridefinite con quel passaggio intorno all'UPDATE. Nient'altro cambia.

-- Collega una scadenza a una voce in competenza che esiste già. Una voce sta con una scadenza sola.
CREATE OR REPLACE FUNCTION public.gest_associa_scadenza_competenza(_scadenza_id UUID, _chiave TEXT, _movimento_id TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _s public.gest_scadenze; _mov JSONB; _altra UUID; _prima TEXT;
BEGIN
  IF NOT public.has_permission(auth.uid(), 'gestionale', 'write') THEN RAISE EXCEPTION 'Permesso negato.'; END IF;
  SELECT * INTO _s FROM public.gest_scadenze WHERE id = _scadenza_id FOR NO KEY UPDATE;
  IF NOT FOUND OR _s.annullata_il IS NOT NULL THEN RAISE EXCEPTION 'Scadenza non trovata.'; END IF;
  IF _s.contabilita_movimento_id IS NOT NULL THEN RAISE EXCEPTION 'Questa scadenza è già collegata a una voce della Contabilità.'; END IF;
  SELECT m INTO _mov FROM public.contabilita_state c, jsonb_array_elements(c.data->'movements') m
    WHERE c.key = _chiave AND m->>'id' = _movimento_id LIMIT 1;
  IF _mov IS NULL THEN RAISE EXCEPTION 'La voce non c''è più in Contabilità: aggiorna l''elenco.'; END IF;
  IF _mov->>'status' IS DISTINCT FROM 'previsto' THEN RAISE EXCEPTION 'La voce non è più in competenza (risulta già in cassa).'; END IF;
  SELECT s.id INTO _altra FROM public.gest_scadenze s
    WHERE s.contabilita_movimento_id::text = _movimento_id AND s.annullata_il IS NULL AND s.id <> _scadenza_id LIMIT 1;
  IF _altra IS NOT NULL THEN RAISE EXCEPTION 'Questa voce è già collegata a un''altra scadenza.'; END IF;
  _prima := COALESCE(current_setting('gest.sistema', true), '');
  PERFORM set_config('gest.sistema', '1', true);
  UPDATE public.gest_scadenze SET contabilita_movimento_id = _movimento_id, contabilita_key = _chiave WHERE id = _scadenza_id;
  PERFORM set_config('gest.sistema', _prima, true);
END $$;

-- Toglie un collegamento fatto per errore. Non si può più dopo che la banca ha registrato un pagamento su quella scadenza.
CREATE OR REPLACE FUNCTION public.gest_scollega_scadenza_competenza(_scadenza_id UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _prima TEXT;
BEGIN
  IF NOT public.has_permission(auth.uid(), 'gestionale', 'write') THEN RAISE EXCEPTION 'Permesso negato.'; END IF;
  IF EXISTS (SELECT 1 FROM public.gest_pagamenti p WHERE p.scadenza_id = _scadenza_id AND p.origine = 'banca') THEN
    RAISE EXCEPTION 'La banca ha già registrato un pagamento su questa scadenza: il collegamento non si toglie più.';
  END IF;
  _prima := COALESCE(current_setting('gest.sistema', true), '');
  PERFORM set_config('gest.sistema', '1', true);
  UPDATE public.gest_scadenze SET contabilita_movimento_id = NULL, contabilita_key = NULL
    WHERE id = _scadenza_id AND contabilita_movimento_id IS NOT NULL;
  PERFORM set_config('gest.sistema', _prima, true);
END $$;

