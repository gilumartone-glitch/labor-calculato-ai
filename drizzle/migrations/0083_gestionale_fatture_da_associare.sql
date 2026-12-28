-- =====================================================================
-- GESTIONALE — Fatture dei fornitori da associare ai DDT in entrata
--
-- Oggetti nuovi:
--   • gest_ddt_fatturati: quale fattura fornitore copre quale DDT in entrata (un DDT sta in una fattura sola)
--   • gest_fornitore_della_fattura(), gest_conta_ddt_da_associare(), gest_ddt_da_associare(): chi è il fornitore di una
--     fattura ricevuta e quali suoi DDT aspettano ancora la fattura
--   • gest_scadenze_da_fattura_ricevuta(): le scadenze scritte nel file della fattura, messe sul documento
--   • gest_associa_fattura_ddt(): crea la fattura fornitore con le righe dei DDT scelti, la conferma, segna i DDT
-- Oggetti di oggi che cambiano:
--   • gest_fatture_ricevute_registrate: un esito in più, «da_associare»
--   • gest_registra_fattura_ricevuta(): se il fornitore ha DDT da associare la fattura NON si registra da sola
-- Documenti, magazzino, scadenze già esistenti: non cambiano.
-- =====================================================================

ALTER TABLE public.gest_fatture_ricevute_registrate DROP CONSTRAINT gest_fatture_ricevute_registrate_esito_check;
ALTER TABLE public.gest_fatture_ricevute_registrate ADD CONSTRAINT gest_fatture_ricevute_registrate_esito_check
  CHECK (esito IN ('registrata','da_controllare','ignorata','da_associare'));

CREATE TABLE public.gest_ddt_fatturati (
  ddt_id     UUID PRIMARY KEY REFERENCES public.gest_documenti(id),
  fattura_id UUID NOT NULL REFERENCES public.gest_documenti(id),
  creato_il  TIMESTAMPTZ NOT NULL DEFAULT now(),
  creato_da  UUID
);
CREATE INDEX gest_ddt_fatturati_fattura_idx ON public.gest_ddt_fatturati (fattura_id);
REVOKE ALL ON public.gest_ddt_fatturati FROM anon, authenticated;
GRANT SELECT ON public.gest_ddt_fatturati TO authenticated;
GRANT ALL ON public.gest_ddt_fatturati TO service_role;
ALTER TABLE public.gest_ddt_fatturati ENABLE ROW LEVEL SECURITY;
CREATE POLICY gest_ddt_fatturati_select ON public.gest_ddt_fatturati FOR SELECT TO authenticated
  USING (public.has_permission((select auth.uid()), 'gestionale', 'read'));

-- La scheda del fornitore di una fattura ricevuta: quella già collegata, poi per partita IVA, poi per codice fiscale. NULL se non c'è.
CREATE FUNCTION public.gest_fornitore_della_fattura(_storica_id UUID) RETURNS UUID
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.gest_fatture_storiche; _anag UUID; _piva TEXT; _cf TEXT;
BEGIN
  SELECT * INTO s FROM public.gest_fatture_storiche WHERE id = _storica_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  _piva := regexp_replace(regexp_replace(upper(COALESCE(s.controparte_piva, '')), '^IT', ''), '[^0-9A-Z]', '', 'g');
  _cf := upper(btrim(COALESCE(s.controparte_cf, '')));
  SELECT id INTO _anag FROM public.gest_anagrafiche WHERE id = s.anagrafica_id;
  IF _anag IS NULL AND _piva <> '' THEN
    SELECT id INTO _anag FROM public.gest_anagrafiche
    WHERE regexp_replace(regexp_replace(upper(COALESCE(partita_iva, '')), '^IT', ''), '[^0-9A-Z]', '', 'g') = _piva
    ORDER BY (archiviato_il IS NOT NULL), created_at LIMIT 1;
  END IF;
  IF _anag IS NULL AND _cf <> '' THEN
    SELECT id INTO _anag FROM public.gest_anagrafiche WHERE upper(btrim(COALESCE(codice_fiscale, ''))) = _cf
    ORDER BY (archiviato_il IS NOT NULL), created_at LIMIT 1;
  END IF;
  RETURN _anag;
END $$;

-- I DDT in entrata confermati di un fornitore che non hanno ancora una fattura (né associata, né nata dal DDT stesso).
CREATE FUNCTION public.gest_ddt_liberi(_anagrafica_id UUID) RETURNS SETOF public.gest_documenti
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT d.* FROM public.gest_documenti d
  WHERE _anagrafica_id IS NOT NULL AND d.tipo = 'bolla_carico' AND d.stato = 'confermato' AND d.anagrafica_id = _anagrafica_id
    AND NOT EXISTS (SELECT 1 FROM public.gest_ddt_fatturati x JOIN public.gest_documenti f ON f.id = x.fattura_id WHERE x.ddt_id = d.id AND f.stato <> 'annullato')
    AND NOT EXISTS (SELECT 1 FROM public.gest_documenti f WHERE f.origine_id = d.id AND f.tipo = 'fattura_fornitore' AND f.stato <> 'annullato')
$$;
CREATE FUNCTION public.gest_conta_ddt_da_associare(_anagrafica_id UUID) RETURNS INTEGER
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT count(*)::INTEGER FROM public.gest_ddt_liberi(_anagrafica_id)
$$;
-- Per la finestra «Associa ai DDT»: i DDT liberi del fornitore di quella fattura.
CREATE FUNCTION public.gest_ddt_da_associare(_storica_id UUID)
RETURNS TABLE (id UUID, numero INTEGER, anno INTEGER, data DATE, riferimento_esterno TEXT, data_esterna DATE, oggetto TEXT, imponibile NUMERIC, totale NUMERIC, righe INTEGER)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_permission(auth.uid(), 'gestionale', 'read') THEN RAISE EXCEPTION 'Permesso negato.'; END IF;
  RETURN QUERY
  SELECT d.id, d.numero, d.anno, d.data, d.riferimento_esterno, d.data_esterna, d.oggetto, d.imponibile, d.totale,
         (SELECT count(*)::INTEGER FROM public.gest_documenti_righe r WHERE r.documento_id = d.id AND r.tipo_riga <> 'nota')
  FROM public.gest_ddt_liberi(public.gest_fornitore_della_fattura(_storica_id)) d
  ORDER BY d.data, d.numero;
END $$;

-- Mette sul documento (fattura fornitore appena confermata) le scadenze scritte nel file della fattura, se ci sono tutte
-- e tornano col totale da pagare. Altrimenti lascia la rata unica della conferma e restituisce un avviso.
CREATE FUNCTION public.gest_scadenze_da_fattura_ricevuta(_doc UUID, _storica_id UUID) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.gest_fatture_storiche; _d public.gest_documenti;
  _tutte JSONB; _rate JSONB; _n INTEGER; _somma NUMERIC; _i INTEGER; _sid UUID; _prima TEXT; _ritenuta NUMERIC;
BEGIN
  SELECT * INTO s FROM public.gest_fatture_storiche WHERE id = _storica_id;
  SELECT * INTO _d FROM public.gest_documenti WHERE id = _doc;
  _ritenuta := COALESCE(NULLIF(s.dati->>'ritenuta', '')::NUMERIC, 0);
  _tutte := CASE WHEN jsonb_typeof(COALESCE(s.dati->'pagamento'->'rate', 'null'::jsonb)) = 'array' THEN s.dati->'pagamento'->'rate' ELSE '[]'::jsonb END;
  SELECT COALESCE(jsonb_agg(x ORDER BY x->>'scadenza'), '[]'::jsonb), COALESCE(sum((x->>'importo')::NUMERIC), 0)
  INTO _rate, _somma
  FROM jsonb_array_elements(_tutte) x
  WHERE NULLIF(x->>'scadenza', '') IS NOT NULL AND COALESCE(NULLIF(x->>'importo', '')::NUMERIC, 0) > 0;
  _n := jsonb_array_length(_rate);
  IF _n > 0 AND _n = jsonb_array_length(_tutte) AND (abs(_somma - _d.totale) <= 0.02 OR abs(_somma - (_d.totale - _ritenuta)) <= 0.02) THEN
    SELECT id INTO _sid FROM public.gest_scadenze WHERE documento_id = _doc AND numero_rata = 1;
    PERFORM public.gest_cont_togli_competenza(_sid);
    _prima := COALESCE(current_setting('gest.sistema', true), '');
    PERFORM set_config('gest.sistema', '1', true);
    UPDATE public.gest_scadenze
    SET importo = (_rate->0->>'importo')::NUMERIC, data_scadenza = (_rate->0->>'scadenza')::DATE, modalita = public.gest_modalita_fe(_rate->0->>'modalita')
    WHERE id = _sid;
    FOR _i IN 1 .. _n - 1 LOOP
      INSERT INTO public.gest_scadenze (documento_id, anagrafica_id, verso, numero_rata, data_scadenza, importo, modalita)
      VALUES (_doc, _d.anagrafica_id, 'pagamento', _i + 1, (_rate->_i->>'scadenza')::DATE, (_rate->_i->>'importo')::NUMERIC, public.gest_modalita_fe(_rate->_i->>'modalita'));
    END LOOP;
    PERFORM set_config('gest.sistema', _prima, true);
    FOR _sid IN SELECT id FROM public.gest_scadenze WHERE documento_id = _doc ORDER BY numero_rata LOOP
      BEGIN
        PERFORM public.gest_cont_scrivi_competenza(_sid, NULL);
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'Scadenza % non collegata alla Contabilità: %', _sid, SQLERRM;
      END;
    END LOOP;
    RETURN NULL;
  ELSIF jsonb_array_length(_tutte) > 0 THEN
    RETURN 'Le scadenze scritte in fattura non tornano col totale: è stata creata una rata unica alla data della fattura, da controllare nello Scadenzario.';
  END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.gest_registra_fattura_ricevuta(_storica_id UUID, _file_sdi TEXT DEFAULT NULL, _forza BOOLEAN DEFAULT false)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.gest_fatture_storiche;
  g public.gest_fatture_ricevute_registrate;
  _d public.gest_documenti;
  _dal DATE;
  _arrivo TIMESTAMPTZ;
  _anag UUID;
  _piva TEXT;
  _cf TEXT;
  _doc UUID;
  _r JSONB;
  _pct NUMERIC;
  _nat TEXT;
  _aliq UUID;
  _pos INTEGER := 0;
  _esito TEXT := 'registrata';
  _motivo TEXT;
  _avviso TEXT;
  _ritenuta NUMERIC := 0;
  _tutte JSONB;
  _rate JSONB;
  _n INTEGER;
  _somma NUMERIC;
  _i INTEGER;
  _sid UUID;
  _prima TEXT;
BEGIN
  IF NOT public.has_permission(auth.uid(), 'gestionale', 'write') THEN
    RAISE EXCEPTION 'Permesso negato.';
  END IF;
  SELECT * INTO s FROM public.gest_fatture_storiche WHERE id = _storica_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fattura non trovata in archivio.';
  END IF;
  IF s.direzione <> 'ricevuta' THEN
    RAISE EXCEPTION 'Si registrano solo le fatture ricevute.';
  END IF;

  -- una fattura alla volta: due aperture del Gestionale nello stesso momento non la registrano due volte
  PERFORM pg_advisory_xact_lock(hashtext('gest_ricevuta:' || _storica_id::text));
  SELECT * INTO g FROM public.gest_fatture_ricevute_registrate WHERE storica_id = _storica_id;
  IF FOUND AND (g.esito IN ('registrata', 'ignorata') OR g.chiusa_il IS NOT NULL OR NOT _forza) THEN
    RETURN jsonb_build_object('esito', g.esito, 'documento_id', g.documento_id, 'motivo', g.motivo, 'avviso', g.avviso, 'gia', true);
  END IF;

  IF NOT _forza THEN
    BEGIN
      SELECT valore::DATE INTO _dal FROM public.gest_impostazioni WHERE chiave = 'fatture_fornitori_auto_dal';
    EXCEPTION WHEN OTHERS THEN
      _dal := NULL;
    END;
    _dal := COALESCE(_dal, DATE '2027-01-01');
    SELECT min(scaricata_il) INTO _arrivo FROM public.gest_sdi_ricevute
    WHERE ambiente = 'produzione' AND nome_file = _file_sdi;
    IF _arrivo IS NULL OR (_arrivo AT TIME ZONE 'Europe/Rome')::DATE < _dal THEN
      -- importata a mano, o arrivata prima dell'avvio: resta solo in archivio e non si annota nulla
      RETURN jsonb_build_object('esito', 'fuori_periodo');
    END IF;
  END IF;

  IF s.tipo_documento IN ('TD16','TD17','TD18','TD19','TD20','TD21','TD22','TD23','TD26','TD27','TD28','TD29') THEN
    _esito := 'ignorata';
    _motivo := 'Integrazione o autofattura (' || s.tipo_documento || '): non è una fattura da pagare.';
  ELSIF s.nota_credito OR s.tipo_documento NOT IN ('TD01','TD02','TD03','TD06','TD24','TD25') THEN
    _esito := 'da_controllare';
    _motivo := CASE WHEN s.nota_credito THEN 'Nota di credito del fornitore' ELSE 'Documento di tipo ' || s.tipo_documento END || ': si registra a mano.';
  ELSIF s.divisa <> 'EUR' THEN
    _esito := 'da_controllare';
    _motivo := 'Fattura in valuta ' || s.divisa || ': si registra a mano.';
  ELSIF s.totale <= 0 THEN
    _esito := 'da_controllare';
    _motivo := 'Totale della fattura pari a zero o negativo: si registra a mano.';
  ELSIF jsonb_typeof(COALESCE(s.dati->'riepilogo', 'null'::jsonb)) <> 'array' OR jsonb_array_length(s.dati->'riepilogo') = 0 THEN
    _esito := 'da_controllare';
    _motivo := 'Nel file manca il riepilogo IVA: si registra a mano.';
  ELSE
    _ritenuta := COALESCE(NULLIF(s.dati->>'ritenuta', '')::NUMERIC, 0);
    IF _ritenuta <> 0 AND NOT _forza THEN
      _esito := 'da_controllare';
      _motivo := 'Fattura con ritenuta d''acconto di ' || public.gest_euro_it(_ritenuta) || ' €: l''importo da pagare è diverso dal totale.';
    END IF;
  END IF;

  -- il fornitore ha DDT in entrata non ancora fatturati: la fattura non si registra da sola, la associa l'operatore
  IF _esito = 'registrata' AND NOT _forza THEN
    _n := public.gest_conta_ddt_da_associare(public.gest_fornitore_della_fattura(_storica_id));
    IF _n > 0 THEN
      _esito := 'da_associare';
      _motivo := 'Il fornitore ha ' || _n || CASE WHEN _n = 1 THEN ' DDT in entrata' ELSE ' DDT in entrata' END || ' da associare a una fattura.';
    END IF;
  END IF;

  IF _esito = 'registrata' THEN
    BEGIN
      -- 1. il fornitore: dalla scheda già collegata, poi per partita IVA, poi per codice fiscale; se manca si crea
      _piva := regexp_replace(regexp_replace(upper(COALESCE(s.controparte_piva, '')), '^IT', ''), '[^0-9A-Z]', '', 'g');
      _cf := upper(btrim(COALESCE(s.controparte_cf, '')));
      SELECT id INTO _anag FROM public.gest_anagrafiche WHERE id = s.anagrafica_id;
      IF _anag IS NULL AND _piva <> '' THEN
        SELECT id INTO _anag FROM public.gest_anagrafiche
        WHERE regexp_replace(regexp_replace(upper(COALESCE(partita_iva, '')), '^IT', ''), '[^0-9A-Z]', '', 'g') = _piva
        ORDER BY (archiviato_il IS NOT NULL), created_at LIMIT 1;
      END IF;
      IF _anag IS NULL AND _cf <> '' THEN
        SELECT id INTO _anag FROM public.gest_anagrafiche
        WHERE upper(btrim(COALESCE(codice_fiscale, ''))) = _cf
        ORDER BY (archiviato_il IS NOT NULL), created_at LIMIT 1;
      END IF;
      IF _anag IS NULL THEN
        INSERT INTO public.gest_anagrafiche (is_cliente, is_fornitore, ragione_sociale, partita_iva, codice_fiscale, indirizzo, note)
        VALUES (false, true, left(btrim(s.controparte), 200), NULLIF(btrim(COALESCE(s.controparte_piva, '')), ''), NULLIF(_cf, ''),
                NULLIF(left(btrim(COALESCE(s.dati->>'controparte_sede', '')), 300), ''),
                'Scheda creata in automatico dalla fattura elettronica n. ' || s.numero || ' del ' || to_char(s.data, 'DD/MM/YYYY') || '.')
        RETURNING id INTO _anag;
      ELSE
        UPDATE public.gest_anagrafiche SET is_fornitore = true WHERE id = _anag AND NOT is_fornitore;
      END IF;

      -- 2. il documento, in bozza
      INSERT INTO public.gest_documenti (tipo, data, anagrafica_id, oggetto, riferimento_esterno, data_esterna, note_interne)
      VALUES ('fattura_fornitore', (now() AT TIME ZONE 'Europe/Rome')::DATE, _anag,
              left(COALESCE(NULLIF(btrim(COALESCE(s.causale, '')), ''), 'Fattura n. ' || s.numero || ' del ' || to_char(s.data, 'DD/MM/YYYY')), 200),
              s.numero, s.data,
              'Registrata in automatico dalla fattura elettronica ricevuta. Le righe del fornitore sono nel file XML in archivio.')
      RETURNING id INTO _doc;

      -- 3. una riga per ogni voce del riepilogo IVA: imponibile e imposta coincidono con la fattura
      FOR _r IN SELECT x FROM jsonb_array_elements(s.dati->'riepilogo') x LOOP
        _pos := _pos + 1;
        _pct := COALESCE(NULLIF(_r->>'aliquota', '')::NUMERIC, 0);
        _nat := NULLIF(btrim(COALESCE(_r->>'natura', '')), '');
        _aliq := NULL;
        SELECT id INTO _aliq FROM public.gest_aliquote_iva
        WHERE percentuale = _pct AND archiviato_il IS NULL AND (_pct > 0 OR COALESCE(natura, '') = COALESCE(_nat, ''))
        ORDER BY (valido_al IS NOT NULL), codice LIMIT 1;
        IF _aliq IS NULL AND _pct = 0 AND _nat IS NOT NULL THEN
          -- natura con sottocodice (N2.2) registrata in tabella col solo codice principale (N2), o viceversa
          SELECT id INTO _aliq FROM public.gest_aliquote_iva
          WHERE percentuale = 0 AND archiviato_il IS NULL AND split_part(COALESCE(natura, ''), '.', 1) = split_part(_nat, '.', 1)
          ORDER BY (natura = split_part(_nat, '.', 1)) DESC, codice LIMIT 1;
        END IF;
        IF _aliq IS NULL THEN
          RAISE EXCEPTION USING ERRCODE = 'GF001',
            MESSAGE = 'Aliquota IVA ' || trim(to_char(_pct, 'FM990D##'), ',.') || '%' || COALESCE(' con natura ' || _nat, '') || ' non presente in Impostazioni › Aliquote IVA.';
        END IF;
        INSERT INTO public.gest_documenti_righe (documento_id, posizione, tipo_riga, descrizione, quantita, prezzo_unitario, aliquota_id)
        VALUES (_doc, _pos, 'libera',
                'Fattura n. ' || s.numero || ' del ' || to_char(s.data, 'DD/MM/YYYY') || ' — imponibile'
                  || CASE WHEN _pct > 0 THEN ' IVA ' || trim(to_char(_pct, 'FM990D##'), ',.') || '%' ELSE ' senza IVA' || COALESCE(' (' || _nat || ')', '') END,
                1, COALESCE(NULLIF(_r->>'imponibile', '')::NUMERIC, 0), _aliq);
      END LOOP;

      PERFORM public.gest_ricalcola_totali(_doc);
      SELECT * INTO _d FROM public.gest_documenti WHERE id = _doc;
      IF abs(_d.totale - s.totale) > 0.02 AND NOT _forza THEN
        RAISE EXCEPTION USING ERRCODE = 'GF001',
          MESSAGE = 'Il totale ricalcolato (' || public.gest_euro_it(_d.totale) || ' €) non coincide con quello della fattura ('
            || public.gest_euro_it(s.totale) || ' €): bollo, cassa o arrotondamenti da registrare a mano.';
      END IF;

      -- 4. la conferma di sempre: numero, intestatario, una scadenza alla data della fattura, voce in Contabilità
      _d := public.gest_conferma_documento(_doc);

      -- 5. le scadenze scritte dal fornitore, quando ci sono tutte e tornano col totale da pagare
      _avviso := public.gest_scadenze_da_fattura_ricevuta(_doc, _storica_id);
      IF _ritenuta <> 0 THEN
        _avviso := btrim(COALESCE(_avviso || ' ', '') || 'Fattura con ritenuta d''acconto: controllare l''importo da pagare.');
      END IF;
    EXCEPTION
      WHEN SQLSTATE 'GF001' THEN
        _esito := 'da_controllare'; _motivo := SQLERRM; _doc := NULL; _avviso := NULL;
        PERFORM set_config('gest.sistema', '', true);
      WHEN OTHERS THEN
        _esito := 'da_controllare'; _motivo := 'Registrazione non riuscita: ' || SQLERRM; _doc := NULL; _avviso := NULL;
        PERFORM set_config('gest.sistema', '', true);
    END;
  END IF;

  INSERT INTO public.gest_fatture_ricevute_registrate (storica_id, esito, documento_id, motivo, avviso)
  VALUES (_storica_id, _esito, _doc, _motivo, _avviso)
  ON CONFLICT (storica_id) DO UPDATE
  SET esito = EXCLUDED.esito, documento_id = EXCLUDED.documento_id, motivo = EXCLUDED.motivo, avviso = EXCLUDED.avviso,
      aggiornato_il = now(),
      chiusa_il = CASE WHEN EXCLUDED.esito = 'registrata' THEN NULL ELSE public.gest_fatture_ricevute_registrate.chiusa_il END,
      chiusa_da = CASE WHEN EXCLUDED.esito = 'registrata' THEN NULL ELSE public.gest_fatture_ricevute_registrate.chiusa_da END;
  RETURN jsonb_build_object('esito', _esito, 'documento_id', _doc, 'motivo', _motivo, 'avviso', _avviso, 'gia', false);
END $$;

-- Associa una fattura ricevuta ai DDT in entrata scelti: la fattura fornitore nasce con le righe di quei DDT,
-- viene confermata (numero, scadenze, Contabilità) e i DDT risultano fatturati. Se il totale dei DDT non coincide
-- con quello della fattura non scrive niente e lo dice, a meno di _forza.
CREATE FUNCTION public.gest_associa_fattura_ddt(_storica_id UUID, _ddt_ids UUID[], _forza BOOLEAN DEFAULT false)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.gest_fatture_storiche; g public.gest_fatture_ricevute_registrate; _d public.gest_documenti;
  _anag UUID; _doc UUID; _n INTEGER; _pos INTEGER := 0; _avviso TEXT; _tot NUMERIC; r RECORD;
BEGIN
  IF NOT public.has_permission(auth.uid(), 'gestionale', 'write') THEN RAISE EXCEPTION 'Permesso negato.'; END IF;
  SELECT * INTO s FROM public.gest_fatture_storiche WHERE id = _storica_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Fattura non trovata in archivio.'; END IF;
  IF s.direzione <> 'ricevuta' THEN RAISE EXCEPTION 'Si associano solo le fatture ricevute.'; END IF;
  IF s.nota_credito THEN RAISE EXCEPTION 'Una nota di credito non si associa ai DDT.'; END IF;
  IF _ddt_ids IS NULL OR cardinality(_ddt_ids) = 0 THEN RAISE EXCEPTION 'Scegli almeno un DDT.'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('gest_ricevuta:' || _storica_id::text));
  SELECT * INTO g FROM public.gest_fatture_ricevute_registrate WHERE storica_id = _storica_id;
  IF FOUND AND g.esito = 'registrata' THEN RAISE EXCEPTION 'Questa fattura è già registrata.'; END IF;

  _anag := public.gest_fornitore_della_fattura(_storica_id);
  IF _anag IS NULL THEN RAISE EXCEPTION 'Il fornitore di questa fattura non ha una scheda: i suoi DDT non possono esistere.'; END IF;
  SELECT count(*) INTO _n FROM public.gest_ddt_liberi(_anag) d WHERE d.id = ANY(_ddt_ids);
  IF _n <> (SELECT count(DISTINCT x) FROM unnest(_ddt_ids) x) THEN
    RAISE EXCEPTION 'Uno dei DDT scelti non è di questo fornitore, non è confermato o ha già la sua fattura.';
  END IF;

  BEGIN
    INSERT INTO public.gest_documenti (tipo, data, anagrafica_id, oggetto, riferimento_esterno, data_esterna, note_interne, origine_id)
    VALUES ('fattura_fornitore', (now() AT TIME ZONE 'Europe/Rome')::DATE, _anag,
            left(COALESCE(NULLIF(btrim(COALESCE(s.causale, '')), ''), 'Fattura n. ' || s.numero || ' del ' || to_char(s.data, 'DD/MM/YYYY')), 200),
            s.numero, s.data, 'Fattura elettronica ricevuta, associata a ' || _n || ' DDT in entrata.',
            (SELECT d.id FROM public.gest_documenti d WHERE d.id = ANY(_ddt_ids) ORDER BY d.data, d.numero LIMIT 1))
    RETURNING id INTO _doc;

    FOR r IN
      SELECT x.*, d.numero AS ddt_numero, d.anno AS ddt_anno, d.riferimento_esterno AS ddt_rif
      FROM public.gest_documenti_righe x JOIN public.gest_documenti d ON d.id = x.documento_id
      WHERE x.documento_id = ANY(_ddt_ids) ORDER BY d.data, d.numero, x.posizione
    LOOP
      _pos := _pos + 1;
      INSERT INTO public.gest_documenti_righe (documento_id, posizione, tipo_riga, variante_id, codice, descrizione, dettagli, um, quantita, prezzo_unitario, sconto_pct, aliquota_id, riga_origine_id)
      VALUES (_doc, _pos, r.tipo_riga, r.variante_id, r.codice, r.descrizione, r.dettagli, r.um, r.quantita, r.prezzo_unitario, r.sconto_pct, r.aliquota_id, r.id);
    END LOOP;

    PERFORM public.gest_ricalcola_totali(_doc);
    SELECT totale INTO _tot FROM public.gest_documenti WHERE id = _doc;
    IF abs(_tot - s.totale) > 0.02 AND NOT _forza THEN
      -- niente deve restare scritto: si torna indietro e si dice di quanto non tornano
      RAISE EXCEPTION USING ERRCODE = 'GF002', MESSAGE = 'totale diverso';
    END IF;
  EXCEPTION WHEN SQLSTATE 'GF002' THEN
    RETURN jsonb_build_object('esito', 'totale_diverso', 'totale_ddt', _tot, 'totale_fattura', s.totale);
  END;

  _d := public.gest_conferma_documento(_doc);
  _avviso := public.gest_scadenze_da_fattura_ricevuta(_doc, _storica_id);
  IF abs(_tot - s.totale) > 0.02 THEN
    _avviso := btrim(COALESCE(_avviso || ' ', '') || 'Il totale dei DDT (' || public.gest_euro_it(_tot) || ' €) è diverso da quello della fattura (' || public.gest_euro_it(s.totale) || ' €): controllare prezzi e scadenze.');
  END IF;

  INSERT INTO public.gest_ddt_fatturati (ddt_id, fattura_id, creato_da)
  SELECT x, _doc, auth.uid() FROM (SELECT DISTINCT unnest(_ddt_ids) AS x) q
  ON CONFLICT (ddt_id) DO UPDATE SET fattura_id = EXCLUDED.fattura_id, creato_il = now(), creato_da = EXCLUDED.creato_da;

  INSERT INTO public.gest_fatture_ricevute_registrate (storica_id, esito, documento_id, motivo, avviso)
  VALUES (_storica_id, 'registrata', _doc, NULL, _avviso)
  ON CONFLICT (storica_id) DO UPDATE SET esito = 'registrata', documento_id = EXCLUDED.documento_id, motivo = NULL, avviso = EXCLUDED.avviso,
    aggiornato_il = now(), chiusa_il = NULL, chiusa_da = NULL;
  RETURN jsonb_build_object('esito', 'registrata', 'documento_id', _doc, 'numero', _d.numero, 'anno', _d.anno, 'avviso', _avviso);
END $$;

-- «Fatta a mano» vale anche per le fatture da associare.
CREATE OR REPLACE FUNCTION public.gest_fattura_ricevuta_chiudi(_storica_id UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_permission(auth.uid(), 'gestionale', 'write') THEN
    RAISE EXCEPTION 'Permesso negato.';
  END IF;
  UPDATE public.gest_fatture_ricevute_registrate
  SET chiusa_il = now(), chiusa_da = auth.uid(), aggiornato_il = now()
  WHERE storica_id = _storica_id AND esito IN ('da_controllare', 'da_associare') AND chiusa_il IS NULL;
END $$;

REVOKE ALL ON FUNCTION public.gest_fornitore_della_fattura(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gest_ddt_liberi(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gest_conta_ddt_da_associare(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gest_scadenze_da_fattura_ricevuta(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gest_ddt_da_associare(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.gest_associa_fattura_ddt(UUID, UUID[], BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gest_ddt_da_associare(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.gest_associa_fattura_ddt(UUID, UUID[], BOOLEAN) TO authenticated, service_role;
