-- =====================================================================
-- GESTIONALE — Attributi: valori registrati, unità, collegamenti tra attributi
--
-- 1. Tabella NUOVA gest_attributi_valori: i valori ammessi di ogni attributo. Sul prodotto non si scrive a mano,
--    si sceglie un valore registrato (o se ne registra uno nuovo); la scritta («520 Cm») la compone il programma,
--    sempre nello stesso formato. Non si cancellano: si archiviano.
-- 2. Tabella gest_attributi (creata oggi): colonne in più per le unità ammesse, per l'attributo da cui dipende
--    («Dimensioni lastra» si apre solo se «Formato» = Lastra) e per dire al programma che cosa rappresenta
--    (altezza, peso…), così le parti che leggono quelle misure continuano a funzionare. Gli attributi già creati
--    restano: quelli «a elenco» e «sì/no» diventano attributi di testo con i loro valori registrati.
-- Varianti, giacenze, movimenti, documenti: non cambiano.
-- =====================================================================

ALTER TABLE public.gest_attributi
  ADD COLUMN unita_ammesse  TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN dipende_da     UUID REFERENCES public.gest_attributi(id),
  ADD COLUMN dipende_valori UUID[] NOT NULL DEFAULT '{}',
  ADD COLUMN ruolo          TEXT CHECK (ruolo IN ('colore','altezza','peso','spessore','finitura','formato_lastra')),
  ADD CONSTRAINT gest_attributi_non_da_se CHECK (dipende_da IS NULL OR dipende_da <> id);
CREATE UNIQUE INDEX gest_attributi_ruolo_unico ON public.gest_attributi (ruolo) WHERE ruolo IS NOT NULL AND archiviato_il IS NULL;

CREATE TABLE public.gest_attributi_valori (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attributo_id  UUID NOT NULL REFERENCES public.gest_attributi(id),
  -- come si legge, composta dal programma: «Rosso», «520 Cm», «3050 × 2050 Mm»
  etichetta     TEXT NOT NULL CHECK (btrim(etichetta) <> ''),
  -- la stessa scritta senza maiuscole, accenti e spazi doppi: due valori uguali non entrano due volte
  chiave        TEXT NOT NULL CHECK (btrim(chiave) <> ''),
  numero        NUMERIC(14,4),
  numero2       NUMERIC(14,4),
  unita         TEXT,
  ordine        INTEGER NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  archiviato_il TIMESTAMPTZ,
  UNIQUE (attributo_id, chiave)
);
CREATE INDEX gest_attributi_valori_attributo_idx ON public.gest_attributi_valori (attributo_id);
CREATE TRIGGER gest_attributi_valori_updated_at BEFORE UPDATE ON public.gest_attributi_valori FOR EACH ROW EXECUTE FUNCTION public.gest_fn_updated_at();
CREATE TRIGGER gest_attributi_valori_storico AFTER INSERT OR UPDATE ON public.gest_attributi_valori FOR EACH ROW EXECUTE FUNCTION public.gest_fn_storico();
CREATE TRIGGER gest_attributi_valori_no_delete BEFORE DELETE ON public.gest_attributi_valori FOR EACH ROW EXECUTE FUNCTION public.gest_fn_blocca_delete();

ALTER TABLE public.gest_attributi_valori ENABLE ROW LEVEL SECURITY;
CREATE POLICY gest_attributi_valori_select ON public.gest_attributi_valori FOR SELECT TO authenticated
  USING (public.has_permission((select auth.uid()), 'gestionale', 'read'));
CREATE POLICY gest_attributi_valori_insert ON public.gest_attributi_valori FOR INSERT TO authenticated
  WITH CHECK (public.has_permission((select auth.uid()), 'gestionale', 'write'));
CREATE POLICY gest_attributi_valori_update ON public.gest_attributi_valori FOR UPDATE TO authenticated
  USING (public.has_permission((select auth.uid()), 'gestionale', 'write'))
  WITH CHECK (public.has_permission((select auth.uid()), 'gestionale', 'write'));
REVOKE ALL ON public.gest_attributi_valori FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.gest_attributi_valori TO authenticated;
GRANT ALL ON public.gest_attributi_valori TO service_role;

-- Gli attributi creati col primo modulo passano al nuovo modo.
UPDATE public.gest_attributi SET unita_ammesse = ARRAY[btrim(unita)] WHERE unita IS NOT NULL AND btrim(unita) <> '';
INSERT INTO public.gest_attributi_valori (attributo_id, etichetta, chiave, ordine)
SELECT a.id, btrim(v.testo), lower(regexp_replace(btrim(v.testo), '\s+', ' ', 'g')), v.n
FROM public.gest_attributi a, unnest(a.valori) WITH ORDINALITY AS v(testo, n)
WHERE a.tipo = 'lista' AND btrim(v.testo) <> ''
ON CONFLICT DO NOTHING;
INSERT INTO public.gest_attributi_valori (attributo_id, etichetta, chiave, ordine)
SELECT a.id, x.e, lower(x.e), x.n FROM public.gest_attributi a, (VALUES ('Sì', 1), ('No', 2)) AS x(e, n) WHERE a.tipo = 'si_no'
ON CONFLICT DO NOTHING;
ALTER TABLE public.gest_attributi DROP CONSTRAINT gest_attributi_tipo_check;
UPDATE public.gest_attributi SET tipo = 'testo' WHERE tipo IN ('lista', 'si_no');
ALTER TABLE public.gest_attributi ADD CONSTRAINT gest_attributi_tipo_check CHECK (tipo IN ('testo','numero','dimensioni'));
