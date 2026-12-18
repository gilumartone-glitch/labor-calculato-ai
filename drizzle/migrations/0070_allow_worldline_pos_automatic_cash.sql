DO $migration$
DECLARE definition text;
BEGIN
 SELECT pg_get_functiondef('public.auto_register_bank_cash(jsonb)'::regprocedure) INTO definition;
 IF position('''CARTA DI DEBITO'',''BANCA'',''GOOGLE''' in definition)=0 THEN
  RAISE EXCEPTION 'Regola automatica inattesa';
 END IF;
 definition := replace(definition, '''CARTA DI DEBITO'',''BANCA'',''GOOGLE''', '''CARTA DI DEBITO'',''BANCA'',''GOOGLE'',''POS''');
 definition := replace(definition,
  'IF NOT FOUND OR b.updated_at IS DISTINCT FROM (entry->>''expected_updated_at'')::timestamptz THEN CONTINUE; END IF;',
  'IF NOT FOUND OR b.updated_at IS DISTINCT FROM (entry->>''expected_updated_at'')::timestamptz THEN CONTINUE; END IF;
  IF entry->>''description'' = ''POS'' AND b.amount <= 0 THEN CONTINUE; END IF;');
 EXECUTE definition;
END $migration$;