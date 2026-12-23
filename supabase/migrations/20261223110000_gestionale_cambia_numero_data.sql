-- =====================================================================
-- Preventivi e conferme d'ordine: correggere numero e data dopo che hanno preso il numero
-- UNA FUNZIONE NUOVA, gest_cambia_numero_documento. Nessuna tabella, colonna, policy o trigger
-- viene creato o modificato; nessun dato esistente viene toccato applicando la migrazione.
-- La funzione, quando la si usa, cambia numero, anno e data di UN preventivo o di UNA conferma
-- d'ordine già confermati (mai fatture, note di credito, DDT, documenti dei fornitori: lì la
-- numerazione è fiscale e non si corregge). Il numero non può essere quello di un altro
-- documento dello stesso tipo e anno. Il numeratore sale, se serve, così il prossimo numero
-- automatico viene dopo quello scritto a mano (mai indietro). La modifica resta nello storico
-- come ogni altra (trigger gest_documenti_storico già esistente).
-- =====================================================================
CREATE FUNCTION public.gest_cambia_numero_documento(_documento_id UUID, _numero INTEGER, _data DATE)
RETURNS public.gest_documenti
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _d public.gest_documenti;
  _anno INTEGER;
BEGIN
  IF NOT public.has_permission(auth.uid(), 'gestionale', 'write') THEN
    RAISE EXCEPTION 'Permesso negato.';
  END IF;
  SELECT * INTO _d FROM public.gest_documenti WHERE id = _documento_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Documento non trovato.';
  END IF;
  IF _d.tipo NOT IN ('preventivo', 'ordine') THEN
    RAISE EXCEPTION 'Numero e data si correggono solo su preventivi e conferme d''ordine.';
  END IF;
  IF _d.stato <> 'confermato' THEN
    RAISE EXCEPTION 'Il documento è %: numero e data si correggono solo sui documenti confermati.', _d.stato;
  END IF;
  IF _numero IS NULL OR _numero < 1 THEN
    RAISE EXCEPTION 'Il numero deve essere almeno 1.';
  END IF;
  IF _data IS NULL THEN
    RAISE EXCEPTION 'Manca la data.';
  END IF;
  _anno := EXTRACT(YEAR FROM _data)::INTEGER;
  IF EXISTS (SELECT 1 FROM public.gest_documenti
             WHERE tipo = _d.tipo AND anno = _anno AND serie = _d.serie AND numero = _numero AND id <> _d.id) THEN
    RAISE EXCEPTION 'Il numero %/% è già di un altro documento.', _numero, _anno;
  END IF;

  INSERT INTO public.gest_numeratori (tipo, anno, serie, ultimo)
  VALUES (_d.tipo, _anno, _d.serie, _numero)
  ON CONFLICT (tipo, anno, serie) DO UPDATE SET ultimo = GREATEST(public.gest_numeratori.ultimo, EXCLUDED.ultimo);

  PERFORM set_config('gest.sistema', '1', true);
  UPDATE public.gest_documenti SET numero = _numero, anno = _anno, data = _data WHERE id = _documento_id RETURNING * INTO _d;
  PERFORM set_config('gest.sistema', '', true);
  RETURN _d;
END $$;

REVOKE ALL ON FUNCTION public.gest_cambia_numero_documento(UUID, INTEGER, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gest_cambia_numero_documento(UUID, INTEGER, DATE) TO authenticated;
