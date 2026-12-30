-- Prodotti collegati (30/12/2026): aggiungendo una variante a un documento di vendita entrano anche le sue collegate.
--   assoluto: stanno sempre insieme (componenti A, B, C di un bicomponente): non se ne toglie una sola;
--   relativo: l'una porta l'altra (base → finitura), ma la riga aggiunta si può togliere.
-- Tabella nuova, nessun dato esistente toccato. Un collegamento tolto si archivia, non si cancella.

CREATE TABLE public.gest_varianti_collegate (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  variante_id   UUID NOT NULL REFERENCES public.gest_varianti(id),
  collegata_id  UUID NOT NULL REFERENCES public.gest_varianti(id),
  tipo          TEXT NOT NULL CHECK (tipo IN ('assoluto', 'relativo')),
  -- quante unità della collegata per ogni unità della variante
  quantita      NUMERIC(12,4) NOT NULL DEFAULT 1 CHECK (quantita > 0),
  creato_il     TIMESTAMPTZ NOT NULL DEFAULT now(),
  creato_da     UUID DEFAULT auth.uid(),
  archiviato_il TIMESTAMPTZ,
  CHECK (variante_id <> collegata_id)
);
CREATE UNIQUE INDEX gest_varianti_collegate_unica ON public.gest_varianti_collegate (variante_id, collegata_id) WHERE archiviato_il IS NULL;
CREATE INDEX gest_varianti_collegate_collegata_idx ON public.gest_varianti_collegate (collegata_id) WHERE archiviato_il IS NULL;

REVOKE ALL ON public.gest_varianti_collegate FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.gest_varianti_collegate TO authenticated;
GRANT ALL ON public.gest_varianti_collegate TO service_role;
ALTER TABLE public.gest_varianti_collegate ENABLE ROW LEVEL SECURITY;
CREATE POLICY gest_varianti_collegate_select ON public.gest_varianti_collegate FOR SELECT TO authenticated
  USING (public.has_permission((select auth.uid()), 'gestionale', 'read'));
CREATE POLICY gest_varianti_collegate_insert ON public.gest_varianti_collegate FOR INSERT TO authenticated
  WITH CHECK (public.has_permission((select auth.uid()), 'gestionale', 'write'));
CREATE POLICY gest_varianti_collegate_update ON public.gest_varianti_collegate FOR UPDATE TO authenticated
  USING (public.has_permission((select auth.uid()), 'gestionale', 'write'))
  WITH CHECK (public.has_permission((select auth.uid()), 'gestionale', 'write'));
CREATE TRIGGER gest_varianti_collegate_no_delete BEFORE DELETE ON public.gest_varianti_collegate
  FOR EACH ROW EXECUTE FUNCTION public.gest_fn_blocca_delete();
