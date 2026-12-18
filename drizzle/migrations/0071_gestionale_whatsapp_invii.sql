-- Registro degli invii su WhatsApp: una riga ogni volta che da un documento si apre WhatsApp
-- con il messaggio pronto. L'app non spedisce: registra a chi e quando è stata aperta la chat.
CREATE TABLE IF NOT EXISTS public.gest_whatsapp_invii (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  documento_id uuid NOT NULL REFERENCES public.gest_documenti(id),
  numero text NOT NULL CHECK (numero ~ '^[0-9]{6,15}$'),
  canale text NOT NULL CHECK (canale IN ('app', 'web')),
  link_codice text REFERENCES public.gest_link_documenti(codice),
  creato_il timestamptz NOT NULL DEFAULT now(),
  creato_da uuid NOT NULL DEFAULT auth.uid()
);

CREATE INDEX IF NOT EXISTS gest_whatsapp_invii_documento ON public.gest_whatsapp_invii(documento_id, creato_il DESC);
CREATE INDEX IF NOT EXISTS gest_whatsapp_invii_link ON public.gest_whatsapp_invii(link_codice);

GRANT SELECT, INSERT ON public.gest_whatsapp_invii TO authenticated;
GRANT ALL ON public.gest_whatsapp_invii TO service_role;

ALTER TABLE public.gest_whatsapp_invii ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Gestionale legge gli invii WhatsApp" ON public.gest_whatsapp_invii
  FOR SELECT TO authenticated USING (public.has_permission(auth.uid(), 'gestionale', 'read'));

CREATE POLICY "Gestionale registra gli invii WhatsApp" ON public.gest_whatsapp_invii
  FOR INSERT TO authenticated
  WITH CHECK (public.has_permission(auth.uid(), 'gestionale', 'write') AND creato_da = auth.uid());

-- Registro di sola aggiunta: niente policy di UPDATE o DELETE, e la cancellazione è fermata anche per il servizio.
CREATE OR REPLACE FUNCTION public.gest_whatsapp_invii_niente_modifiche()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  RAISE EXCEPTION 'Il registro degli invii su WhatsApp non si modifica e non si cancella.';
END;
$$;

DROP TRIGGER IF EXISTS gest_whatsapp_invii_sola_aggiunta ON public.gest_whatsapp_invii;
CREATE TRIGGER gest_whatsapp_invii_sola_aggiunta
  BEFORE UPDATE OR DELETE ON public.gest_whatsapp_invii
  FOR EACH ROW EXECUTE FUNCTION public.gest_whatsapp_invii_niente_modifiche();