-- Copia notturna: entrano anche gli utenti di accesso (auth.users e auth.identities), con le password così come le
-- tiene il sistema (già illeggibili). Così, ripristinando in un database nuovo, ognuno rientra con la sua password.
-- Le chiavi dei servizi restano fuori. Cambiano solo le due funzioni create con la copia notturna: nessuna tabella toccata.

CREATE OR REPLACE FUNCTION public.gest_copia_elenco_tabelle()
RETURNS TABLE (nome TEXT, righe_stimate BIGINT, byte_totali BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.relname::text, GREATEST(c.reltuples, 0)::bigint, pg_total_relation_size(c.oid)
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r'
    AND c.relname NOT IN (
      'gest_segreti', 'gest_caselle_email_segreti', 'gest_sdi_automatico', 'gest_copia_automatica', 'gest_copie_notturne',
      'bank_provider_connections', 'bank_provider_settings', 'bank_obio_runtime',
      'notification_push_config', 'push_subscriptions', 'email_unsubscribe_tokens')
    AND c.relname !~* '(segret|secret|token|password|credential)'
  UNION ALL
  -- gli utenti: solo se chi esegue può leggerli (altrimenti la copia si fa lo stesso, senza)
  SELECT 'auth.' || c.relname, GREATEST(c.reltuples, 0)::bigint, pg_total_relation_size(c.oid)
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'auth' AND c.relkind = 'r' AND c.relname IN ('users', 'identities')
    AND has_schema_privilege(current_user, 'auth', 'USAGE') AND has_table_privilege(current_user, c.oid, 'SELECT')
  ORDER BY 1;
$$;
REVOKE ALL ON FUNCTION public.gest_copia_elenco_tabelle() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gest_copia_elenco_tabelle() TO service_role;

CREATE OR REPLACE FUNCTION public.gest_copia_leggi(_tabella TEXT, _da BIGINT, _quante INTEGER)
RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE _ordine TEXT; _righe TEXT;
        _schema TEXT := CASE WHEN _tabella LIKE 'auth.%' THEN 'auth' ELSE 'public' END;
        _nome TEXT := CASE WHEN _tabella LIKE 'auth.%' THEN substr(_tabella, 6) ELSE _tabella END;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.gest_copia_elenco_tabelle() e WHERE e.nome = _tabella) THEN
    RAISE EXCEPTION 'Tabella fuori dalla copia: %', _tabella;
  END IF;
  IF _da < 0 OR _quante < 1 OR _quante > 20000 THEN
    RAISE EXCEPTION 'Intervallo non valido.';
  END IF;
  SELECT string_agg(format('t.%I', a.attname), ', ' ORDER BY array_position(i.indkey::int2[], a.attnum))
    INTO _ordine
  FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey::int2[])
  WHERE i.indrelid = format('%I.%I', _schema, _nome)::regclass AND i.indisprimary;
  EXECUTE format(
    'SELECT COALESCE(string_agg(x.r::text, E''\n'' ORDER BY x.n), '''') FROM (SELECT to_jsonb(t) AS r, row_number() OVER (ORDER BY %s) AS n FROM %I.%I t ORDER BY %s OFFSET %s LIMIT %s) x',
    COALESCE(_ordine, 't.ctid'), _schema, _nome, COALESCE(_ordine, 't.ctid'), _da, _quante)
  INTO _righe;
  RETURN _righe;
END $$;
REVOKE ALL ON FUNCTION public.gest_copia_leggi(TEXT, BIGINT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gest_copia_leggi(TEXT, BIGINT, INTEGER) TO service_role;
