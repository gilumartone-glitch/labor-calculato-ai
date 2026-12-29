-- Gestionale — copia notturna automatica di TUTTO il database, fuori da Lovable.
-- Solo oggetti nuovi: nessuna tabella esistente viene toccata.
-- Ogni notte il pianificatore chiama la funzione «gestionale-copia», che legge le tabelle a pezzi,
-- le comprime, le cifra con la parola scelta dal titolare e le deposita nello spazio esterno (S3).

-- 1. Dove chiamare e con quale parola d'ordine. Riga unica, visibile solo al servizio. ------------
CREATE TABLE public.gest_copia_automatica (
  id          BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  attivo      BOOLEAN NOT NULL DEFAULT false,
  indirizzo   TEXT NOT NULL,
  chiave_pubblica TEXT NOT NULL,
  parola      TEXT NOT NULL DEFAULT (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  ultimo_giro TEXT
);
-- indirizzo e chiave pubblica sono gli stessi dello scarico automatico delle fatture
INSERT INTO public.gest_copia_automatica (indirizzo, chiave_pubblica)
SELECT replace(indirizzo, '/gestionale-sdi', '/gestionale-copia'), chiave_pubblica FROM public.gest_sdi_automatico WHERE id;

-- 2. Il registro delle copie: una riga per copia, con l'avanzamento finché è in corso. ------------
CREATE TABLE public.gest_copie_notturne (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  giorno        DATE NOT NULL,
  origine       TEXT NOT NULL DEFAULT 'automatica' CHECK (origine IN ('automatica', 'manuale')),
  stato         TEXT NOT NULL DEFAULT 'in_corso' CHECK (stato IN ('in_corso', 'ok', 'errore')),
  avviata_il    TIMESTAMPTZ NOT NULL DEFAULT now(),
  aggiornata_il TIMESTAMPTZ NOT NULL DEFAULT now(),
  finita_il     TIMESTAMPTZ,
  cartella      TEXT NOT NULL,
  tabelle       INTEGER NOT NULL DEFAULT 0,
  righe         BIGINT NOT NULL DEFAULT 0,
  byte          BIGINT NOT NULL DEFAULT 0,
  parti         INTEGER NOT NULL DEFAULT 0,
  tolte         INTEGER NOT NULL DEFAULT 0,
  errore        TEXT,
  avanzamento   JSONB
);
CREATE INDEX gest_copie_notturne_quando_idx ON public.gest_copie_notturne (avviata_il DESC);
CREATE TRIGGER gest_copie_notturne_niente_cancellazioni BEFORE DELETE ON public.gest_copie_notturne
  FOR EACH ROW EXECUTE FUNCTION public.gest_fn_blocca_delete();

REVOKE ALL ON public.gest_copia_automatica, public.gest_copie_notturne FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON public.gest_copia_automatica TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.gest_copie_notturne TO service_role;
ALTER TABLE public.gest_copia_automatica ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gest_copie_notturne ENABLE ROW LEVEL SECURITY;
-- nessuna policy: il browser non le legge mai, passa dalla funzione

-- 3. Quali tabelle entrano nella copia: tutte quelle di «public», tranne chiavi, password e gettoni. --
CREATE FUNCTION public.gest_copia_elenco_tabelle()
RETURNS TABLE (nome TEXT, righe_stimate BIGINT, byte_totali BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.relname::text, GREATEST(c.reltuples, 0)::bigint, pg_total_relation_size(c.oid)
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r'
    AND c.relname NOT IN (
      'gest_segreti', 'gest_caselle_email_segreti', 'gest_sdi_automatico', 'gest_copia_automatica', 'gest_copie_notturne',
      'bank_provider_connections', 'bank_provider_settings', 'bank_obio_runtime',
      'notification_push_config', 'push_subscriptions', 'email_unsubscribe_tokens')
    AND c.relname !~* '(segret|secret|token|password|credential)'
  ORDER BY c.relname;
$$;
REVOKE ALL ON FUNCTION public.gest_copia_elenco_tabelle() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gest_copia_elenco_tabelle() TO service_role;

-- 4. Lettura di un pezzo di tabella, sempre nello stesso ordine (chiave primaria, altrimenti posizione). --
--    Restituisce TESTO, una riga JSON per linea: così i numeri arrivano scritti com'erano
--    (chi li rilegge come numeri perderebbe cifre sui valori grandi o con molti decimali).
CREATE FUNCTION public.gest_copia_leggi(_tabella TEXT, _da BIGINT, _quante INTEGER)
RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE _ordine TEXT; _righe TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.gest_copia_elenco_tabelle() e WHERE e.nome = _tabella) THEN
    RAISE EXCEPTION 'Tabella fuori dalla copia: %', _tabella;
  END IF;
  IF _da < 0 OR _quante < 1 OR _quante > 20000 THEN
    RAISE EXCEPTION 'Intervallo non valido.';
  END IF;
  SELECT string_agg(format('t.%I', a.attname), ', ' ORDER BY array_position(i.indkey::int2[], a.attnum))
    INTO _ordine
  FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey::int2[])
  WHERE i.indrelid = format('public.%I', _tabella)::regclass AND i.indisprimary;
  EXECUTE format(
    'SELECT COALESCE(string_agg(x.r::text, E''\n'' ORDER BY x.n), '''') FROM (SELECT to_jsonb(t) AS r, row_number() OVER (ORDER BY %s) AS n FROM public.%I t ORDER BY %s OFFSET %s LIMIT %s) x',
    COALESCE(_ordine, 't.ctid'), _tabella, COALESCE(_ordine, 't.ctid'), _da, _quante)
  INTO _righe;
  RETURN _righe;
END $$;
REVOKE ALL ON FUNCTION public.gest_copia_leggi(TEXT, BIGINT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gest_copia_leggi(TEXT, BIGINT, INTEGER) TO service_role;

-- 5. Chiamata ogni ora dal pianificatore: parte solo alle 2 di notte italiane, una volta al giorno. --
CREATE FUNCTION public.gest_copia_avvia() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.gest_copia_automatica%ROWTYPE;
        adesso TIMESTAMP := now() AT TIME ZONE 'Europe/Rome';
        giro TEXT := to_char(adesso, 'YYYY-MM-DD');
BEGIN
  IF extract(hour FROM adesso) <> 2 THEN RETURN; END IF;
  SELECT * INTO c FROM public.gest_copia_automatica WHERE id AND attivo FOR UPDATE;
  IF NOT FOUND OR c.ultimo_giro = giro THEN RETURN; END IF;
  PERFORM net.http_post(
    url := c.indirizzo,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || c.chiave_pubblica, 'apikey', c.chiave_pubblica, 'x-gest-copia-parola', c.parola),
    body := '{"azione":"automatico"}'::jsonb,
    timeout_milliseconds := 150000);
  UPDATE public.gest_copia_automatica SET ultimo_giro = giro WHERE id;
END $$;
REVOKE ALL ON FUNCTION public.gest_copia_avvia() FROM PUBLIC, anon, authenticated;
