CREATE OR REPLACE FUNCTION public.add_contabilita_contact(_key text, _name text, _type text, _email text DEFAULT NULL, _phone text DEFAULT NULL)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_old jsonb; v_list jsonb; v_name text := btrim(COALESCE(_name,'')); v_found jsonb; v_pos int; v_contact jsonb;
 v_u numeric := floor(extract(epoch FROM clock_timestamp())*1000);
BEGIN
 IF auth.uid() IS NULL OR NOT public.can_use_contabilita(auth.uid()) THEN RAISE EXCEPTION 'Non autorizzato'; END IF;
 IF _key IS NULL OR _key !~ '^main(-[0-9]{4})?$' THEN RAISE EXCEPTION 'Chiave non valida'; END IF;
 IF v_name = '' OR length(v_name) > 200 THEN RAISE EXCEPTION 'Nome contatto richiesto'; END IF;
 IF _type IS NULL OR _type NOT IN ('cliente','fornitore','entrambi') THEN RAISE EXCEPTION 'Tipo contatto non valido'; END IF;
 IF length(COALESCE(_email,'')) > 320 OR length(COALESCE(_phone,'')) > 60 THEN RAISE EXCEPTION 'Dati contatto troppo lunghi'; END IF;
 SELECT s.data INTO v_old FROM public.contabilita_state s WHERE s.key = _key FOR UPDATE;
 IF v_old IS NULL THEN RAISE EXCEPTION 'Contabilità non trovata'; END IF;
 v_list := CASE WHEN jsonb_typeof(v_old->'contacts')='array' THEN v_old->'contacts' ELSE '[]'::jsonb END;
 SELECT e.value, (e.ord - 1)::int INTO v_found, v_pos
 FROM jsonb_array_elements(v_list) WITH ORDINALITY AS e(value, ord)
 WHERE lower(btrim(COALESCE(e.value->>'name',''))) = lower(v_name)
 ORDER BY e.ord LIMIT 1;
 IF v_found IS NOT NULL THEN
  -- Già in anagrafica: al massimo diventa «entrambi». Nient'altro cambia.
  IF COALESCE(v_found->>'type','cliente') = _type OR v_found->>'type' = 'entrambi' THEN RETURN v_found; END IF;
  v_contact := v_found || jsonb_build_object('type','entrambi','_u',v_u);
  v_list := jsonb_set(v_list, ARRAY[v_pos::text], v_contact);
 ELSE
  v_contact := jsonb_strip_nulls(jsonb_build_object(
   'id', gen_random_uuid()::text, 'type', _type, 'name', v_name,
   'email', NULLIF(btrim(COALESCE(_email,'')),''), 'phone', NULLIF(btrim(COALESCE(_phone,'')),''),
   'createdAt', to_char(now() AT TIME ZONE 'utc','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), '_u', v_u));
  v_list := v_list || jsonb_build_array(v_contact);
 END IF;
 -- Si tocca solo l'elenco dei contatti: stipendi, movimenti e tutto il resto restano come sono.
 UPDATE public.contabilita_state SET data = jsonb_set(v_old,'{contacts}',v_list), updated_by = auth.uid(), updated_at = now() WHERE key = _key;
 RETURN v_contact;
END $function$;

REVOKE ALL ON FUNCTION public.add_contabilita_contact(text,text,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_contabilita_contact(text,text,text,text,text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.save_contabilita_state_public(_key text, _data jsonb)
 RETURNS timestamp with time zone LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_old jsonb; v_keep jsonb := '{}'::jsonb; v_new jsonb; v_at timestamptz; k text; v_owner boolean; v_del jsonb := '{}'::jsonb; lk text; v_lists text[];
BEGIN
 IF auth.uid() IS NULL OR NOT public.can_use_contabilita(auth.uid()) THEN RAISE EXCEPTION 'Non autorizzato'; END IF;
 v_owner := public.is_salary_owner(auth.uid());
 SELECT s.data INTO v_old FROM public.contabilita_state s WHERE s.key = _key FOR UPDATE;
 -- Una parte che manca nel salvataggio resta com'era: un salvataggio incompleto non svuota niente.
 v_new := COALESCE(v_old,'{}'::jsonb) || COALESCE(_data,'{}'::jsonb);
 IF v_owner THEN
  IF jsonb_typeof(v_new->'salaries')='array' THEN
   v_new := jsonb_set(v_new,'{salaries}',(SELECT COALESCE(jsonb_agg(x),'[]'::jsonb) FROM jsonb_array_elements(v_new->'salaries') x WHERE COALESCE(x->>'id','') NOT LIKE 'agg-%'));
  END IF;
  -- Anche gli stipendi si uniscono riga per riga: spariscono solo quelli cancellati espressamente.
  v_lists := ARRAY['movements','fixedExpenses','contacts','salaries'];
 ELSE
  IF v_old IS NOT NULL THEN
   FOREACH k IN ARRAY public.contabilita_payroll_keys() LOOP
    IF v_old ? k THEN v_keep := v_keep || jsonb_build_object(k,v_old->k); END IF;
   END LOOP;
  END IF;
  v_new := (v_new - public.contabilita_payroll_keys()) || v_keep;
  v_lists := ARRAY['movements','fixedExpenses','contacts'];
 END IF;
 IF v_old IS NOT NULL THEN
  FOREACH lk IN ARRAY v_lists LOOP
   v_del := v_del || jsonb_build_object(lk, (
    SELECT COALESCE(jsonb_agg(DISTINCT x),'[]'::jsonb) FROM (
     SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(v_old->'deletedIds'->lk)='array' THEN v_old->'deletedIds'->lk ELSE '[]'::jsonb END) x
     UNION SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(v_new->'deletedIds'->lk)='array' THEN v_new->'deletedIds'->lk ELSE '[]'::jsonb END)
    ) t));
   IF v_new ? lk OR v_old ? lk THEN v_new := jsonb_set(v_new,ARRAY[lk],public.contabilita_merge_list(v_new->lk,v_old->lk,v_del->lk)); END IF;
  END LOOP;
  v_new := jsonb_set(v_new,'{deletedIds}',COALESCE(v_new->'deletedIds','{}'::jsonb) || v_del);
 END IF;
 IF v_owner THEN
  v_new := jsonb_set(v_new,'{deletedIds}',COALESCE(v_new->'deletedIds','{}'::jsonb) || jsonb_build_object('salaries', public.contabilita_agg_tombstones(v_new->'deletedIds'->'salaries')));
 END IF;
 IF v_new ? 'hoursLog' OR v_old ? 'hoursLog' THEN
  v_new := jsonb_set(v_new,'{hoursLog}',public.contabilita_merge_hours(v_new->'hoursLog',v_old->'hoursLog'));
 END IF;
 INSERT INTO public.contabilita_state(key,data,updated_by) VALUES (_key,v_new,auth.uid())
 ON CONFLICT (key) DO UPDATE SET data=EXCLUDED.data,updated_by=EXCLUDED.updated_by,updated_at=now()
 RETURNING contabilita_state.updated_at INTO v_at;
 RETURN v_at;
END $function$;