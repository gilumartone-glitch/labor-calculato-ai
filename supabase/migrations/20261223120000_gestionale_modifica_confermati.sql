-- =====================================================================
-- Preventivi e conferme d'ordine: modificare il documento che ha già il numero,
-- invece di doverne creare uno nuovo.
-- 1) FUNZIONE ESISTENTE MODIFICATA: gest_fn_riga_guardia (il controllo sulle righe dei
--    documenti). Resta identica, con una sola aggiunta: quando la modifica arriva da una
--    funzione del Gestionale (gest.sistema = '1') non pretende che il documento sia in bozza.
--    Per tutto il resto — bozze, fatture, DDT, modifiche fatte direttamente — non cambia nulla:
--    le righe di un documento confermato continuano a non potersi toccare da fuori.
-- 2) FUNZIONE NUOVA: gest_modifica_documento. Riscrive testata e righe di UN preventivo o di
--    UNA conferma d'ordine confermati, tenendo numero, anno e data. Mai fatture, note di
--    credito, DDT o documenti dei fornitori. Si rifiuta se dal documento ne è già nato un
--    altro (ordine dal preventivo, DDT o fattura dall'ordine): si modifica quello.
-- Nessuna tabella, colonna o policy viene creata o modificata; applicando la migrazione nessun
-- dato cambia. Ogni modifica fatta poi con la funzione resta nello storico (trigger esistenti).
-- =====================================================================
CREATE OR REPLACE FUNCTION public.gest_fn_riga_guardia() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  _stato TEXT;
  _doc UUID := CASE WHEN TG_OP = 'DELETE' THEN OLD.documento_id ELSE NEW.documento_id END;
  _sistema BOOLEAN := COALESCE(current_setting('gest.sistema', true), '') = '1';
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.documento_id IS DISTINCT FROM OLD.documento_id THEN
    RAISE EXCEPTION 'Una riga non può essere spostata su un altro documento.';
  END IF;
  SELECT stato INTO _stato FROM public.gest_documenti WHERE id = _doc FOR UPDATE;
  IF _stato IS DISTINCT FROM 'bozza' AND NOT _sistema THEN
    RAISE EXCEPTION 'Le righe si modificano solo sui documenti in bozza.';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  IF NEW.tipo_riga = 'nota' THEN
    NEW.quantita := 0;
    NEW.prezzo_unitario := 0;
    NEW.sconto_pct := 0;
    NEW.aliquota_id := NULL;
    NEW.importo := 0;
  ELSE
    NEW.importo := round(NEW.quantita * NEW.prezzo_unitario * (1 - NEW.sconto_pct / 100), 2);
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- _testata: solo le chiavi presenti vengono scritte. _righe: l'elenco completo delle righe,
-- nell'ordine voluto; quelle con «id» si aggiornano, le altre nascono, quelle non elencate si tolgono.
CREATE FUNCTION public.gest_modifica_documento(_documento_id UUID, _testata JSONB, _righe JSONB)
RETURNS public.gest_documenti
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _d public.gest_documenti;
  _a public.gest_anagrafiche;
  _figlio public.gest_documenti;
  _r JSONB;
  _pos INTEGER := 0;
  _id UUID;
  _tenute UUID[] := '{}';
  _t JSONB := COALESCE(_testata, '{}'::jsonb);
BEGIN
  IF NOT public.has_permission(auth.uid(), 'gestionale', 'write') THEN
    RAISE EXCEPTION 'Permesso negato.';
  END IF;
  SELECT * INTO _d FROM public.gest_documenti WHERE id = _documento_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Documento non trovato.';
  END IF;
  IF _d.tipo NOT IN ('preventivo', 'ordine') THEN
    RAISE EXCEPTION 'Dopo la conferma si modificano solo preventivi e conferme d''ordine.';
  END IF;
  IF _d.stato <> 'confermato' THEN
    RAISE EXCEPTION 'Il documento è %.', _d.stato;
  END IF;
  SELECT * INTO _figlio FROM public.gest_documenti
  WHERE origine_id = _documento_id AND stato <> 'annullato' ORDER BY created_at LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Da questo documento è già nato un altro documento (%): modifica quello, oppure annullalo prima.',
      CASE _figlio.tipo WHEN 'ordine' THEN 'conferma d''ordine' WHEN 'ddt' THEN 'DDT' ELSE _figlio.tipo END
      || CASE WHEN _figlio.numero IS NULL THEN ' in bozza' ELSE ' n. ' || _figlio.numero || '/' || _figlio.anno END;
  END IF;
  IF _righe IS NULL OR jsonb_typeof(_righe) <> 'array'
     OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_righe) e WHERE COALESCE(e->>'tipo_riga', 'libera') <> 'nota') THEN
    RAISE EXCEPTION 'Il documento non ha righe.';
  END IF;
  IF _t ? 'anagrafica_id' AND NULLIF(_t->>'anagrafica_id', '') IS NULL THEN
    RAISE EXCEPTION 'Manca il cliente.';
  END IF;

  PERFORM set_config('gest.sistema', '1', true);

  UPDATE public.gest_documenti SET
    anagrafica_id           = CASE WHEN _t ? 'anagrafica_id' THEN (_t->>'anagrafica_id')::UUID ELSE anagrafica_id END,
    oggetto                 = CASE WHEN _t ? 'oggetto' THEN _t->>'oggetto' ELSE oggetto END,
    riferimento_esterno     = CASE WHEN _t ? 'riferimento_esterno' THEN _t->>'riferimento_esterno' ELSE riferimento_esterno END,
    data_esterna            = CASE WHEN _t ? 'data_esterna' THEN NULLIF(_t->>'data_esterna', '')::DATE ELSE data_esterna END,
    pagamento               = CASE WHEN _t ? 'pagamento' THEN _t->>'pagamento' ELSE pagamento END,
    condizione_pagamento_id = CASE WHEN _t ? 'condizione_pagamento_id' THEN NULLIF(_t->>'condizione_pagamento_id', '')::UUID ELSE condizione_pagamento_id END,
    validita_giorni         = CASE WHEN _t ? 'validita_giorni' THEN NULLIF(_t->>'validita_giorni', '')::INTEGER ELSE validita_giorni END,
    consegna_prevista       = CASE WHEN _t ? 'consegna_prevista' THEN NULLIF(_t->>'consegna_prevista', '')::DATE ELSE consegna_prevista END,
    destinazione            = CASE WHEN _t ? 'destinazione' THEN _t->>'destinazione' ELSE destinazione END,
    note                    = CASE WHEN _t ? 'note' THEN _t->>'note' ELSE note END,
    note_interne            = CASE WHEN _t ? 'note_interne' THEN _t->>'note_interne' ELSE note_interne END,
    cig                     = CASE WHEN _t ? 'cig' THEN _t->>'cig' ELSE cig END,
    cup                     = CASE WHEN _t ? 'cup' THEN _t->>'cup' ELSE cup END,
    esigibilita_iva         = CASE WHEN _t ? 'esigibilita_iva' AND _t->>'esigibilita_iva' IN ('I','D','S') THEN _t->>'esigibilita_iva' ELSE esigibilita_iva END,
    produzione              = CASE WHEN _t ? 'produzione' THEN _t->>'produzione' ELSE produzione END,
    ordine_cliente_tipo     = CASE WHEN _t ? 'ordine_cliente_tipo' THEN _t->>'ordine_cliente_tipo' ELSE ordine_cliente_tipo END
  WHERE id = _documento_id
  RETURNING * INTO _d;

  -- cliente cambiato: la fotografia dell'intestatario segue il cliente nuovo
  IF _t ? 'anagrafica_id' THEN
    SELECT * INTO _a FROM public.gest_anagrafiche WHERE id = _d.anagrafica_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Cliente non trovato.';
    END IF;
    UPDATE public.gest_documenti SET intestatario = jsonb_build_object(
        'codice', _a.codice, 'ragione_sociale', _a.ragione_sociale, 'partita_iva', _a.partita_iva,
        'codice_fiscale', _a.codice_fiscale, 'codice_sdi', _a.codice_sdi, 'pec', _a.pec,
        'indirizzo', _a.indirizzo, 'cap', _a.cap, 'citta', _a.citta, 'provincia', _a.provincia, 'nazione', _a.nazione)
    WHERE id = _documento_id;
  END IF;

  FOR _r IN SELECT e FROM jsonb_array_elements(_righe) e LOOP
    _pos := _pos + 1;
    _id := NULLIF(_r->>'id', '')::UUID;
    IF COALESCE(btrim(_r->>'descrizione'), '') = '' THEN
      RAISE EXCEPTION 'La riga % non ha descrizione.', _pos;
    END IF;
    IF _id IS NOT NULL AND EXISTS (SELECT 1 FROM public.gest_documenti_righe WHERE id = _id AND documento_id = _documento_id) THEN
      UPDATE public.gest_documenti_righe SET
        posizione = _pos,
        tipo_riga = COALESCE(_r->>'tipo_riga', 'libera'),
        variante_id = NULLIF(_r->>'variante_id', '')::UUID,
        codice = _r->>'codice',
        descrizione = _r->>'descrizione',
        dettagli = _r->>'dettagli',
        um = _r->>'um',
        quantita = COALESCE(NULLIF(_r->>'quantita', '')::NUMERIC, 0),
        prezzo_unitario = COALESCE(NULLIF(_r->>'prezzo_unitario', '')::NUMERIC, 0),
        sconto_pct = COALESCE(NULLIF(_r->>'sconto_pct', '')::NUMERIC, 0),
        aliquota_id = NULLIF(_r->>'aliquota_id', '')::UUID,
        schede_tecniche = CASE WHEN _r ? 'schede_tecniche' THEN NULLIF(_r->'schede_tecniche', 'null'::jsonb) ELSE schede_tecniche END
      WHERE id = _id;
    ELSE
      INSERT INTO public.gest_documenti_righe
        (documento_id, posizione, tipo_riga, variante_id, codice, descrizione, dettagli, um,
         quantita, prezzo_unitario, sconto_pct, aliquota_id, schede_tecniche)
      VALUES
        (_documento_id, _pos, COALESCE(_r->>'tipo_riga', 'libera'), NULLIF(_r->>'variante_id', '')::UUID, _r->>'codice',
         _r->>'descrizione', _r->>'dettagli', _r->>'um',
         COALESCE(NULLIF(_r->>'quantita', '')::NUMERIC, 0), COALESCE(NULLIF(_r->>'prezzo_unitario', '')::NUMERIC, 0),
         COALESCE(NULLIF(_r->>'sconto_pct', '')::NUMERIC, 0), NULLIF(_r->>'aliquota_id', '')::UUID,
         NULLIF(_r->'schede_tecniche', 'null'::jsonb))
      RETURNING id INTO _id;
    END IF;
    _tenute := _tenute || _id;
  END LOOP;

  DELETE FROM public.gest_documenti_righe WHERE documento_id = _documento_id AND NOT (id = ANY(_tenute));

  PERFORM public.gest_ricalcola_totali(_documento_id);
  PERFORM set_config('gest.sistema', '', true);
  SELECT * INTO _d FROM public.gest_documenti WHERE id = _documento_id;
  RETURN _d;
END $$;

REVOKE ALL ON FUNCTION public.gest_modifica_documento(UUID, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gest_modifica_documento(UUID, JSONB, JSONB) TO authenticated;
