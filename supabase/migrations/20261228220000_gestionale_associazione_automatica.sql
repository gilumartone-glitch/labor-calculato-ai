-- =====================================================================
-- GESTIONALE — Le fatture dei fornitori si associano ai DDT in entrata da sole, quando non ci sono dubbi
--
-- Funzione nuova gest_ddt_automatici(): quali DDT liberi del fornitore copre una fattura ricevuta, solo nei casi sicuri:
--   1. la fattura cita i suoi DDT (numero) e quelli citati ci sono tutti tra i DDT liberi e il loro totale è quello della fattura;
--   2. la fattura non cita DDT, ma c'è UN SOLO DDT libero col totale della fattura;
--   3. la fattura non cita DDT, e TUTTI i DDT liberi insieme fanno il totale della fattura.
-- In ogni altro caso (totali diversi, DDT citati che mancano, più combinazioni possibili) non decide: la fattura resta
-- «da associare» e la associa l'amministrazione a mano.
-- gest_registra_fattura_ricevuta() (di oggi) viene riscritta per provarci prima di mettere la fattura «da associare».
-- =====================================================================

CREATE FUNCTION public.gest_ddt_automatici(_storica_id UUID) RETURNS UUID[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.gest_fatture_storiche; _anag UUID; _citati TEXT[]; _ids UUID[]; _tot NUMERIC; _n INTEGER;
BEGIN
  SELECT * INTO s FROM public.gest_fatture_storiche WHERE id = _storica_id;
  IF NOT FOUND OR s.nota_credito THEN RETURN NULL; END IF;
  _anag := public.gest_fornitore_della_fattura(_storica_id);
  IF _anag IS NULL THEN RETURN NULL; END IF;

  -- i numeri dei DDT scritti in fattura, senza spazi e senza differenze tra maiuscole e minuscole
  SELECT array_agg(DISTINCT upper(regexp_replace(x->>'numero', '\s', '', 'g'))) INTO _citati
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(COALESCE(s.dati->'riferimenti', 'null'::jsonb)) = 'array' THEN s.dati->'riferimenti' ELSE '[]'::jsonb END) x
  WHERE x->>'tipo' = 'DDT' AND COALESCE(btrim(x->>'numero'), '') <> '';

  IF _citati IS NOT NULL THEN
    SELECT array_agg(d.id), COALESCE(sum(d.totale), 0), count(DISTINCT upper(regexp_replace(d.riferimento_esterno, '\s', '', 'g')))
    INTO _ids, _tot, _n
    FROM public.gest_ddt_liberi(_anag) d
    WHERE upper(regexp_replace(COALESCE(d.riferimento_esterno, ''), '\s', '', 'g')) = ANY(_citati);
    -- tutti i DDT citati devono esserci, uno per numero, e tornare col totale
    IF _ids IS NOT NULL AND _n = cardinality(_citati) AND cardinality(_ids) = _n AND abs(_tot - s.totale) <= 0.02 THEN RETURN _ids; END IF;
    RETURN NULL;
  END IF;

  SELECT array_agg(d.id) INTO _ids FROM public.gest_ddt_liberi(_anag) d WHERE abs(d.totale - s.totale) <= 0.02;
  IF cardinality(_ids) = 1 THEN RETURN _ids; END IF;
  IF cardinality(_ids) > 1 THEN RETURN NULL; END IF;   -- più DDT con lo stesso totale: non si può sapere quale
  SELECT array_agg(d.id), COALESCE(sum(d.totale), 0) INTO _ids, _tot FROM public.gest_ddt_liberi(_anag) d;
  IF _ids IS NOT NULL AND cardinality(_ids) > 1 AND abs(_tot - s.totale) <= 0.02 THEN RETURN _ids; END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.gest_ddt_automatici(UUID) FROM PUBLIC, anon, authenticated;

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
  _scelti UUID[];
  _auto JSONB;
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
      -- prima si prova da soli: i DDT citati in fattura, o gli unici che tornano col totale
      _scelti := public.gest_ddt_automatici(_storica_id);
      IF _scelti IS NOT NULL THEN
        BEGIN
          _auto := public.gest_associa_fattura_ddt(_storica_id, _scelti, false);
        EXCEPTION WHEN OTHERS THEN
          _auto := NULL;
        END;
        IF _auto->>'esito' = 'registrata' THEN
          UPDATE public.gest_fatture_ricevute_registrate
          SET avviso = btrim('Associata in automatico a ' || cardinality(_scelti) || ' DDT in entrata. ' || COALESCE(avviso, ''))
          WHERE storica_id = _storica_id;
          RETURN _auto || jsonb_build_object('automatica', true, 'gia', false, 'ddt', cardinality(_scelti));
        END IF;
      END IF;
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
