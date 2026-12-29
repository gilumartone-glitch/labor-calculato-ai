-- Associare a mano le scadenze rimaste fuori dalla Contabilità (quasi tutte arrivate da Mexal) alle voci in competenza
-- che in Contabilità ci sono GIÀ, invece di crearne di nuove. Sezione temporanea: serve una volta, al passaggio.
-- Nessun dato viene cancellato: si scrivono solo i due campi di collegamento della scadenza (contabilita_movimento_id, contabilita_key).
-- La Contabilità (contabilita_state) viene soltanto letta.

-- Quali voci sono già collegate a una scadenza: servono a non proporle due volte.
CREATE FUNCTION public.gest_competenze_collegate()
RETURNS TABLE (scadenza_id UUID, movimento_id TEXT, chiave TEXT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_permission(auth.uid(), 'gestionale', 'read') THEN RAISE EXCEPTION 'Permesso negato.'; END IF;
  RETURN QUERY SELECT s.id, s.contabilita_movimento_id::text, s.contabilita_key::text
    FROM public.gest_scadenze s WHERE s.contabilita_movimento_id IS NOT NULL AND s.annullata_il IS NULL;
END $$;

-- Collega una scadenza a una voce in competenza che esiste già. Una voce sta con una scadenza sola.
CREATE FUNCTION public.gest_associa_scadenza_competenza(_scadenza_id UUID, _chiave TEXT, _movimento_id TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _s public.gest_scadenze; _mov JSONB; _altra UUID;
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
  UPDATE public.gest_scadenze SET contabilita_movimento_id = _movimento_id, contabilita_key = _chiave WHERE id = _scadenza_id;
END $$;

-- Toglie un collegamento fatto per errore. Non si può più dopo che la banca ha registrato un pagamento su quella scadenza.
CREATE FUNCTION public.gest_scollega_scadenza_competenza(_scadenza_id UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_permission(auth.uid(), 'gestionale', 'write') THEN RAISE EXCEPTION 'Permesso negato.'; END IF;
  IF EXISTS (SELECT 1 FROM public.gest_pagamenti p WHERE p.scadenza_id = _scadenza_id AND p.origine = 'banca') THEN
    RAISE EXCEPTION 'La banca ha già registrato un pagamento su questa scadenza: il collegamento non si toglie più.';
  END IF;
  UPDATE public.gest_scadenze SET contabilita_movimento_id = NULL, contabilita_key = NULL
    WHERE id = _scadenza_id AND contabilita_movimento_id IS NOT NULL;
END $$;

REVOKE ALL ON FUNCTION public.gest_competenze_collegate() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.gest_associa_scadenza_competenza(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.gest_scollega_scadenza_competenza(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gest_competenze_collegate() TO authenticated;
GRANT EXECUTE ON FUNCTION public.gest_associa_scadenza_competenza(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.gest_scollega_scadenza_competenza(UUID) TO authenticated;
