-- I collegamenti ai PDF mandati ai clienti (WhatsApp, email): nel messaggio va un indirizzo
-- del sito, non quello tecnico del magazzino. Il collegamento scade da solo.
CREATE TABLE IF NOT EXISTS public.gest_link_documenti (
  codice text PRIMARY KEY,
  percorso text NOT NULL,
  nome_file text NOT NULL,
  documento_id uuid REFERENCES public.gest_documenti(id),
  creato_il timestamptz NOT NULL DEFAULT now(),
  creato_da uuid NOT NULL DEFAULT auth.uid(),
  scade_il timestamptz NOT NULL
);

ALTER TABLE public.gest_link_documenti ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Gestionale legge i link" ON public.gest_link_documenti
  FOR SELECT TO authenticated USING (public.has_permission(auth.uid(), 'gestionale', 'read'));

CREATE POLICY "Gestionale crea i link" ON public.gest_link_documenti
  FOR INSERT TO authenticated WITH CHECK (public.has_permission(auth.uid(), 'gestionale', 'write'));

-- Come ogni cosa del Gestionale: non si modifica e non si cancella (niente policy di UPDATE/DELETE).
CREATE OR REPLACE FUNCTION public.gest_link_documenti_niente_cancellazioni()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RAISE EXCEPTION 'I collegamenti ai documenti non si cancellano: scadono da soli.';
END;
$$;

DROP TRIGGER IF EXISTS gest_link_documenti_no_delete ON public.gest_link_documenti;
CREATE TRIGGER gest_link_documenti_no_delete
  BEFORE DELETE ON public.gest_link_documenti
  FOR EACH ROW EXECUTE FUNCTION public.gest_link_documenti_niente_cancellazioni();

CREATE INDEX IF NOT EXISTS gest_link_documenti_documento ON public.gest_link_documenti(documento_id);
