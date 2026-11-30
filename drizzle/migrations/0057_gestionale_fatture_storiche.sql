-- =====================================================================
-- GESTIONALE — Archivio delle fatture degli anni precedenti (importate dai file XML)
-- Sola struttura: una tabella nuova gest_. Nessuna modifica a tabelle esistenti.
-- Le fatture importate sono storico: non prendono numeri dai numeratori, non muovono il magazzino,
-- non generano scadenze. Restano com'erano nel file; non si modificano e non si cancellano.
-- =====================================================================
CREATE TABLE public.gest_fatture_storiche (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- una fattura si riconosce da chi l'ha emessa, tipo, numero e data: lo stesso file non entra due volte
  chiave            TEXT NOT NULL,
  direzione         TEXT NOT NULL CHECK (direzione IN ('emessa','ricevuta')),
  tipo_documento    TEXT NOT NULL,
  nota_credito      BOOLEAN NOT NULL DEFAULT false,
  numero            TEXT NOT NULL,
  data              DATE NOT NULL,
  anagrafica_id     UUID REFERENCES public.gest_anagrafiche(id),
  controparte       TEXT NOT NULL,
  controparte_piva  TEXT,
  controparte_cf    TEXT,
  imponibile        NUMERIC(14,2) NOT NULL,
  imposta           NUMERIC(14,2) NOT NULL,
  totale            NUMERIC(14,2) NOT NULL,
  divisa            TEXT NOT NULL DEFAULT 'EUR',
  causale           TEXT,
  -- righe, riepilogo IVA, pagamento, riferimenti: letti dal file
  dati              JSONB NOT NULL,
  -- il file originale, senza il contenuto degli allegati
  xml               TEXT,
  nome_file         TEXT,
  importata_il      TIMESTAMPTZ NOT NULL DEFAULT now(),
  importata_da      UUID DEFAULT auth.uid()
);
CREATE UNIQUE INDEX gest_fatture_storiche_chiave_idx ON public.gest_fatture_storiche (chiave);
CREATE INDEX gest_fatture_storiche_data_idx ON public.gest_fatture_storiche (direzione, data DESC);
CREATE INDEX gest_fatture_storiche_piva_idx ON public.gest_fatture_storiche (controparte_piva);
CREATE INDEX gest_fatture_storiche_anagrafica_idx ON public.gest_fatture_storiche (anagrafica_id);

CREATE TRIGGER gest_fatture_storiche_immutabile BEFORE UPDATE OR DELETE ON public.gest_fatture_storiche
  FOR EACH ROW EXECUTE FUNCTION public.gest_fn_solo_inserimento();

REVOKE ALL ON public.gest_fatture_storiche FROM anon, authenticated;
GRANT SELECT, INSERT ON public.gest_fatture_storiche TO authenticated;
GRANT ALL ON public.gest_fatture_storiche TO service_role;

ALTER TABLE public.gest_fatture_storiche ENABLE ROW LEVEL SECURITY;
CREATE POLICY gest_fatture_storiche_select ON public.gest_fatture_storiche FOR SELECT TO authenticated
  USING (public.has_permission(auth.uid(), 'gestionale', 'read'));
CREATE POLICY gest_fatture_storiche_insert ON public.gest_fatture_storiche FOR INSERT TO authenticated
  WITH CHECK (public.has_permission(auth.uid(), 'gestionale', 'write'));
