INSERT INTO public.app_pages(key,label,description,ordine)
SELECT 'progettazione_' || d.key, 'Progettazione · ' || d.label, 'Permessi del reparto in Progettazione', 110 + d.n
FROM (VALUES ('stampa','Laboratorio',1),('tappezzeria','Tappezzeria',2),('falegnameria','Falegnameria',3),('stampa_3d','Stampa 3D',4),('magazzino','Vendite',5),('montaggi','Montaggi',6)) d(key,label,n)
ON CONFLICT(key) DO NOTHING;
INSERT INTO public.app_pages(key,label,description,ordine)
SELECT 'produzione_' || d.key, 'Produzione · ' || d.label, 'Permessi delle attività del reparto in Produzione', 130 + d.n
FROM (VALUES ('progettazione','Progettazione',1),('laboratorio','Laboratorio',2),('stampa','Stampa',3),('taglio','Taglio',4),('tappezzeria','Tappezzeria',5),('falegnameria','Falegnameria',6),('stampa_3d','Stampa 3D',7),('assemblaggio','Assemblaggio',8),('magazzino','Magazzino',9),('acquisti','Acquisti',10),('vendite','Vendite',11),('montaggi','Montaggi',12),('amministrazione','Amministrazione',13),('altro','Altro',14)) d(key,label,n)
ON CONFLICT(key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.department_permission_allows(_user uuid, _scope text, _dept text, _required public.permission_level)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT public.has_role(_user,'admin') OR COALESCE((SELECT CASE WHEN _required='read' THEN p.level IN ('read','write') ELSE p.level='write' END FROM public.user_permissions p WHERE p.user_id=_user AND p.page_key=_scope || '_' || CASE WHEN _dept='stampa3d' THEN 'stampa_3d' ELSE _dept END),true)
$$;
REVOKE ALL ON FUNCTION public.department_permission_allows(uuid,text,text,public.permission_level) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.department_permission_allows(uuid,text,text,public.permission_level) TO authenticated,service_role;

CREATE POLICY department_sub_read ON public.production_sub_orders AS RESTRICTIVE FOR SELECT TO authenticated
USING(public.department_permission_allows((select auth.uid()),'produzione',dept::text,'read'));
CREATE POLICY department_checklist_read ON public.production_sub_checklist AS RESTRICTIVE FOR SELECT TO authenticated
USING(EXISTS(SELECT 1 FROM public.production_sub_orders s WHERE s.id=sub_id));

CREATE OR REPLACE FUNCTION public.guard_production_department_write()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE payload jsonb; previous jsonb; d text; uid uuid:=auth.uid();
BEGIN
 IF uid IS NULL OR public.has_role(uid,'admin') THEN IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF; END IF;
 IF TG_OP<>'DELETE' THEN payload:=to_jsonb(NEW); END IF;
 IF TG_OP<>'INSERT' THEN previous:=to_jsonb(OLD); END IF;
 IF TG_TABLE_NAME='production_sub_orders' THEN
   IF payload IS NOT NULL AND NOT public.department_permission_allows(uid,'produzione',payload->>'dept','write') THEN RAISE EXCEPTION 'Reparto in sola lettura' USING ERRCODE='42501'; END IF;
   IF previous IS NOT NULL AND NOT public.department_permission_allows(uid,'produzione',previous->>'dept','write') THEN RAISE EXCEPTION 'Reparto in sola lettura' USING ERRCODE='42501'; END IF;
 ELSIF TG_TABLE_NAME='production_sub_checklist' THEN
   FOR d IN SELECT DISTINCT s.dept::text FROM public.production_sub_orders s WHERE s.id IN ((payload->>'sub_id')::uuid,(previous->>'sub_id')::uuid) LOOP
     IF NOT public.department_permission_allows(uid,'produzione',d,'write') THEN RAISE EXCEPTION 'Reparto in sola lettura' USING ERRCODE='42501'; END IF;
   END LOOP;
 ELSE
   FOR d IN SELECT DISTINCT s.dept::text FROM public.production_sub_orders s WHERE s.order_id=(previous->>'id')::uuid LOOP
     IF NOT public.department_permission_allows(uid,'produzione',d,'write') THEN RAISE EXCEPTION 'Ordine con reparti in sola lettura' USING ERRCODE='42501'; END IF;
   END LOOP;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
REVOKE ALL ON FUNCTION public.guard_production_department_write() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER department_sub_write BEFORE INSERT OR UPDATE OR DELETE ON public.production_sub_orders FOR EACH ROW EXECUTE FUNCTION public.guard_production_department_write();
CREATE TRIGGER department_checklist_write BEFORE INSERT OR UPDATE OR DELETE ON public.production_sub_checklist FOR EACH ROW EXECUTE FUNCTION public.guard_production_department_write();
CREATE TRIGGER department_order_write BEFORE UPDATE OR DELETE ON public.production_orders FOR EACH ROW EXECUTE FUNCTION public.guard_production_department_write();

CREATE OR REPLACE FUNCTION public.department_snapshot_part(_snapshot jsonb,_dept text)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path=public AS $$
DECLARE s jsonb:=COALESCE(_snapshot,'{}'); deps jsonb; part jsonb; carts jsonb;
BEGIN
 deps:=COALESCE(s->'departments',s#>'{designState,departments}','{}');
 IF jsonb_typeof(deps)='array' THEN SELECT value INTO part FROM jsonb_array_elements(deps) WHERE value->>'key'=_dept LIMIT 1; ELSE part:=deps->_dept; END IF;
 IF part IS NOT NULL AND NOT EXISTS(SELECT 1 FROM jsonb_each(CASE WHEN jsonb_typeof(part)='object' THEN part ELSE '{}' END) e WHERE jsonb_typeof(e.value)='array' AND jsonb_array_length(e.value)>0) THEN part:=NULL; END IF;
 carts:=COALESCE(s->'salesCarts',s#>'{designState,salesCarts}','{}');
 RETURN jsonb_strip_nulls(jsonb_build_object('department',part,'cart',CASE WHEN _dept='stampa_3d' THEN NULLIF(carts->'stampa3d','[]'::jsonb) WHEN _dept='magazzino' THEN carts-'stampa3d' ELSE NULL END,'module',COALESCE(s->_dept,s#>ARRAY['designState',_dept])));
END $$;
REVOKE ALL ON FUNCTION public.department_snapshot_part(jsonb,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.department_snapshot_part(jsonb,text) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.guard_design_department_write()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE d text; uid uuid:=auth.uid(); old_snapshot jsonb:='{}'; new_snapshot jsonb:='{}'; key text;
BEGIN
 IF uid IS NULL OR public.has_role(uid,'admin') THEN IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF; END IF;
 IF TG_TABLE_NAME='catalogs' THEN
   IF TG_OP='DELETE' THEN key:=OLD.dept; ELSE key:=NEW.dept; END IF;
   d:=CASE WHEN key LIKE 'stampa3d:%' THEN 'stampa_3d' WHEN key LIKE '%falegnameria%' THEN 'falegnameria' WHEN key LIKE '%montaggi%' THEN 'montaggi' WHEN key IN ('stampa','tappezzeria','falegnameria') THEN key ELSE NULL END;
   IF d IS NOT NULL AND NOT public.department_permission_allows(uid,'progettazione',d,'write') THEN RAISE EXCEPTION 'Reparto in sola lettura' USING ERRCODE='42501'; END IF;
 ELSE
   IF TG_OP<>'INSERT' THEN old_snapshot:=OLD.snapshot; END IF;
   IF TG_OP<>'DELETE' THEN new_snapshot:=NEW.snapshot; END IF;
   FOREACH d IN ARRAY ARRAY['stampa','tappezzeria','falegnameria','stampa_3d','magazzino','montaggi'] LOOP
     IF public.department_snapshot_part(old_snapshot,d) IS DISTINCT FROM public.department_snapshot_part(new_snapshot,d) AND NOT public.department_permission_allows(uid,'progettazione',d,'write') THEN RAISE EXCEPTION 'Reparto in sola lettura: %',d USING ERRCODE='42501'; END IF;
   END LOOP;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
REVOKE ALL ON FUNCTION public.guard_design_department_write() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER department_draft_write BEFORE INSERT OR UPDATE OR DELETE ON public.design_drafts FOR EACH ROW EXECUTE FUNCTION public.guard_design_department_write();
CREATE TRIGGER department_catalog_write BEFORE INSERT OR UPDATE OR DELETE ON public.catalogs FOR EACH ROW EXECUTE FUNCTION public.guard_design_department_write();