-- =====================================================================
-- GESTIONALE — Invii allo SDI tramite l'intermediario
-- Sola struttura: una tabella nuova gest_. Nessuna modifica a tabelle esistenti.
-- La scrive solo la funzione gestionale-sdi; gli utenti la leggono.
-- =====================================================================
CREATE TABLE public.gest_sdi_invii (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ambiente        TEXT NOT NULL CHECK (ambiente IN ('prova','produzione')),
  documento_id    UUID REFERENCES public.gest_documenti(id),
  autofattura_id  UUID REFERENCES public.gest_autofatture(id),
  nome_file       TEXT NOT NULL,
  uuid_esterno    TEXT,                    -- identificativo dato dall'intermediario
  stato           TEXT NOT NULL CHECK (stato IN ('inviata','consegnata','mancata_consegna','scartata','errore')),
  messaggio       TEXT,
  notifiche       JSONB NOT NULL DEFAULT '[]'::jsonb,
  inviata_il      TIMESTAMPTZ NOT NULL DEFAULT now(),
  inviata_da      UUID,
  aggiornata_il   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((documento_id IS NOT NULL) <> (autofattura_id IS NOT NULL))
);
CREATE INDEX gest_sdi_invii_documento_idx ON public.gest_sdi_invii (documento_id);
CREATE INDEX gest_sdi_invii_autofattura_idx ON public.gest_sdi_invii (autofattura_id);

-- Un invio non si cancella mai: resta la traccia anche di quelli scartati.
CREATE FUNCTION public.gest_fn_sdi_niente_cancellazioni() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Gli invii allo SDI non si cancellano.';
END $$;
CREATE TRIGGER gest_sdi_invii_niente_cancellazioni BEFORE DELETE ON public.gest_sdi_invii
  FOR EACH ROW EXECUTE FUNCTION public.gest_fn_sdi_niente_cancellazioni();

REVOKE ALL ON public.gest_sdi_invii FROM anon, authenticated;
GRANT SELECT ON public.gest_sdi_invii TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.gest_sdi_invii TO service_role;
ALTER TABLE public.gest_sdi_invii ENABLE ROW LEVEL SECURITY;
CREATE POLICY gest_sdi_invii_select ON public.gest_sdi_invii FOR SELECT TO authenticated
  USING (public.has_permission(auth.uid(), 'gestionale', 'read'));
