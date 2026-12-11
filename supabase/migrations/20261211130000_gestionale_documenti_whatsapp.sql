-- Magazzino dei PDF dei documenti da mandare su WhatsApp.
-- WhatsApp non allega file da un link: il PDF si carica qui e nel messaggio va il link firmato.
-- Il bucket NON è pubblico: si raggiunge solo con un link firmato, che scade.
INSERT INTO storage.buckets (id, name, public)
VALUES ('gest-documenti', 'gest-documenti', false)
ON CONFLICT (id) DO NOTHING;

-- Carica e rilegge solo chi lavora nel Gestionale; il link firmato lo crea chi ha la lettura.
CREATE POLICY "Gestionale legge gest-documenti"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'gest-documenti' AND public.has_permission(auth.uid(), 'gestionale', 'read'));

CREATE POLICY "Gestionale carica gest-documenti"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'gest-documenti' AND public.has_permission(auth.uid(), 'gestionale', 'write'));

-- Nessuna policy di UPDATE o DELETE: un documento mandato al cliente non si sostituisce
-- e non si cancella, come tutto il resto del Gestionale.
