-- =====================================================================
-- GESTIONALE — Reparti modificabili e codice del fornitore sulle varianti
--
-- 1. Tabella NUOVA gest_reparti: i reparti del listino li gestisce l'operatore (nome, sigla per i codici, ordine).
--    Parte con i sei di sempre. Non si cancellano: si archiviano.
-- 2. gest_articoli (esistente): si toglie il vincolo che ammetteva solo quei sei reparti, altrimenti un reparto nuovo
--    non si potrebbe assegnare. I reparti già assegnati agli articoli non cambiano.
-- 3. gest_varianti (esistente): colonna nuova «codice_fornitore», vuota su tutte, per riconoscere l'articolo quando
--    si carica la merce con il codice di chi la vende.
-- =====================================================================

CREATE TABLE public.gest_reparti (
  codice        TEXT PRIMARY KEY CHECK (codice ~ '^[a-z][a-z0-9_]{0,39}$'),
  nome          TEXT NOT NULL CHECK (btrim(nome) <> ''),
  -- le lettere con cui comincia il codice dei prodotti del reparto (TES per Tessuti)
  sigla         TEXT NOT NULL CHECK (sigla ~ '^[A-Z0-9]{2,4}$'),
  ordine        INTEGER NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  archiviato_il TIMESTAMPTZ
);
CREATE TRIGGER gest_reparti_updated_at BEFORE UPDATE ON public.gest_reparti FOR EACH ROW EXECUTE FUNCTION public.gest_fn_updated_at();
CREATE TRIGGER gest_reparti_no_delete BEFORE DELETE ON public.gest_reparti FOR EACH ROW EXECUTE FUNCTION public.gest_fn_blocca_delete();

ALTER TABLE public.gest_reparti ENABLE ROW LEVEL SECURITY;
CREATE POLICY gest_reparti_select ON public.gest_reparti FOR SELECT TO authenticated
  USING (public.has_permission((select auth.uid()), 'gestionale', 'read'));
CREATE POLICY gest_reparti_insert ON public.gest_reparti FOR INSERT TO authenticated
  WITH CHECK (public.has_permission((select auth.uid()), 'gestionale', 'write'));
CREATE POLICY gest_reparti_update ON public.gest_reparti FOR UPDATE TO authenticated
  USING (public.has_permission((select auth.uid()), 'gestionale', 'write'))
  WITH CHECK (public.has_permission((select auth.uid()), 'gestionale', 'write'));
REVOKE ALL ON public.gest_reparti FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.gest_reparti TO authenticated;
GRANT ALL ON public.gest_reparti TO service_role;

INSERT INTO public.gest_reparti (codice, nome, sigla, ordine) VALUES
  ('danza', 'Tappeto danza', 'TAP', 1), ('pavimenti', 'Pavimentazioni', 'PAV', 2), ('ignifugo', 'Vernici ignifughe', 'VER', 3),
  ('stampa', 'Prodotti stampa', 'PRO', 4), ('tessuti', 'Tessuti', 'TES', 5), ('nastri', 'Nastri', 'NAS', 6);

ALTER TABLE public.gest_articoli DROP CONSTRAINT IF EXISTS gest_articoli_reparti_validi;

ALTER TABLE public.gest_varianti ADD COLUMN codice_fornitore TEXT;
CREATE INDEX gest_varianti_codice_fornitore_idx ON public.gest_varianti (lower(codice_fornitore)) WHERE codice_fornitore IS NOT NULL;
