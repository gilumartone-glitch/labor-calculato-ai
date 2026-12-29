-- Banche: Stripe accanto a Credem, BNL e PayPal.
-- Allarga soltanto i due vincoli sul nome della banca; nessun dato toccato, nessuna tabella nuova.
ALTER TABLE public.bank_transactions DROP CONSTRAINT IF EXISTS bank_transactions_bank_check;
ALTER TABLE public.bank_transactions ADD CONSTRAINT bank_transactions_bank_check CHECK (bank = ANY (ARRAY['Credem'::text, 'BNL'::text, 'PayPal'::text, 'Stripe'::text]));
ALTER TABLE public.bank_accounts DROP CONSTRAINT IF EXISTS bank_accounts_bank_check;
ALTER TABLE public.bank_accounts ADD CONSTRAINT bank_accounts_bank_check CHECK (bank = ANY (ARRAY['Credem'::text, 'BNL'::text, 'PayPal'::text, 'Stripe'::text]));
