-- =====================================================================
-- Invio diretto dei documenti su WhatsApp (tramite Telnyx): il registro degli invii lo deve poter dire.
-- TABELLA ESISTENTE gest_whatsapp_invii, due ritocchi che non toccano le righe che ci sono:
--  1) il controllo su «canale» accetta anche 'api' (invio fatto dal Gestionale, non aprendo WhatsApp),
--     oltre ad 'app' e 'web' di prima;
--  2) UNA COLONNA NUOVA, messaggio_id (vuota per tutte le righe esistenti): il numero del messaggio dato
--     da Telnyx, con cui si chiede l'esito della consegna.
-- Policy, trigger e permessi restano quelli: registro di sola aggiunta. Nessun'altra tabella o funzione è toccata.
-- =====================================================================
ALTER TABLE public.gest_whatsapp_invii DROP CONSTRAINT IF EXISTS gest_whatsapp_invii_canale_check;
ALTER TABLE public.gest_whatsapp_invii ADD CONSTRAINT gest_whatsapp_invii_canale_check CHECK (canale IN ('app', 'web', 'api'));
ALTER TABLE public.gest_whatsapp_invii ADD COLUMN messaggio_id TEXT;
