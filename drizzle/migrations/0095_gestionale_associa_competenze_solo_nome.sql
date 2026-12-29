-- Il numero di fattura NON va nel nome della voce: associando, la descrizione diventa il solo nome dello scadenzario
-- («ASSOCIAZIONE XXX») e il numero resta nel suo campo «N° Fattura». Si ridefinisce la sola funzione di associazione.
-- In coda: le voci già associate oggi con la regola di prima perdono la coda « - FATTURA n» dalla descrizione.
-- Si toccano solo le voci che hanno «gestionalePrima» (cioè associate a mano); importi, date e stato restano uguali.

CREATE OR REPLACE FUNCTION public.gest_associa_scadenza_competenza(_scadenza_id UUID, _chiave TEXT, _movimento_id TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _s public.gest_scadenze; _d public.gest_documenti; _mov JSONB; _altra UUID; _prima TEXT; _stato JSONB;
  _nome TEXT; _numero TEXT; _sigla TEXT; _cosa TEXT; _nuova JSONB;
BEGIN
  IF NOT public.has_permission(auth.uid(), 'gestionale', 'write') THEN RAISE EXCEPTION 'Permesso negato.'; END IF;
  SELECT * INTO _s FROM public.gest_scadenze WHERE id = _scadenza_id FOR NO KEY UPDATE;
  IF NOT FOUND OR _s.annullata_il IS NOT NULL THEN RAISE EXCEPTION 'Scadenza non trovata.'; END IF;
  IF _s.contabilita_movimento_id IS NOT NULL THEN RAISE EXCEPTION 'Questa scadenza è già collegata a una voce della Contabilità.'; END IF;
  SELECT c.data INTO _stato FROM public.contabilita_state c WHERE c.key = _chiave FOR UPDATE;
  SELECT m INTO _mov FROM jsonb_array_elements(COALESCE(_stato->'movements', '[]'::jsonb)) m WHERE m->>'id' = _movimento_id LIMIT 1;
  IF _mov IS NULL THEN RAISE EXCEPTION 'La voce non c''è più in Contabilità: aggiorna l''elenco.'; END IF;
  IF _mov->>'status' IS DISTINCT FROM 'previsto' THEN RAISE EXCEPTION 'La voce non è più in competenza (risulta già in cassa).'; END IF;
  SELECT s.id INTO _altra FROM public.gest_scadenze s
    WHERE s.contabilita_movimento_id::text = _movimento_id AND s.annullata_il IS NULL AND s.id <> _scadenza_id LIMIT 1;
  IF _altra IS NOT NULL THEN RAISE EXCEPTION 'Questa voce è già collegata a un''altra scadenza.'; END IF;

  -- Nome e numero come stanno nello scadenzario.
  IF _s.documento_id IS NOT NULL THEN SELECT * INTO _d FROM public.gest_documenti WHERE id = _s.documento_id; END IF;
  _nome := btrim(COALESCE(_d.intestatario->>'ragione_sociale', (SELECT ragione_sociale FROM public.gest_anagrafiche WHERE id = _s.anagrafica_id), _s.intestatario, ''));
  IF _s.documento_id IS NULL THEN
    -- rata di Mexal: il riferimento è «FE 679» (sigla e numero); l'anno è quello della data del documento
    _sigla := upper(split_part(btrim(COALESCE(_s.riferimento, '')), ' ', 1));
    _numero := btrim(regexp_replace(btrim(COALESCE(_s.riferimento, '')), '^\S+\s+', ''));
    IF _numero <> '' AND _s.riferimento_data IS NOT NULL AND btrim(_s.riferimento_data::text) <> '' THEN
      _numero := _numero || '/' || left(btrim(_s.riferimento_data::text), 4);
    END IF;
    _cosa := CASE WHEN _sigla IN ('NE', 'NR', 'NC') OR _s.importo < 0 THEN 'NOTA DI CREDITO' ELSE 'FATTURA' END;
  ELSE
    _numero := CASE WHEN _s.verso = 'pagamento' AND NULLIF(btrim(_d.riferimento_esterno), '') IS NOT NULL THEN btrim(_d.riferimento_esterno)
               ELSE _d.numero || CASE WHEN _d.serie <> '' THEN '/' || _d.serie ELSE '' END || '/' || _d.anno END;
    _cosa := CASE WHEN _d.tipo IN ('nota_credito', 'nota_credito_fornitore') THEN 'NOTA DI CREDITO' ELSE 'FATTURA' END;
  END IF;

  IF _nome <> '' THEN
    _nuova := _mov
      || jsonb_build_object(
           'description', upper(_nome),
           'gestionalePrima', jsonb_build_object('description', _mov->'description', 'invoiceNumber', _mov->'invoiceNumber'),
           '_u', ceil(extract(epoch FROM clock_timestamp()) * 1000))
      || CASE WHEN _numero <> '' THEN jsonb_build_object('invoiceNumber', _numero) ELSE '{}'::jsonb END;
    _stato := jsonb_set(_stato, '{movements}', (
      SELECT jsonb_agg(CASE WHEN x.m->>'id' = _movimento_id THEN _nuova ELSE x.m END ORDER BY x.n)
      FROM jsonb_array_elements(_stato->'movements') WITH ORDINALITY AS x(m, n)));
    UPDATE public.contabilita_state SET data = _stato, updated_by = auth.uid(), updated_at = clock_timestamp() WHERE key = _chiave;
  END IF;

  _prima := COALESCE(current_setting('gest.sistema', true), '');
  PERFORM set_config('gest.sistema', '1', true);
  UPDATE public.gest_scadenze SET contabilita_movimento_id = _movimento_id, contabilita_key = _chiave WHERE id = _scadenza_id;
  PERFORM set_config('gest.sistema', _prima, true);
END $$;


UPDATE public.contabilita_state c
SET data = jsonb_set(c.data, '{movements}', (
      SELECT jsonb_agg(
        CASE WHEN x.m ? 'gestionalePrima' AND x.m->>'description' ~ '\s+-\s+(FATTURA|NOTA DI CREDITO)\s'
             THEN x.m || jsonb_build_object(
                    'description', btrim(regexp_replace(x.m->>'description', '\s+-\s+(FATTURA|NOTA DI CREDITO)\s.*$', '')),
                    '_u', ceil(extract(epoch FROM clock_timestamp()) * 1000))
             ELSE x.m END ORDER BY x.n)
      FROM jsonb_array_elements(c.data->'movements') WITH ORDINALITY AS x(m, n))),
    updated_at = clock_timestamp()
WHERE EXISTS (
  SELECT 1 FROM jsonb_array_elements(COALESCE(c.data->'movements', '[]'::jsonb)) m
  WHERE m ? 'gestionalePrima' AND m->>'description' ~ '\s+-\s+(FATTURA|NOTA DI CREDITO)\s');
