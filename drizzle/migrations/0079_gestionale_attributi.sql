-- =====================================================================
-- GESTIONALE — Attributi dei prodotti (Magazzino › Attributi)
--
-- 1. Tabella NUOVA gest_attributi: gli attributi che l'azienda si crea (nome, tipo, unità, valori ammessi).
--    Non si cancellano: si archiviano.
-- 2. Tabella ESISTENTE gest_varianti, due modifiche che non toccano i dati che ci sono:
--    • colonna nuova «attributi» (JSON, parte vuota su tutte le varianti): i valori degli attributi creati dall'azienda;
--    • il vincolo «stessa combinazione una volta sola» ora guarda anche quella colonna, così due varianti
--      che differiscono solo per un attributo nuovo possono esistere. Il vincolo diventa più largo, non più stretto:
--      nessuna variante esistente può violarlo.
-- Giacenze, movimenti, pezze, bagni, documenti: non cambiano.
-- =====================================================================

CREATE TABLE public.gest_attributi (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- la chiave con cui il valore è scritto sulle varianti: non cambia più
  codice        TEXT NOT NULL UNIQUE CHECK (codice ~ '^[a-z][a-z0-9_]{0,39}$'),
  nome          TEXT NOT NULL CHECK (btrim(nome) <> ''),
  tipo          TEXT NOT NULL DEFAULT 'testo' CHECK (tipo IN ('testo','numero','si_no','lista')),
  -- per i numeri: cm, g/m², mm…
  unita         TEXT,
  -- per le liste: i valori tra cui scegliere
  valori        TEXT[] NOT NULL DEFAULT '{}',
  -- a quali categorie di articolo si propone; vuoto = a tutte
  categorie     TEXT[] NOT NULL DEFAULT '{}',
  ordine        INTEGER NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  archiviato_il TIMESTAMPTZ
);
CREATE TRIGGER gest_attributi_updated_at BEFORE UPDATE ON public.gest_attributi FOR EACH ROW EXECUTE FUNCTION public.gest_fn_updated_at();
CREATE TRIGGER gest_attributi_storico AFTER INSERT OR UPDATE ON public.gest_attributi FOR EACH ROW EXECUTE FUNCTION public.gest_fn_storico();
CREATE TRIGGER gest_attributi_no_delete BEFORE DELETE ON public.gest_attributi FOR EACH ROW EXECUTE FUNCTION public.gest_fn_blocca_delete();

ALTER TABLE public.gest_attributi ENABLE ROW LEVEL SECURITY;
CREATE POLICY gest_attributi_select ON public.gest_attributi FOR SELECT TO authenticated
  USING (public.has_permission((select auth.uid()), 'gestionale', 'read'));
CREATE POLICY gest_attributi_insert ON public.gest_attributi FOR INSERT TO authenticated
  WITH CHECK (public.has_permission((select auth.uid()), 'gestionale', 'write'));
CREATE POLICY gest_attributi_update ON public.gest_attributi FOR UPDATE TO authenticated
  USING (public.has_permission((select auth.uid()), 'gestionale', 'write'))
  WITH CHECK (public.has_permission((select auth.uid()), 'gestionale', 'write'));
REVOKE ALL ON public.gest_attributi FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.gest_attributi TO authenticated;
GRANT ALL ON public.gest_attributi TO service_role;

ALTER TABLE public.gest_varianti
  ADD COLUMN attributi JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(attributi) = 'object');

ALTER TABLE public.gest_varianti DROP CONSTRAINT gest_varianti_combinazione_unica;
ALTER TABLE public.gest_varianti ADD CONSTRAINT gest_varianti_combinazione_unica UNIQUE NULLS NOT DISTINCT
  (articolo_id, colore, altezza_cm, peso_gm2, ignifugo, spessore_mm, finitura, formato_larghezza_mm, formato_altezza_mm, attributi);
