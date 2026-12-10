-- =====================================================================
-- GESTIONALE — Scarico automatico delle fatture ricevute dallo SDI
-- Solo oggetti nuovi gest_: nessuna modifica a tabelle esistenti.
-- Ogni ora, dalle 7 alle 20 (ora italiana), il database chiama la funzione
-- gestionale-sdi, che scarica da Aruba i file nuovi e li mette "in arrivo".
-- =====================================================================

-- I file arrivati, così come li dà Aruba (base64). Il Gestionale li legge e li mette in archivio alla prima apertura.
CREATE TABLE public.gest_sdi_ricevute (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ambiente       TEXT NOT NULL CHECK (ambiente IN ('prova','produzione')),
  nome_file      TEXT NOT NULL,
  mittente       TEXT,
  numero         TEXT,
  data           TEXT,
  contenuto      TEXT NOT NULL,
  scaricata_il   TIMESTAMPTZ NOT NULL DEFAULT now(),
  archiviata_il  TIMESTAMPTZ,
  archiviata_da  UUID,
  esito          TEXT,
  UNIQUE (ambiente, nome_file)
);
CREATE INDEX gest_sdi_ricevute_attesa_idx ON public.gest_sdi_ricevute (scaricata_il) WHERE archiviata_il IS NULL;

-- Il registro dei controlli: quando, quante trovate, quante nuove, eventuale errore.
CREATE TABLE public.gest_sdi_controlli (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  eseguito_il  TIMESTAMPTZ NOT NULL DEFAULT now(),
  ambiente     TEXT NOT NULL,
  trovate      INTEGER NOT NULL DEFAULT 0,
  nuove        INTEGER NOT NULL DEFAULT 0,
  errore       TEXT
);
CREATE INDEX gest_sdi_controlli_quando_idx ON public.gest_sdi_controlli (eseguito_il DESC);

-- Dove chiamare e con quale parola d'ordine. Riga unica, visibile solo al servizio.
CREATE TABLE public.gest_sdi_automatico (
  id          BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  attivo      BOOLEAN NOT NULL DEFAULT true,
  indirizzo   TEXT NOT NULL,
  chiave_pubblica TEXT NOT NULL,
  parola      TEXT NOT NULL DEFAULT (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  ultimo_giro TEXT
);
INSERT INTO public.gest_sdi_automatico (indirizzo, chiave_pubblica)
VALUES ('https://oylveuwfvsijguwzlauw.supabase.co/functions/v1/gestionale-sdi', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im95bHZldXdmdnNpamd1d3psYXV3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg1OTU4NjMsImV4cCI6MjA5NDE3MTg2M30.lSrUmQLS1ilqPKwdUoCZwZslnai_Z8BIqODm02C92MI');

CREATE FUNCTION public.gest_fn_sdi_niente_cancellazioni_ricevute() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Le fatture ricevute dallo SDI e il registro dei controlli non si cancellano.';
END $$;
CREATE TRIGGER gest_sdi_ricevute_niente_cancellazioni BEFORE DELETE ON public.gest_sdi_ricevute
  FOR EACH ROW EXECUTE FUNCTION public.gest_fn_sdi_niente_cancellazioni_ricevute();
CREATE TRIGGER gest_sdi_controlli_niente_cancellazioni BEFORE DELETE ON public.gest_sdi_controlli
  FOR EACH ROW EXECUTE FUNCTION public.gest_fn_sdi_niente_cancellazioni_ricevute();

REVOKE ALL ON public.gest_sdi_ricevute, public.gest_sdi_controlli, public.gest_sdi_automatico FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.gest_sdi_ricevute, public.gest_sdi_controlli TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.gest_sdi_ricevute, public.gest_sdi_controlli TO service_role;
GRANT SELECT ON public.gest_sdi_automatico TO service_role;
ALTER TABLE public.gest_sdi_ricevute ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gest_sdi_controlli ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gest_sdi_automatico ENABLE ROW LEVEL SECURITY;
CREATE POLICY gest_sdi_ricevute_select ON public.gest_sdi_ricevute FOR SELECT TO authenticated
  USING (public.has_permission(auth.uid(), 'gestionale', 'read'));
CREATE POLICY gest_sdi_controlli_select ON public.gest_sdi_controlli FOR SELECT TO authenticated
  USING (public.has_permission(auth.uid(), 'gestionale', 'read'));

-- Il Gestionale segna i file che ha letto e messo in archivio (o che non è riuscito a leggere, con il motivo).
CREATE FUNCTION public.gest_sdi_segna_archiviate(_ids UUID[], _esito TEXT) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n INTEGER;
BEGIN
  IF NOT public.has_permission(auth.uid(), 'gestionale', 'write') THEN
    RAISE EXCEPTION 'Non hai il permesso di archiviare le fatture ricevute.';
  END IF;
  UPDATE public.gest_sdi_ricevute SET archiviata_il = now(), archiviata_da = auth.uid(), esito = left(_esito, 300)
   WHERE id = ANY(_ids) AND archiviata_il IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.gest_sdi_segna_archiviate(UUID[], TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gest_sdi_segna_archiviate(UUID[], TEXT) TO authenticated;

-- L'amministratore accende e spegne il controllo automatico.
CREATE FUNCTION public.gest_sdi_automatico_stato(_attivo BOOLEAN DEFAULT NULL) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE esito BOOLEAN;
BEGIN
  IF _attivo IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = 'admin') THEN
      RAISE EXCEPTION 'Il controllo automatico lo cambia solo l''amministratore.';
    END IF;
    UPDATE public.gest_sdi_automatico SET attivo = _attivo WHERE id;
  ELSIF NOT public.has_permission(auth.uid(), 'gestionale', 'read') THEN
    RAISE EXCEPTION 'Non hai accesso al Gestionale.';
  END IF;
  SELECT attivo INTO esito FROM public.gest_sdi_automatico WHERE id;
  RETURN COALESCE(esito, false);
END $$;
REVOKE ALL ON FUNCTION public.gest_sdi_automatico_stato(BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gest_sdi_automatico_stato(BOOLEAN) TO authenticated;

-- Chiamata ogni ora dal pianificatore: parte solo dalle 7 alle 20 italiane e una volta sola per ora.
CREATE FUNCTION public.gest_sdi_avvia_controllo() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.gest_sdi_automatico%ROWTYPE;
        adesso TIMESTAMP := now() AT TIME ZONE 'Europe/Rome';
        giro TEXT := to_char(adesso, 'YYYY-MM-DD HH24');
BEGIN
  IF extract(hour FROM adesso) < 7 OR extract(hour FROM adesso) > 20 THEN RETURN; END IF;
  SELECT * INTO c FROM public.gest_sdi_automatico WHERE id AND attivo FOR UPDATE;
  IF NOT FOUND OR c.ultimo_giro = giro THEN RETURN; END IF;
  PERFORM net.http_post(
    url := c.indirizzo,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || c.chiave_pubblica, 'apikey', c.chiave_pubblica, 'x-gest-sdi-parola', c.parola),
    body := '{"azione":"automatico"}'::jsonb,
    timeout_milliseconds := 60000);
  UPDATE public.gest_sdi_automatico SET ultimo_giro = giro WHERE id;
END $$;
REVOKE ALL ON FUNCTION public.gest_sdi_avvia_controllo() FROM PUBLIC, anon, authenticated;

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'gestionale-sdi-ricevute';
SELECT cron.schedule('gestionale-sdi-ricevute', '7 * * * *', $$SELECT public.gest_sdi_avvia_controllo()$$);
