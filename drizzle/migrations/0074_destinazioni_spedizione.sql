-- =====================================================================
-- Indirizzi di spedizione dei clienti e luogo di destinazione degli ordini di produzione
-- 1) TABELLA NUOVA gest_destinazioni: gli indirizzi di spedizione di un cliente (più d'uno:
--    sede, teatri, magazzini), uno dei quali può essere quello proposto per primo.
--    Non si cancellano: si archiviano.
-- 2) UNA COLONNA NUOVA su una tabella esistente: production_orders.destinazione (JSONB, vuota
--    per tutti gli ordini che ci sono già). È la copia del luogo scelto quando il lavoro va al
--    Flow: così la Logistica lo legge senza avere accesso al Gestionale, e resta quello anche
--    se poi l'indirizzo del cliente cambia. Vuota = «da scegliere», lo indica la Logistica.
-- Nessun dato esistente viene modificato; nessun'altra tabella, policy o funzione viene toccata.
-- =====================================================================
CREATE TABLE public.gest_destinazioni (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  anagrafica_id  UUID NOT NULL REFERENCES public.gest_anagrafiche(id),
  nome           TEXT NOT NULL CHECK (btrim(nome) <> ''),   -- «Teatro Bellini», «Magazzino»…
  presso         TEXT,                                      -- persona o reparto a cui consegnare
  indirizzo      TEXT NOT NULL CHECK (btrim(indirizzo) <> ''),
  cap            TEXT,
  citta          TEXT,
  provincia      TEXT,
  nazione        TEXT NOT NULL DEFAULT 'IT',
  telefono       TEXT,
  note           TEXT,
  predefinita    BOOLEAN NOT NULL DEFAULT false,
  archiviata_il  TIMESTAMPTZ,
  creato_da      UUID DEFAULT auth.uid(),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX gest_destinazioni_anagrafica ON public.gest_destinazioni (anagrafica_id) WHERE archiviata_il IS NULL;
-- una sola predefinita per cliente
CREATE UNIQUE INDEX gest_destinazioni_predefinita_una ON public.gest_destinazioni (anagrafica_id) WHERE predefinita AND archiviata_il IS NULL;

ALTER TABLE public.gest_destinazioni ENABLE ROW LEVEL SECURITY;
CREATE POLICY "gest_destinazioni_select" ON public.gest_destinazioni
  FOR SELECT TO authenticated USING ((select public.has_permission((select auth.uid()), 'gestionale', 'read')));
CREATE POLICY "gest_destinazioni_insert" ON public.gest_destinazioni
  FOR INSERT TO authenticated WITH CHECK ((select public.has_permission((select auth.uid()), 'gestionale', 'write')));
CREATE POLICY "gest_destinazioni_update" ON public.gest_destinazioni
  FOR UPDATE TO authenticated
  USING ((select public.has_permission((select auth.uid()), 'gestionale', 'write')))
  WITH CHECK ((select public.has_permission((select auth.uid()), 'gestionale', 'write')));
-- niente DELETE: nel Gestionale non si cancella
REVOKE ALL ON public.gest_destinazioni FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.gest_destinazioni TO authenticated;
GRANT ALL ON public.gest_destinazioni TO service_role;

ALTER TABLE public.production_orders
  ADD COLUMN destinazione JSONB
  CONSTRAINT production_orders_destinazione_oggetto CHECK (destinazione IS NULL OR jsonb_typeof(destinazione) = 'object');
