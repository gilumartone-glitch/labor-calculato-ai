-- Spostando la data di una scadenza collegata alla Contabilità, la voce NON viene più tolta e ricreata:
-- resta la stessa voce (stesso id, descrizione, numero di fattura, acconti, integrazioni, dati di prima) e cambia solo la data.
-- Se la nuova data cade in un altro anno, la voce passa così com'è nella Contabilità di quell'anno.
-- Una voce già in cassa non si tocca. Se la Contabilità dell'anno nuovo non esiste ancora, la voce resta dov'è.
-- Cambia solo la funzione del trigger gest_scadenze_sposta: nessuna tabella e nessun dato toccati da questa migrazione.

CREATE OR REPLACE FUNCTION public.gest_fn_scadenza_sposta()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  _da TEXT; _a TEXT; _id TEXT; _v JSONB; _w JSONB; _voce JSONB; _del JSONB; _prima TEXT;
BEGIN
  IF NEW.data_scadenza IS DISTINCT FROM OLD.data_scadenza AND OLD.contabilita_movimento_id IS NOT NULL AND NEW.annullata_il IS NULL THEN
    BEGIN
      _da := OLD.contabilita_key;
      _a := public.gest_cont_key(NEW.data_scadenza);
      _id := OLD.contabilita_movimento_id::text;
      SELECT data INTO _v FROM public.contabilita_state WHERE key = _da FOR UPDATE;
      SELECT m INTO _voce FROM jsonb_array_elements(COALESCE(_v->'movements', '[]'::jsonb)) m WHERE m->>'id' = _id LIMIT 1;
      IF _voce IS NULL OR _voce->>'status' IS DISTINCT FROM 'previsto' THEN
        RETURN NULL;  -- la voce non c'è più o è già in cassa: non si tocca
      END IF;
      _voce := _voce || jsonb_build_object('date', NEW.data_scadenza::text, '_u', ceil(extract(epoch FROM clock_timestamp()) * 1000));

      IF _a = _da THEN
        _v := jsonb_set(_v, '{movements}', (
          SELECT jsonb_agg(CASE WHEN x.m->>'id' = _id THEN _voce ELSE x.m END ORDER BY x.n)
          FROM jsonb_array_elements(_v->'movements') WITH ORDINALITY AS x(m, n)));
        UPDATE public.contabilita_state SET data = _v, updated_by = auth.uid(), updated_at = clock_timestamp() WHERE key = _da;
      ELSE
        SELECT data INTO _w FROM public.contabilita_state WHERE key = _a FOR UPDATE;
        IF _w IS NULL OR jsonb_typeof(COALESCE(_w->'movements', '[]'::jsonb)) <> 'array' THEN
          RAISE WARNING 'Gestionale: la Contabilità % non esiste ancora, la voce della scadenza % resta nel suo anno', _a, NEW.id;
          RETURN NULL;
        END IF;
        -- entra nell'anno nuovo (e non deve risultare tra le voci cancellate di quell'anno)
        _w := jsonb_set(_w, '{movements}', COALESCE(_w->'movements', '[]'::jsonb) || jsonb_build_array(_voce));
        IF jsonb_typeof(_w->'deletedIds'->'movements') = 'array' THEN
          _w := jsonb_set(_w, '{deletedIds,movements}', COALESCE((
            SELECT jsonb_agg(e) FROM jsonb_array_elements(_w->'deletedIds'->'movements') e WHERE e #>> '{}' <> _id), '[]'::jsonb));
        END IF;
        UPDATE public.contabilita_state SET data = _w, updated_by = auth.uid(), updated_at = clock_timestamp() WHERE key = _a;
        -- esce dall'anno vecchio, segnata tra le tolte come fa gest_cont_rimuovi_voce
        _del := COALESCE(_v->'deletedIds', '{}'::jsonb);
        _v := jsonb_set(_v, '{movements}', COALESCE((
          SELECT jsonb_agg(x.m ORDER BY x.n) FROM jsonb_array_elements(_v->'movements') WITH ORDINALITY AS x(m, n) WHERE x.m->>'id' <> _id), '[]'::jsonb));
        _v := jsonb_set(_v, '{deletedIds}', _del || jsonb_build_object('movements', COALESCE(_del->'movements', '[]'::jsonb) || jsonb_build_array(_id)));
        UPDATE public.contabilita_state SET data = _v, updated_by = auth.uid(), updated_at = clock_timestamp() WHERE key = _da;

        _prima := COALESCE(current_setting('gest.sistema', true), '');
        PERFORM set_config('gest.sistema', '1', true);
        UPDATE public.gest_scadenze SET contabilita_key = _a WHERE id = NEW.id;
        PERFORM set_config('gest.sistema', _prima, true);
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Gestionale: voce in competenza non spostata per la scadenza %: %', NEW.id, SQLERRM;
    END;
  END IF;
  RETURN NULL;
END $function$;
