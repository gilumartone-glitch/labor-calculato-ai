DROP POLICY IF EXISTS "lavori-svolti read" ON storage.objects;
CREATE POLICY "lavori-svolti read" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'lavori-svolti'
    AND (public.has_role(auth.uid(), 'admin')
      OR public.has_permission(auth.uid(), 'marketing', 'read')
      OR public.has_permission(auth.uid(), 'marketing', 'write'))
  );

DROP POLICY IF EXISTS "lavori-svolti write" ON storage.objects;
CREATE POLICY "lavori-svolti write" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'lavori-svolti'
    AND (public.has_role(auth.uid(), 'admin') OR public.has_permission(auth.uid(), 'marketing', 'write'))
  );

DROP POLICY IF EXISTS "lavori-svolti update" ON storage.objects;
CREATE POLICY "lavori-svolti update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'lavori-svolti'
    AND (public.has_role(auth.uid(), 'admin') OR public.has_permission(auth.uid(), 'marketing', 'write'))
  );

DROP POLICY IF EXISTS "lavori-svolti delete" ON storage.objects;
CREATE POLICY "lavori-svolti delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'lavori-svolti'
    AND (public.has_role(auth.uid(), 'admin') OR public.has_permission(auth.uid(), 'marketing', 'write'))
  );