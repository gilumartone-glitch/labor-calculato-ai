-- =====================================================================
-- GESTIONALE — Il fornitore dell'articolo e l'uso del suo codice
--
-- Solo colonne nuove su tabelle esistenti, tutte vuote / spente in partenza: nessun dato cambia.
--   • gest_anagrafiche.usa_codice_fornitore: sulla scheda di un fornitore, «per i suoi articoli vale sempre il suo codice»
--   • gest_articoli.fornitore_id: il fornitore abituale dell'articolo
--   • gest_articoli.usa_codice_fornitore: lo stesso, deciso sul singolo articolo
-- Con l'opzione accesa, sui documenti (anche ai clienti) l'articolo esce col codice del fornitore.
-- =====================================================================
ALTER TABLE public.gest_anagrafiche ADD COLUMN usa_codice_fornitore BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.gest_articoli
  ADD COLUMN fornitore_id UUID REFERENCES public.gest_anagrafiche(id),
  ADD COLUMN usa_codice_fornitore BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX gest_articoli_fornitore_idx ON public.gest_articoli (fornitore_id) WHERE fornitore_id IS NOT NULL;
