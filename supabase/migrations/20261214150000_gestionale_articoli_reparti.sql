-- Il listino del Gestionale diventa il listino generale: ogni articolo dice in quali reparti
-- si può usare. Un articolo senza reparti resta a listino ma nessun reparto se lo prende.
ALTER TABLE public.gest_articoli
  ADD COLUMN IF NOT EXISTS reparti text[] NOT NULL DEFAULT '{}'::text[];

-- Solo i reparti che esistono davvero, senza doppioni.
ALTER TABLE public.gest_articoli
  DROP CONSTRAINT IF EXISTS gest_articoli_reparti_validi;
ALTER TABLE public.gest_articoli
  ADD CONSTRAINT gest_articoli_reparti_validi CHECK (
    reparti <@ ARRAY['danza', 'pavimenti', 'ignifugo', 'stampa', 'tessuti', 'nastri']::text[]
    AND array_length(reparti, 1) IS NOT DISTINCT FROM array_length(ARRAY(SELECT DISTINCT unnest(reparti)), 1)
  );

-- I reparti chiedono «dammi i tuoi articoli»: con l'indice la domanda resta veloce.
CREATE INDEX IF NOT EXISTS gest_articoli_reparti ON public.gest_articoli USING gin (reparti);

-- Quelli che sono già di un reparto per come sono fatti partono già assegnati:
-- i tessuti al reparto tessuti. Gli altri restano vuoti e si assegnano a mano o
-- portando dentro i listini di reparto.
UPDATE public.gest_articoli
   SET reparti = ARRAY['tessuti']::text[]
 WHERE categoria = 'tessuto' AND reparti = '{}'::text[];
