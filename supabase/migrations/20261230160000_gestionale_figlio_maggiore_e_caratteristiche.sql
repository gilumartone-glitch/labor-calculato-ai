-- Prodotti: «figlio maggiore» e caratteristiche che non creano varianti.
--  · figlio_maggiore: la caratteristica che raggruppa le varianti sotto il prodotto (colore, altezza, ignifugo o il codice
--    di un attributo). Vuoto = colore.
--  · caratteristiche: attributi che valgono per tutto il prodotto e NON distinguono le varianti: codice attributo → id del valore.
-- Solo colonne nuove, nessun dato esistente viene cambiato.
ALTER TABLE public.gest_articoli ADD COLUMN IF NOT EXISTS figlio_maggiore TEXT;
ALTER TABLE public.gest_articoli ADD COLUMN IF NOT EXISTS caratteristiche JSONB NOT NULL DEFAULT '{}'::jsonb;
