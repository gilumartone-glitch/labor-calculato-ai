-- Tessuti: due prezzi di vendita (pezza intera e taglio) e peso al m² sul prodotto madre.
--  · gest_varianti.prezzo_um resta il prezzo «a pezza»; prezzo_taglio_um è il prezzo «al taglio» (vuoto = non previsto).
--  · gest_articoli.peso_gm2: il peso vale per tutto il prodotto, non distingue le varianti.
-- Solo colonne nuove, nessun dato esistente viene cambiato.
ALTER TABLE public.gest_varianti ADD COLUMN IF NOT EXISTS prezzo_taglio_um NUMERIC(12,4) CHECK (prezzo_taglio_um IS NULL OR prezzo_taglio_um >= 0);
ALTER TABLE public.gest_articoli ADD COLUMN IF NOT EXISTS peso_gm2 NUMERIC(10,2) CHECK (peso_gm2 IS NULL OR peso_gm2 > 0);
-- Tessuti: come si mette l'altezza del rotolo nel pezzo da confezionare (serve alla Progettazione).
--  orizzontale (predefinito) = l'altezza del rotolo corre in larghezza; verticale = corre in altezza.
ALTER TABLE public.gest_articoli ADD COLUMN IF NOT EXISTS altezza_pezzo TEXT NOT NULL DEFAULT 'orizzontale' CHECK (altezza_pezzo IN ('orizzontale','verticale'));
