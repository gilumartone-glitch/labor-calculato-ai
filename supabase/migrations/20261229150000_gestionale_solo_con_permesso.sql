-- Nel Gestionale entra solo chi ha il permesso acceso sulla pagina «gestionale» (Vedi o Modifica), amministratori compresi,
-- e solo se l'account è attivo. Per tutte le altre pagine non cambia niente: l'amministratore passa sempre.
-- Cambia solo la funzione has_permission; nessuna tabella toccata.
CREATE OR REPLACE FUNCTION public.has_permission(_user_id UUID, _page TEXT, _required public.permission_level)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT
    (_page <> 'gestionale' AND public.has_role(_user_id, 'admin'))
    OR (
      EXISTS (
        SELECT 1 FROM public.user_permissions up
        WHERE up.user_id = _user_id
          AND up.page_key = _page
          AND (
            (_required = 'read'  AND up.level IN ('read','write'))
            OR (_required = 'write' AND up.level = 'write')
          )
      )
      AND (
        _page <> 'gestionale'
        OR public.has_role(_user_id, 'admin')
        OR COALESCE((SELECT p.approved FROM public.profiles p WHERE p.id = _user_id), false)
      )
    )
$$;
