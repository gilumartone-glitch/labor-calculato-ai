-- =====================================================================
-- GESTIONALE — Le fatture dei fornitori arrivate dallo SDI diventano da sole
-- fatture fornitori confermate, con le scadenze scritte in fattura.
--
-- Sola struttura, oggetti nuovi con prefisso gest_:
--   • gest_fatture_ricevute_registrate: per ogni fattura ricevuta, l'esito della registrazione
--   • gest_registra_fattura_ricevuta(): crea fornitore (se manca), documento, righe, conferma, scadenze
--   • gest_fattura_ricevuta_chiudi(): toglie una fattura dall'elenco «Da controllare»
-- Nessuna tabella esistente viene modificata. La conferma passa da gest_conferma_documento,
-- quindi numerazione, scadenze e voce «in competenza» in Contabilità seguono le regole di sempre.
--
-- Si registrano da sole solo le fatture arrivate dallo SDI in produzione a partire dal giorno
-- scritto in gest_impostazioni «fatture_fornitori_auto_dal» (se manca: 1° gennaio 2027):
-- quelle arrivate prima sono già nel programma precedente e le loro rate arrivano da lì.
-- =====================================================================

CREATE TABLE public.gest_fatture_ricevute_registrate (
  storica_id   UUID PRIMARY KEY REFERENCES public.gest_fatture_storiche(id),
  esito        TEXT NOT NULL CHECK (esito IN ('registrata','da_controllare','ignorata')),
  documento_id UUID REFERENCES public.gest_documenti(id),
  -- perché non è stata registrata da sola
  motivo       TEXT,
  -- registrata, ma con qualcosa da guardare (es. scadenze non coerenti col totale)
  avviso       TEXT,
  creato_il    TIMESTAMPTZ NOT NULL DEFAULT now(),
  aggiornato_il TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- «da controllare» sistemata a mano
  chiusa_il    TIMESTAMPTZ,
  chiusa_da    UUID
);
CREATE INDEX gest_fatture_ricevute_registrate_esito_idx ON public.gest_fatture_ricevute_registrate (esito) WHERE chiusa_il IS NULL;
CREATE INDEX gest_fatture_ricevute_registrate_documento_idx ON public.gest_fatture_ricevute_registrate (documento_id);

REVOKE ALL ON public.gest_fatture_ricevute_registrate FROM anon, authenticated;
GRANT SELECT ON public.gest_fatture_ricevute_registrate TO authenticated;
GRANT ALL ON public.gest_fatture_ricevute_registrate TO service_role;
ALTER TABLE public.gest_fatture_ricevute_registrate ENABLE ROW LEVEL SECURITY;
CREATE POLICY gest_fatture_ricevute_registrate_select ON public.gest_fatture_ricevute_registrate FOR SELECT TO authenticated
  USING (public.has_permission(auth.uid(), 'gestionale', 'read'));

-- Dal codice della modalità di pagamento della fattura elettronica al nome usato nello Scadenzario.
CREATE FUNCTION public.gest_modalita_fe(_codice TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE upper(COALESCE(_codice, ''))
    WHEN 'MP01' THEN 'Contanti' WHEN 'MP02' THEN 'Assegno' WHEN 'MP03' THEN 'Assegno circolare'
    WHEN 'MP05' THEN 'Bonifico' WHEN 'MP08' THEN 'Carta di pagamento' WHEN 'MP09' THEN 'RID' WHEN 'MP12' THEN 'RIBA'
    WHEN 'MP13' THEN 'MAV' WHEN 'MP15' THEN 'Giroconto' WHEN 'MP16' THEN 'Domiciliazione bancaria'
    WHEN 'MP19' THEN 'SEPA Direct Debit' WHEN 'MP20' THEN 'SEPA Direct Debit' WHEN 'MP21' THEN 'SEPA Direct Debit'
    WHEN 'MP23' THEN 'PagoPA' ELSE NULLIF(btrim(COALESCE(_codice, '')), '') END
$$;

-- Un importo scritto all'italiana, per i messaggi: 1220,00
CREATE FUNCTION public.gest_euro_it(_n NUMERIC) RETURNS TEXT
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT replace(to_char(COALESCE(_n, 0), 'FM999999999990.00'), '.', ',')
$$;

CREATE FUNCTION public.gest_registra_fattura_ricevuta(_storica_id UUID, _file_sdi TEXT DEFAULT NULL, _forza BOOLEAN DEFAULT false)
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
  IF FOUND AND (g.esito IN ('registrata', 'ignorata') OR NOT _forza) THEN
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
        SET importo = (_rate->0->>'importo')::NUMERIC, data_scadenza = (_rate->0->>'scadenza')::DATE,
            modalita = public.gest_modalita_fe(_rate->0->>'modalita')
        WHERE id = _sid;
        FOR _i IN 1 .. _n - 1 LOOP
          INSERT INTO public.gest_scadenze (documento_id, anagrafica_id, verso, numero_rata, data_scadenza, importo, modalita)
          VALUES (_doc, _d.anagrafica_id, 'pagamento', _i + 1, (_rate->_i->>'scadenza')::DATE, (_rate->_i->>'importo')::NUMERIC,
                  public.gest_modalita_fe(_rate->_i->>'modalita'));
        END LOOP;
        PERFORM set_config('gest.sistema', _prima, true);
        FOR _sid IN SELECT id FROM public.gest_scadenze WHERE documento_id = _doc ORDER BY numero_rata LOOP
          BEGIN
            PERFORM public.gest_cont_scrivi_competenza(_sid, NULL);
          EXCEPTION WHEN OTHERS THEN
            RAISE WARNING 'Scadenza % non collegata alla Contabilità: %', _sid, SQLERRM;
          END;
        END LOOP;
      ELSIF jsonb_array_length(_tutte) > 0 THEN
        _avviso := 'Le scadenze scritte in fattura non tornano col totale: è stata creata una rata unica alla data della fattura, da controllare nello Scadenzario.';
      END IF;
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

-- Toglie una fattura dall'elenco «Da controllare» dopo averla sistemata a mano. La riga resta, con chi e quando.
CREATE FUNCTION public.gest_fattura_ricevuta_chiudi(_storica_id UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_permission(auth.uid(), 'gestionale', 'write') THEN
    RAISE EXCEPTION 'Permesso negato.';
  END IF;
  UPDATE public.gest_fatture_ricevute_registrate
  SET chiusa_il = now(), chiusa_da = auth.uid(), aggiornato_il = now()
  WHERE storica_id = _storica_id AND esito = 'da_controllare' AND chiusa_il IS NULL;
END $$;

REVOKE ALL ON FUNCTION public.gest_modalita_fe(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.gest_euro_it(NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gest_euro_it(NUMERIC) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.gest_registra_fattura_ricevuta(UUID, TEXT, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.gest_fattura_ricevuta_chiudi(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gest_modalita_fe(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.gest_registra_fattura_ricevuta(UUID, TEXT, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.gest_fattura_ricevuta_chiudi(UUID) TO authenticated, service_role;
