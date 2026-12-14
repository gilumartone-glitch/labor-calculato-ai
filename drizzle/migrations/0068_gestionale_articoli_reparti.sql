-- Il listino del Gestionale diventa il listino generale: ogni articolo dice in quali reparti
-- si può usare. Un articolo senza reparti resta a listino ma nessun reparto se lo prende.
ALTER TABLE public.gest_articoli
  ADD COLUMN IF NOT EXISTS reparti text[] NOT NULL DEFAULT '{}'::text[];

-- Solo i reparti che esistono davvero. I doppioni li toglie il codice prima di scrivere
-- (REPARTI.filter in api.ts): un vincolo non può contare i valori distinti senza una sottoquery,
-- e le sottoquery nei CHECK Postgres non le accetta.
ALTER TABLE public.gest_articoli
  DROP CONSTRAINT IF EXISTS gest_articoli_reparti_validi;
ALTER TABLE public.gest_articoli
  ADD CONSTRAINT gest_articoli_reparti_validi CHECK (
    reparti <@ ARRAY['danza', 'pavimenti', 'ignifugo', 'stampa', 'tessuti', 'nastri']::text[]
  );

-- I reparti chiedono «dammi i tuoi articoli»: con l'indice la domanda resta veloce.
CREATE INDEX IF NOT EXISTS gest_articoli_reparti ON public.gest_articoli USING gin (reparti);

-- Quelli che sono già di un reparto per come sono fatti partono già assegnati:
-- i tessuti al reparto tessuti. Gli altri restano vuoti e si assegnano a mano o
-- portando dentro i listini di reparto.
UPDATE public.gest_articoli
   SET reparti = ARRAY['tessuti']::text[]
 WHERE categoria = 'tessuto' AND reparti = '{}'::text[];
