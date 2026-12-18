ALTER POLICY "Gestionale legge gli invii WhatsApp" ON public.gest_whatsapp_invii
  USING ((select public.has_permission((select auth.uid()), 'gestionale', 'read')));

ALTER POLICY "Gestionale registra gli invii WhatsApp" ON public.gest_whatsapp_invii
  WITH CHECK ((select public.has_permission((select auth.uid()), 'gestionale', 'write')) AND creato_da = (select auth.uid()));