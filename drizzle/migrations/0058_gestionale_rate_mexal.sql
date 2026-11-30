-- =====================================================================
-- GESTIONALE — Partite aperte portate da Mexal nello scadenzario
-- Tocca gest_scadenze (colonne nuove, documento non più obbligatorio), le due viste che la leggono
-- e la funzione che scrive la voce in Contabilità. Nessun dato viene cambiato o cancellato.
-- Le rate di Mexal entrano SENZA voce in Contabilità: si collegano a mano, una per una, se serve.
-- =====================================================================
ALTER TABLE public.gest_scadenze
  ALTER COLUMN documento_id DROP NOT NULL,
  ADD COLUMN origine          TEXT NOT NULL DEFAULT 'documento' CHECK (origine IN ('documento','mexal')),
  ADD COLUMN riferimento      TEXT,      -- documento d'origine com'era in Mexal, es. «FE 335»
  ADD COLUMN riferimento_data DATE,
  ADD COLUMN intestatario     TEXT,      -- nome com'era in Mexal, se manca la scheda
  ADD COLUMN chiave_esterna   TEXT,      -- la stessa rata non entra due volte
  ADD CONSTRAINT gest_scadenze_origine_coerente CHECK ((origine = 'documento') = (documento_id IS NOT NULL));
CREATE UNIQUE INDEX gest_scadenze_chiave_esterna_idx ON public.gest_scadenze (chiave_esterna) WHERE chiave_esterna IS NOT NULL;

CREATE OR REPLACE VIEW public.gest_scadenzario WITH (security_invoker = true) AS
SELECT s.id, s.documento_id, s.anagrafica_id, s.verso, s.numero_rata, s.data_scadenza, s.importo, s.modalita, s.note,
       COALESCE(d.tipo, CASE WHEN s.verso = 'pagamento' THEN 'fattura_fornitore' WHEN s.importo < 0 THEN 'nota_credito' ELSE 'fattura' END) AS documento_tipo, d.numero AS documento_numero, d.anno AS documento_anno, d.serie AS documento_serie,
       COALESCE(d.data, s.riferimento_data) AS documento_data, COALESCE(d.riferimento_esterno, s.riferimento) AS riferimento_esterno,
       COALESCE(d.intestatario->>'ragione_sociale', a.ragione_sociale, s.intestatario) AS ragione_sociale,
       COALESCE(p.pagato, 0)::NUMERIC(14,2) AS pagato,
       (s.importo - COALESCE(p.pagato, 0))::NUMERIC(14,2) AS residuo,
       p.ultimo_pagamento,
       CASE
         WHEN s.importo - COALESCE(p.pagato, 0) = 0 THEN 'saldata'
         WHEN s.data_scadenza < CURRENT_DATE THEN 'scaduta'
         WHEN COALESCE(p.pagato, 0) <> 0 THEN 'parziale'
         ELSE 'aperta'
       END AS stato,
       (s.contabilita_movimento_id IS NOT NULL) AS in_contabilita, s.origine
FROM public.gest_scadenze s
LEFT JOIN public.gest_documenti d ON d.id = s.documento_id
LEFT JOIN public.gest_anagrafiche a ON a.id = s.anagrafica_id
LEFT JOIN LATERAL (
  SELECT sum(importo) AS pagato, max(data) AS ultimo_pagamento FROM public.gest_pagamenti WHERE scadenza_id = s.id
) p ON true
WHERE s.annullata_il IS NULL;

CREATE OR REPLACE VIEW public.gest_prima_nota_vista WITH (security_invoker = true) AS
SELECT 'F' || p.id AS id, p.data,
       CASE WHEN (s.verso = 'incasso') = (p.importo > 0) THEN 'entrata' ELSE 'uscita' END AS verso,
       abs(p.importo)::NUMERIC(14,2) AS importo,
       COALESCE(p.conto, 'da indicare') AS conto,
       COALESCE(d.intestatario->>'ragione_sociale', a.ragione_sociale, s.intestatario, '') AS ragione_sociale,
       COALESCE(d.tipo, CASE WHEN s.verso = 'pagamento' THEN 'fattura_fornitore' WHEN s.importo < 0 THEN 'nota_credito' ELSE 'fattura' END) AS documento_tipo,
       COALESCE(d.numero || CASE WHEN d.serie <> '' THEN '/' || d.serie ELSE '' END || '/' || d.anno, s.riferimento) AS documento_numero,
       COALESCE(d.riferimento_esterno, s.riferimento) AS documento_rif,
       COALESCE(p.nota, '') AS descrizione,
       p.origine, (p.storno_di IS NOT NULL) AS e_storno, p.creato_il,
       s.documento_id, p.scadenza_id, NULL::BIGINT AS manuale_id, p.id AS pagamento_id
FROM public.gest_pagamenti p
JOIN public.gest_scadenze s ON s.id = p.scadenza_id
LEFT JOIN public.gest_documenti d ON d.id = s.documento_id
LEFT JOIN public.gest_anagrafiche a ON a.id = s.anagrafica_id
UNION ALL
SELECT 'M' || m.id, m.data,
       CASE WHEN m.importo > 0 THEN m.verso WHEN m.verso = 'entrata' THEN 'uscita' ELSE 'entrata' END,
       abs(m.importo)::NUMERIC(14,2), m.conto,
       COALESCE(a.ragione_sociale, ''), NULL, NULL, m.documento_rif, m.descrizione,
       'manuale', (m.storno_di IS NOT NULL), m.creato_il,
       NULL, NULL, m.id, NULL
FROM public.gest_prima_nota m
LEFT JOIN public.gest_anagrafiche a ON a.id = m.anagrafica_id;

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

-- Importa le rate aperte lette dalla stampa dello scadenzario di Mexal.
-- _rate: [{chiave, verso, conto, nome, scadenza, importo, riferimento, riferimento_data, modalita}]
CREATE FUNCTION public.gest_importa_rate_mexal(_rate JSONB) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _r JSONB;
  _n INTEGER := 0;
  _fatte INTEGER;
  _prima TEXT;
BEGIN
  IF NOT public.has_permission(auth.uid(), 'gestionale', 'write') THEN
    RAISE EXCEPTION 'Non hai il permesso di scrivere nel Gestionale.';
  END IF;
  IF jsonb_typeof(_rate) <> 'array' THEN
    RAISE EXCEPTION 'Elenco delle rate non valido.';
  END IF;
  _prima := COALESCE(current_setting('gest.sistema', true), '');
  PERFORM set_config('gest.sistema', '1', true);
  FOR _r IN SELECT * FROM jsonb_array_elements(_rate) LOOP
    IF COALESCE(_r->>'chiave', '') = '' OR (_r->>'importo')::NUMERIC = 0 OR _r->>'verso' NOT IN ('incasso','pagamento') THEN
      PERFORM set_config('gest.sistema', _prima, true);
      RAISE EXCEPTION 'Rata non valida: %', _r;
    END IF;
    INSERT INTO public.gest_scadenze (documento_id, anagrafica_id, verso, numero_rata, data_scadenza, importo, modalita,
                                      origine, riferimento, riferimento_data, intestatario, chiave_esterna)
    VALUES (NULL, (SELECT id FROM public.gest_anagrafiche WHERE codice_mexal = _r->>'conto'),
            _r->>'verso', 1, (_r->>'scadenza')::DATE, (_r->>'importo')::NUMERIC, NULLIF(_r->>'modalita', ''),
            'mexal', _r->>'riferimento', NULLIF(_r->>'riferimento_data', '')::DATE, _r->>'nome', _r->>'chiave')
    ON CONFLICT (chiave_esterna) WHERE chiave_esterna IS NOT NULL DO NOTHING;
    GET DIAGNOSTICS _fatte = ROW_COUNT;
    _n := _n + _fatte;
  END LOOP;
  PERFORM set_config('gest.sistema', _prima, true);
  RETURN _n;
END $$;

-- Una rata di Mexal importata per errore si annulla (resta in archivio), purché non abbia incassi o pagamenti.
CREATE FUNCTION public.gest_annulla_rata_mexal(_scadenza_id UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _s public.gest_scadenze;
  _prima TEXT;
BEGIN
  IF NOT public.has_permission(auth.uid(), 'gestionale', 'write') THEN
    RAISE EXCEPTION 'Non hai il permesso di scrivere nel Gestionale.';
  END IF;
  SELECT * INTO _s FROM public.gest_scadenze WHERE id = _scadenza_id FOR UPDATE;
  IF NOT FOUND OR _s.origine <> 'mexal' THEN
    RAISE EXCEPTION 'Si annullano così solo le rate arrivate da Mexal.';
  END IF;
  IF _s.annullata_il IS NOT NULL THEN
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM public.gest_pagamenti WHERE scadenza_id = _scadenza_id GROUP BY scadenza_id HAVING sum(importo) <> 0) THEN
    RAISE EXCEPTION 'La rata ha incassi o pagamenti: prima vanno stornati.';
  END IF;
  IF _s.contabilita_movimento_id IS NOT NULL THEN
    PERFORM public.gest_cont_togli_competenza(_s.id);
  END IF;
  _prima := COALESCE(current_setting('gest.sistema', true), '');
  PERFORM set_config('gest.sistema', '1', true);
  UPDATE public.gest_scadenze SET annullata_il = now() WHERE id = _scadenza_id;
  PERFORM set_config('gest.sistema', _prima, true);
END $$;

REVOKE ALL ON FUNCTION public.gest_importa_rate_mexal(JSONB), public.gest_annulla_rata_mexal(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gest_importa_rate_mexal(JSONB), public.gest_annulla_rata_mexal(UUID) TO authenticated, service_role;
GRANT SELECT ON public.gest_scadenzario, public.gest_prima_nota_vista TO authenticated, service_role;
