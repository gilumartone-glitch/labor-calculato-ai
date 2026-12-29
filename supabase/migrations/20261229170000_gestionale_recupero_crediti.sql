-- Recupero crediti (29/12/2026): la spunta che esonera un cliente dai solleciti e il registro degli avvisi inviati.
-- Nessun dato esistente viene toccato: una colonna nuova (parte da «no») e una tabella nuova.

ALTER TABLE public.gest_anagrafiche ADD COLUMN IF NOT EXISTS esonera_recupero_crediti BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE public.gest_solleciti (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  anagrafica_id UUID NOT NULL REFERENCES public.gest_anagrafiche(id),
  numero_avviso INTEGER NOT NULL CHECK (numero_avviso >= 1),
  al_giorno     DATE NOT NULL,
  scadenze      UUID[] NOT NULL,
  totale        NUMERIC(14,2) NOT NULL,
  destinatari   TEXT[] NOT NULL,
  mittente      TEXT,
  creato_il     TIMESTAMPTZ NOT NULL DEFAULT now(),
  creato_da     UUID
);
CREATE INDEX gest_solleciti_anagrafica_idx ON public.gest_solleciti (anagrafica_id, creato_il DESC);
REVOKE ALL ON public.gest_solleciti FROM anon, authenticated;
GRANT SELECT ON public.gest_solleciti TO authenticated;
GRANT ALL ON public.gest_solleciti TO service_role;
ALTER TABLE public.gest_solleciti ENABLE ROW LEVEL SECURITY;
CREATE POLICY gest_solleciti_select ON public.gest_solleciti FOR SELECT TO authenticated
  USING (public.has_permission((select auth.uid()), 'gestionale', 'read'));
CREATE TRIGGER gest_solleciti_no_delete BEFORE DELETE ON public.gest_solleciti
  FOR EACH ROW EXECUTE FUNCTION public.gest_fn_blocca_delete();

-- Registra un avviso appena spedito e ne restituisce il numero. Il numero lo decide il database:
-- uno in più degli avvisi già mandati a quel cliente per almeno una delle stesse rate (saldate tutte, si riparte da I).
CREATE FUNCTION public.gest_registra_sollecito(
  _anagrafica_id UUID, _scadenze UUID[], _totale NUMERIC, _al_giorno DATE, _destinatari TEXT[], _mittente TEXT DEFAULT NULL
) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _n INTEGER;
BEGIN
  IF NOT public.has_permission(auth.uid(), 'gestionale', 'write') THEN RAISE EXCEPTION 'Non autorizzato'; END IF;
  IF _scadenze IS NULL OR cardinality(_scadenze) = 0 THEN RAISE EXCEPTION 'Nessuna rata nel sollecito'; END IF;
  IF EXISTS (SELECT 1 FROM public.gest_anagrafiche a WHERE a.id = _anagrafica_id AND a.esonera_recupero_crediti) THEN
    RAISE EXCEPTION 'Il cliente è esonerato dal recupero crediti';
  END IF;
  SELECT 1 + count(*) INTO _n FROM public.gest_solleciti s WHERE s.anagrafica_id = _anagrafica_id AND s.scadenze && _scadenze;
  INSERT INTO public.gest_solleciti (anagrafica_id, numero_avviso, al_giorno, scadenze, totale, destinatari, mittente, creato_da)
  VALUES (_anagrafica_id, _n, _al_giorno, _scadenze, _totale, _destinatari, _mittente, auth.uid());
  RETURN _n;
END $$;
REVOKE ALL ON FUNCTION public.gest_registra_sollecito(UUID, UUID[], NUMERIC, DATE, TEXT[], TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gest_registra_sollecito(UUID, UUID[], NUMERIC, DATE, TEXT[], TEXT) TO authenticated;
