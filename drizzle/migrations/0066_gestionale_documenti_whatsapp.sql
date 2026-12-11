CREATE POLICY "Gestionale legge gest-documenti"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'gest-documenti' AND public.has_permission(auth.uid(), 'gestionale', 'read'));

CREATE POLICY "Gestionale carica gest-documenti"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'gest-documenti' AND public.has_permission(auth.uid(), 'gestionale', 'write'));