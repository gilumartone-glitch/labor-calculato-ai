-- =====================================================================
-- GESTIONALE — Autofatture per gli acquisti dall'estero (TD17, TD18, TD19)
-- Sola struttura: una tabella nuova gest_ e la funzione che assegna il numero.
-- Nessuna modifica a tabelle esistenti.
-- =====================================================================
CREATE TABLE public.gest_autofatture (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  anno           INTEGER NOT NULL,
  numero         INTEGER NOT NULL,               -- progressivo nell'anno, dato dalla funzione
  tipo           TEXT NOT NULL CHECK (tipo IN ('TD17','TD18','TD19')),
  data           DATE NOT NULL,
  documento_id   UUID REFERENCES public.gest_documenti(id),   -- la fattura del fornitore
  fornitore      JSONB NOT NULL,                 -- com'era quel giorno: nome, nazione, identificativo, indirizzo
  riferimento    JSONB NOT NULL,                 -- numero e data della fattura del fornitore
  righe          JSONB NOT NULL,                 -- [{descrizione, imponibile, aliquota, natura}]
  imponibile     NUMERIC(14,2) NOT NULL,
  imposta        NUMERIC(14,2) NOT NULL,
  totale         NUMERIC(14,2) NOT NULL,
  creata_il      TIMESTAMPTZ NOT NULL DEFAULT now(),
  creata_da      UUID DEFAULT auth.uid(),
  UNIQUE (anno, numero)
);
CREATE INDEX gest_autofatture_documento_idx ON public.gest_autofatture (documento_id);

CREATE TRIGGER gest_autofatture_immutabile BEFORE UPDATE OR DELETE ON public.gest_autofatture
  FOR EACH ROW EXECUTE FUNCTION public.gest_fn_solo_inserimento();

REVOKE ALL ON public.gest_autofatture FROM anon, authenticated;
GRANT SELECT ON public.gest_autofatture TO authenticated;
GRANT ALL ON public.gest_autofatture TO service_role;
ALTER TABLE public.gest_autofatture ENABLE ROW LEVEL SECURITY;
CREATE POLICY gest_autofatture_select ON public.gest_autofatture FOR SELECT TO authenticated
  USING (public.has_permission(auth.uid(), 'gestionale', 'read'));

-- Crea l'autofattura dandole il numero successivo dell'anno. Una per fattura del fornitore e tipo.
CREATE FUNCTION public.gest_crea_autofattura(
  _documento_id UUID, _tipo TEXT, _data DATE, _fornitore JSONB, _riferimento JSONB, _righe JSONB,
  _imponibile NUMERIC, _imposta NUMERIC, _totale NUMERIC
) RETURNS public.gest_autofatture
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _anno INTEGER := EXTRACT(YEAR FROM _data)::INTEGER;
  _nuova public.gest_autofatture;
BEGIN
  IF NOT public.has_permission(auth.uid(), 'gestionale', 'write') THEN
    RAISE EXCEPTION 'Non hai il permesso di scrivere nel Gestionale.';
  END IF;
  IF _tipo NOT IN ('TD17','TD18','TD19') OR _data IS NULL OR jsonb_typeof(_righe) <> 'array' OR jsonb_array_length(_righe) = 0 THEN
    RAISE EXCEPTION 'Dati dell''autofattura non validi.';
  END IF;
  IF _documento_id IS NOT NULL THEN
    PERFORM 1 FROM public.gest_documenti WHERE id = _documento_id AND tipo = 'fattura_fornitore' AND stato = 'confermato';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'L''autofattura si crea da una fattura fornitore confermata.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.gest_autofatture WHERE documento_id = _documento_id) THEN
      RAISE EXCEPTION 'Per questa fattura del fornitore l''autofattura esiste già.';
    END IF;
  END IF;
  -- un'autofattura alla volta per anno: il numero non si ripete e non salta
  PERFORM pg_advisory_xact_lock(hashtext('gest_autofatture'), _anno);
  INSERT INTO public.gest_autofatture (anno, numero, tipo, data, documento_id, fornitore, riferimento, righe, imponibile, imposta, totale)
  VALUES (_anno, COALESCE((SELECT max(numero) FROM public.gest_autofatture WHERE anno = _anno), 0) + 1,
          _tipo, _data, _documento_id, _fornitore, _riferimento, _righe, _imponibile, _imposta, _totale)
  RETURNING * INTO _nuova;
  RETURN _nuova;
END $$;
REVOKE ALL ON FUNCTION public.gest_crea_autofattura(UUID, TEXT, DATE, JSONB, JSONB, JSONB, NUMERIC, NUMERIC, NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gest_crea_autofattura(UUID, TEXT, DATE, JSONB, JSONB, JSONB, NUMERIC, NUMERIC, NUMERIC) TO authenticated, service_role;
