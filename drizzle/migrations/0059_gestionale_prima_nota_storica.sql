-- =====================================================================
-- GESTIONALE — Prima nota degli anni precedenti, com'era in Mexal
-- Sola struttura: una tabella nuova gest_. Nessuna modifica a tabelle esistenti.
-- È storico da consultare: non entra nella prima nota del Gestionale né nella Contabilità.
-- =====================================================================
CREATE TABLE public.gest_registrazioni_storiche (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chiave              TEXT NOT NULL,           -- la stessa registrazione non entra due volte
  data                DATE NOT NULL,
  causale             TEXT NOT NULL,           -- sigla Mexal: FE, FR, NE, NR, PG…
  causale_descrizione TEXT,
  numero_documento    TEXT,
  data_documento      DATE,
  descrizione         TEXT,
  protocollo          TEXT,
  dare                NUMERIC(14,2) NOT NULL,
  avere               NUMERIC(14,2) NOT NULL,
  righe               JSONB NOT NULL,          -- [{conto, descrizione, dare, avere}]
  iva                 JSONB NOT NULL DEFAULT '[]'::jsonb,
  testo               TEXT NOT NULL DEFAULT '',-- nomi, conti e numeri in minuscolo, per la ricerca
  importata_il        TIMESTAMPTZ NOT NULL DEFAULT now(),
  importata_da        UUID DEFAULT auth.uid()
);
CREATE UNIQUE INDEX gest_registrazioni_storiche_chiave_idx ON public.gest_registrazioni_storiche (chiave);
CREATE INDEX gest_registrazioni_storiche_data_idx ON public.gest_registrazioni_storiche (data DESC);
CREATE INDEX gest_registrazioni_storiche_righe_idx ON public.gest_registrazioni_storiche USING gin (righe jsonb_path_ops);

CREATE TRIGGER gest_registrazioni_storiche_immutabile BEFORE UPDATE OR DELETE ON public.gest_registrazioni_storiche
  FOR EACH ROW EXECUTE FUNCTION public.gest_fn_solo_inserimento();

REVOKE ALL ON public.gest_registrazioni_storiche FROM anon, authenticated;
GRANT SELECT, INSERT ON public.gest_registrazioni_storiche TO authenticated;
GRANT ALL ON public.gest_registrazioni_storiche TO service_role;

ALTER TABLE public.gest_registrazioni_storiche ENABLE ROW LEVEL SECURITY;
CREATE POLICY gest_registrazioni_storiche_select ON public.gest_registrazioni_storiche FOR SELECT TO authenticated
  USING (public.has_permission(auth.uid(), 'gestionale', 'read'));
CREATE POLICY gest_registrazioni_storiche_insert ON public.gest_registrazioni_storiche FOR INSERT TO authenticated
  WITH CHECK (public.has_permission(auth.uid(), 'gestionale', 'write'));

-- Totali per anno, da confrontare con quelli stampati da Mexal.
CREATE VIEW public.gest_registrazioni_storiche_anni WITH (security_invoker = true) AS
SELECT EXTRACT(YEAR FROM data)::INTEGER AS anno, count(*)::INTEGER AS registrazioni,
       sum(dare)::NUMERIC(16,2) AS dare, sum(avere)::NUMERIC(16,2) AS avere,
       count(*) FILTER (WHERE dare <> avere)::INTEGER AS sbilanciate
FROM public.gest_registrazioni_storiche GROUP BY 1;
GRANT SELECT ON public.gest_registrazioni_storiche_anni TO authenticated, service_role;
