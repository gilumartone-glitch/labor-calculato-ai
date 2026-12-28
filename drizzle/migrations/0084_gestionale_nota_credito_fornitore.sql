-- =====================================================================
-- GESTIONALE — Note di credito dei fornitori (documenti in entrata)
--
-- Un tipo di documento in più, «nota_credito_fornitore»: la nota di credito che un fornitore ci manda.
-- Come la fattura fornitore vuole numero e data del documento del fornitore; alla conferma crea una scadenza
-- di PAGAMENTO con importo NEGATIVO (riduce quello che gli dobbiamo) e in Contabilità entra come voce prevista
-- in entrata tra le «FATTURE FORNITORI». Non muove il magazzino.
-- Tabella esistente gest_documenti: cambia solo l'elenco dei tipi ammessi (uno in più); nessun documento cambia.
-- Funzioni esistenti riscritte uguali a prima, con il tipo nuovo accanto a «fattura_fornitore»:
-- gest_genera_scadenze, gest_conferma_documento, gest_cont_scrivi_competenza.
-- =====================================================================

DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
           WHERE conrelid = 'public.gest_documenti'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%fattura_fornitore%' AND pg_get_constraintdef(oid) LIKE '%preventivo%'
  LOOP
    EXECUTE format('ALTER TABLE public.gest_documenti DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE public.gest_documenti ADD CONSTRAINT gest_documenti_tipo_check
  CHECK (tipo IN ('preventivo','ordine','ddt','fattura','nota_credito','bolla_carico','fattura_fornitore','nota_credito_fornitore'));

CREATE OR REPLACE FUNCTION public.gest_genera_scadenze(_documento_id UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _d public.gest_documenti;
  _c public.gest_condizioni_pagamento;
  _rate JSONB := '[{"giorni":0,"percentuale":100}]'::jsonb;
  _fine_mese BOOLEAN := false;
  _modalita TEXT;
  _segno NUMERIC := 1;
  _totale NUMERIC(14,2);
  _assegnato NUMERIC(14,2) := 0;
  _n INTEGER := jsonb_array_length(_rate);
  _i INTEGER;
  _importo NUMERIC(14,2);
  _data DATE;
  _sid UUID;
BEGIN
  SELECT * INTO _d FROM public.gest_documenti WHERE id = _documento_id;
  IF _d.tipo NOT IN ('fattura','nota_credito','fattura_fornitore','nota_credito_fornitore') OR _d.stato <> 'confermato' THEN
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM public.gest_scadenze WHERE documento_id = _documento_id) THEN
    RETURN;
  END IF;
  IF _d.condizione_pagamento_id IS NOT NULL THEN
    SELECT * INTO _c FROM public.gest_condizioni_pagamento WHERE id = _d.condizione_pagamento_id;
    _rate := _c.rate;
    _fine_mese := _c.fine_mese;
    _modalita := _c.modalita;
    _n := jsonb_array_length(_rate);
  END IF;
  IF _d.tipo IN ('nota_credito','nota_credito_fornitore') THEN
    _segno := -1;
  END IF;
  -- scissione dei pagamenti: l'IVA la versa il cliente all'Erario, si incassa solo l'imponibile
  _totale := (_d.totale - CASE WHEN _d.esigibilita_iva = 'S' AND _d.tipo IN ('fattura','nota_credito') THEN _d.imposta ELSE 0 END) * _segno;

  FOR _i IN 0 .. _n - 1 LOOP
    IF _i = _n - 1 THEN
      _importo := _totale - _assegnato;          -- l'ultima rata prende il resto
    ELSE
      _importo := round(_totale * (_rate->_i->>'percentuale')::NUMERIC / 100, 2);
    END IF;
    _assegnato := _assegnato + _importo;
    -- per le fatture fornitori i giorni partono dalla data del documento del fornitore
    _data := COALESCE(CASE WHEN _d.tipo IN ('fattura_fornitore','nota_credito_fornitore') THEN _d.data_esterna END, _d.data)
             + ((_rate->_i->>'giorni')::NUMERIC)::INTEGER;
    IF _fine_mese THEN
      _data := (date_trunc('month', _data) + INTERVAL '1 month - 1 day')::DATE;
    END IF;
    INSERT INTO public.gest_scadenze (documento_id, anagrafica_id, verso, numero_rata, data_scadenza, importo, modalita)
    VALUES (_d.id, _d.anagrafica_id,
            CASE WHEN _d.tipo IN ('fattura_fornitore','nota_credito_fornitore') THEN 'pagamento' ELSE 'incasso' END,
            _i + 1, _data, _importo, _modalita)
    RETURNING id INTO _sid;
    BEGIN
      PERFORM public.gest_cont_scrivi_competenza(_sid, NULL);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Scadenza % non collegata alla Contabilità: %', _sid, SQLERRM;
    END;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.gest_conferma_documento(_documento_id UUID) RETURNS public.gest_documenti
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _d public.gest_documenti;
  _a public.gest_anagrafiche;
  _anno INTEGER;
  _numero INTEGER;
  _attive_dal DATE;
  _ultima DATE;
BEGIN
  IF NOT public.has_permission(auth.uid(), 'gestionale', 'write') THEN
    RAISE EXCEPTION 'Permesso negato.';
  END IF;
  SELECT * INTO _d FROM public.gest_documenti WHERE id = _documento_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Documento non trovato.';
  END IF;
  IF _d.stato <> 'bozza' THEN
    RAISE EXCEPTION 'Il documento è già %.', _d.stato;
  END IF;
  IF _d.anagrafica_id IS NULL THEN
    RAISE EXCEPTION 'Manca il cliente o fornitore.';
  END IF;
  SELECT * INTO _a FROM public.gest_anagrafiche WHERE id = _d.anagrafica_id;
  IF NOT EXISTS (SELECT 1 FROM public.gest_documenti_righe WHERE documento_id = _documento_id AND tipo_riga <> 'nota') THEN
    RAISE EXCEPTION 'Il documento non ha righe.';
  END IF;
  IF _d.tipo IN ('bolla_carico','fattura_fornitore','nota_credito_fornitore') AND COALESCE(btrim(_d.riferimento_esterno), '') = '' THEN
    RAISE EXCEPTION 'Indicare il numero del documento del fornitore.';
  END IF;

  _anno := EXTRACT(YEAR FROM _d.data)::INTEGER;

  IF _d.tipo IN ('fattura','nota_credito') THEN
    SELECT valore::DATE INTO _attive_dal FROM public.gest_impostazioni WHERE chiave = 'fatture_attive_dal';
    IF _attive_dal IS NULL OR _d.data < _attive_dal THEN
      RAISE EXCEPTION 'Fatture e note di credito si confermano nel Gestionale dal %: fino ad allora restano bozze.',
        COALESCE(to_char(_attive_dal, 'DD/MM/YYYY'), 'giorno da impostare');
    END IF;
    IF EXISTS (SELECT 1 FROM public.gest_documenti_righe
               WHERE documento_id = _documento_id AND tipo_riga <> 'nota' AND aliquota_id IS NULL) THEN
      RAISE EXCEPTION 'Tutte le righe devono avere l''aliquota IVA.';
    END IF;
    -- la numerazione deve seguire l'ordine delle date
    SELECT max(data) INTO _ultima FROM public.gest_documenti
    WHERE tipo = _d.tipo AND anno = _anno AND serie = _d.serie AND numero IS NOT NULL;
    IF _ultima IS NOT NULL AND _d.data < _ultima THEN
      RAISE EXCEPTION 'Data precedente all''ultimo documento numerato (%): la numerazione deve seguire le date.',
        to_char(_ultima, 'DD/MM/YYYY');
    END IF;
  END IF;

  PERFORM public.gest_ricalcola_totali(_documento_id);

  INSERT INTO public.gest_numeratori (tipo, anno, serie, ultimo)
  VALUES (_d.tipo, _anno, _d.serie, 1)
  ON CONFLICT (tipo, anno, serie) DO UPDATE SET ultimo = public.gest_numeratori.ultimo + 1
  RETURNING ultimo INTO _numero;

  PERFORM set_config('gest.sistema', '1', true);
  UPDATE public.gest_documenti
  SET stato = 'confermato', numero = _numero, anno = _anno,
      intestatario = jsonb_build_object(
        'codice', _a.codice, 'ragione_sociale', _a.ragione_sociale, 'partita_iva', _a.partita_iva,
        'codice_fiscale', _a.codice_fiscale, 'codice_sdi', _a.codice_sdi, 'pec', _a.pec,
        'indirizzo', _a.indirizzo, 'cap', _a.cap, 'citta', _a.citta, 'provincia', _a.provincia, 'nazione', _a.nazione),
      confermato_il = now(), confermato_da = auth.uid()
  WHERE id = _documento_id
  RETURNING * INTO _d;
  IF _d.tipo IN ('bolla_carico','ddt') OR (_d.tipo = 'fattura' AND _d.accompagnatoria) THEN
    PERFORM public.gest_movimenta_documento(_d.id);
  END IF;
  IF _d.tipo IN ('fattura','nota_credito','fattura_fornitore','nota_credito_fornitore') THEN
    PERFORM public.gest_genera_scadenze(_d.id);
  END IF;
  PERFORM set_config('gest.sistema', '', true);
  RETURN _d;
END $$;

CREATE OR REPLACE FUNCTION public.gest_cont_scrivi_competenza(_scadenza_id UUID, _importo NUMERIC) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.gest_scadenze;
  d public.gest_documenti;
  k TEXT;
  v JSONB;
  importo NUMERIC(14,2);
  voce_id TEXT;
  numero TEXT;
  nome TEXT;
  voce JSONB;
  _prima TEXT;
BEGIN
  SELECT * INTO s FROM public.gest_scadenze WHERE id = _scadenza_id FOR NO KEY UPDATE;
  IF NOT FOUND OR s.annullata_il IS NOT NULL THEN
    RETURN NULL;
  END IF;
  importo := abs(COALESCE(_importo, s.importo));
  IF importo = 0 THEN
    RETURN NULL;
  END IF;
  SELECT * INTO d FROM public.gest_documenti WHERE id = s.documento_id;
  k := public.gest_cont_key(s.data_scadenza);
  SELECT data INTO v FROM public.contabilita_state WHERE key = k FOR UPDATE;
  IF v IS NULL OR jsonb_typeof(COALESCE(v->'movements', '[]'::jsonb)) <> 'array' THEN
    RETURN NULL;
  END IF;

  voce_id := 'gest-' || replace(gen_random_uuid()::text, '-', '');
  numero := CASE WHEN s.documento_id IS NULL THEN COALESCE(s.riferimento, '')
            ELSE d.numero || CASE WHEN d.serie <> '' THEN '/' || d.serie ELSE '' END || '/' || d.anno END;
  nome := COALESCE(d.intestatario->>'ragione_sociale', (SELECT ragione_sociale FROM public.gest_anagrafiche WHERE id = s.anagrafica_id), s.intestatario, '');
  voce := jsonb_build_object(
    'id', voce_id,
    'date', s.data_scadenza::text,
    'description', upper(btrim(nome || ' - ' || CASE COALESCE(d.tipo, CASE WHEN s.verso = 'pagamento' THEN 'fattura_fornitore' WHEN s.importo < 0 THEN 'nota_credito' ELSE 'fattura' END)
        WHEN 'fattura' THEN 'FATTURA ' || numero
        WHEN 'nota_credito' THEN 'NOTA DI CREDITO ' || numero
        WHEN 'nota_credito_fornitore' THEN 'NOTA DI CREDITO ' || COALESCE(NULLIF(btrim(d.riferimento_esterno), ''), numero)
        ELSE 'FATTURA ' || COALESCE(NULLIF(btrim(d.riferimento_esterno), ''), numero) END)),
    'category', CASE WHEN s.verso = 'pagamento' THEN 'FATTURE FORNITORI' ELSE 'FATTURE CLIENTI' END,
    'type', CASE WHEN (s.verso = 'incasso') = (s.importo > 0) THEN 'entrata' ELSE 'uscita' END,
    'status', 'previsto',
    'amount', importo,
    'acconto', 0,
    'invoiceNumber', CASE WHEN s.verso = 'pagamento' THEN COALESCE(NULLIF(btrim(d.riferimento_esterno), ''), numero) ELSE numero END,
    'gestionaleScadenzaId', s.id,
    '_u', ceil(extract(epoch FROM clock_timestamp()) * 1000));
  v := jsonb_set(v, '{movements}', COALESCE(v->'movements', '[]'::jsonb) || jsonb_build_array(voce));
  UPDATE public.contabilita_state SET data = v, updated_by = auth.uid(), updated_at = clock_timestamp() WHERE key = k;

  _prima := COALESCE(current_setting('gest.sistema', true), '');
  PERFORM set_config('gest.sistema', '1', true);
  UPDATE public.gest_scadenze SET contabilita_key = k, contabilita_movimento_id = voce_id WHERE id = s.id;
  PERFORM set_config('gest.sistema', _prima, true);
  RETURN voce_id;
END $$;
