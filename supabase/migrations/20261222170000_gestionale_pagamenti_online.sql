-- =====================================================================
-- GESTIONALE — Pagamento online delle conferme d'ordine (Stripe)
-- UNA TABELLA NUOVA. Nessuna tabella, funzione o riga esistente viene modificata.
--   gest_pagamenti_online: una riga per documento. Tiene la scelta fatta sul documento
--   (offrire il collegamento: come da regola, sempre, mai), il codice del collegamento
--   che riceve il cliente (flow.tecnofra.it/paga/<codice>), l'importo da far pagare e,
--   a pagamento avvenuto, quando, quanto e con che metodo.
-- Chi usa il Gestionale prepara il collegamento e ne cambia l'importo finché è aperto.
-- «Pagato» lo scrive solo la funzione gestionale-pagamento, dopo averlo verificato da Stripe:
-- dal browser non si può segnare un documento come pagato, né riaprirne uno pagato.
-- La chiave di Stripe sta cifrata in gest_segreti, come le altre.
-- =====================================================================
CREATE TABLE public.gest_pagamenti_online (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  documento_id      UUID NOT NULL UNIQUE REFERENCES public.gest_documenti(id),
  codice            TEXT NOT NULL UNIQUE CHECK (codice ~ '^[A-Za-z0-9_-]{20,64}$'),
  offerta           TEXT NOT NULL DEFAULT 'auto' CHECK (offerta IN ('auto', 'si', 'no')),
  -- importo scelto a mano (un acconto); NULL = quanto resta da pagare del documento
  importo_fisso     NUMERIC(12,2) CHECK (importo_fisso IS NULL OR importo_fisso > 0),
  -- quello che il collegamento fa pagare adesso; NULL finché il collegamento non è offerto
  importo           NUMERIC(12,2) CHECK (importo IS NULL OR importo > 0),
  descrizione       TEXT,
  stato             TEXT NOT NULL DEFAULT 'aperto' CHECK (stato IN ('aperto', 'pagato')),
  pagato_il         TIMESTAMPTZ,
  importo_pagato    NUMERIC(12,2),
  metodo            TEXT,
  stripe_sessione   TEXT,
  stripe_pagamento  TEXT,
  creato_da         UUID DEFAULT auth.uid(),
  creato_il         TIMESTAMPTZ NOT NULL DEFAULT now(),
  aggiornato_il     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT gest_pagamenti_online_pagato CHECK (stato = 'aperto' OR (pagato_il IS NOT NULL AND importo_pagato IS NOT NULL))
);

ALTER TABLE public.gest_pagamenti_online ENABLE ROW LEVEL SECURITY;

CREATE POLICY "gest_pagamenti_online_select" ON public.gest_pagamenti_online
  FOR SELECT TO authenticated
  USING (public.has_permission(auth.uid(), 'gestionale', 'read'));

-- si prepara solo un collegamento aperto, senza dati di pagamento
CREATE POLICY "gest_pagamenti_online_insert" ON public.gest_pagamenti_online
  FOR INSERT TO authenticated
  WITH CHECK (public.has_permission(auth.uid(), 'gestionale', 'write')
    AND stato = 'aperto' AND pagato_il IS NULL AND importo_pagato IS NULL AND metodo IS NULL
    AND stripe_sessione IS NULL AND stripe_pagamento IS NULL);

-- si tocca solo finché è aperto, e resta aperto: «pagato» lo scrive la funzione col ruolo di servizio
CREATE POLICY "gest_pagamenti_online_update" ON public.gest_pagamenti_online
  FOR UPDATE TO authenticated
  USING (public.has_permission(auth.uid(), 'gestionale', 'write') AND stato = 'aperto')
  WITH CHECK (public.has_permission(auth.uid(), 'gestionale', 'write')
    AND stato = 'aperto' AND pagato_il IS NULL AND importo_pagato IS NULL AND metodo IS NULL
    AND stripe_pagamento IS NULL);

-- niente DELETE: nel Gestionale non si cancella
REVOKE ALL ON public.gest_pagamenti_online FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.gest_pagamenti_online TO authenticated;
GRANT ALL ON public.gest_pagamenti_online TO service_role;
