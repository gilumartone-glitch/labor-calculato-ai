-- Marketing › Lavori svolti
-- Archivio dei lavori realizzati: si inseriscono da TecnofraLab (Marketing), si pubblicano
-- nella galleria del sito tecnofra.it e sui social.
-- Il sito legge SOLO tramite la funzione public.lavori_pubblici() (lavori pubblicati, committente
-- nascosto quando non va mostrato): la tabella non è leggibile dagli utenti anonimi.

CREATE TABLE IF NOT EXISTS public.marketing_lavori (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  spettacolo text NOT NULL,
  lavorazioni text NOT NULL DEFAULT '',
  descrizione text NOT NULL DEFAULT '',
  committente text NOT NULL DEFAULT '',
  mostra_committente boolean NOT NULL DEFAULT true,
  luogo text NOT NULL DEFAULT '',
  anno integer,
  categoria text NOT NULL DEFAULT '',
  -- [{ "path": "...", "thumb": "...", "w": 2000, "h": 1333, "alt": "" }] — la prima è la copertina
  foto jsonb NOT NULL DEFAULT '[]'::jsonb,
  pubblicato boolean NOT NULL DEFAULT false,
  in_evidenza boolean NOT NULL DEFAULT false,
  ordine integer NOT NULL DEFAULT 0,
  caption text NOT NULL DEFAULT '',
  hashtags text[] NOT NULL DEFAULT '{}',
  social_pubblicato_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT marketing_lavori_foto_array CHECK (jsonb_typeof(foto) = 'array')
);

CREATE INDEX IF NOT EXISTS marketing_lavori_pubblicati_idx
  ON public.marketing_lavori (pubblicato, in_evidenza DESC, ordine, anno DESC NULLS LAST, created_at DESC);

CREATE OR REPLACE FUNCTION public.marketing_lavori_touch()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS marketing_lavori_touch ON public.marketing_lavori;
CREATE TRIGGER marketing_lavori_touch BEFORE UPDATE ON public.marketing_lavori
  FOR EACH ROW EXECUTE FUNCTION public.marketing_lavori_touch();

ALTER TABLE public.marketing_lavori ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "marketing_lavori_select" ON public.marketing_lavori;
CREATE POLICY "marketing_lavori_select" ON public.marketing_lavori
  FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin')
    OR public.has_permission(auth.uid(), 'marketing', 'read')
    OR public.has_permission(auth.uid(), 'marketing', 'write')
  );

DROP POLICY IF EXISTS "marketing_lavori_insert" ON public.marketing_lavori;
CREATE POLICY "marketing_lavori_insert" ON public.marketing_lavori
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_role(auth.uid(), 'admin')
    OR public.has_permission(auth.uid(), 'marketing', 'write')
  );

DROP POLICY IF EXISTS "marketing_lavori_update" ON public.marketing_lavori;
CREATE POLICY "marketing_lavori_update" ON public.marketing_lavori
  FOR UPDATE TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin')
    OR public.has_permission(auth.uid(), 'marketing', 'write')
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'admin')
    OR public.has_permission(auth.uid(), 'marketing', 'write')
  );

DROP POLICY IF EXISTS "marketing_lavori_delete" ON public.marketing_lavori;
CREATE POLICY "marketing_lavori_delete" ON public.marketing_lavori
  FOR DELETE TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin')
    OR public.has_permission(auth.uid(), 'marketing', 'write')
  );

-- Lettura pubblica per il sito: solo lavori pubblicati, committente solo se va mostrato.
CREATE OR REPLACE FUNCTION public.lavori_pubblici()
RETURNS TABLE (
  slug text,
  spettacolo text,
  lavorazioni text,
  descrizione text,
  committente text,
  luogo text,
  anno integer,
  categoria text,
  foto jsonb,
  in_evidenza boolean,
  aggiornato timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT l.slug, l.spettacolo, l.lavorazioni, l.descrizione,
         CASE WHEN l.mostra_committente THEN l.committente ELSE '' END,
         l.luogo, l.anno, l.categoria, l.foto, l.in_evidenza, l.updated_at
  FROM public.marketing_lavori l
  WHERE l.pubblicato AND jsonb_array_length(l.foto) > 0
  ORDER BY l.in_evidenza DESC, l.ordine, l.anno DESC NULLS LAST, l.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.lavori_pubblici() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lavori_pubblici() TO anon, authenticated;

-- Foto: bucket pubblico (il sito e Meta devono poterle scaricare), scrittura solo da chi gestisce il marketing.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('lavori-svolti', 'lavori-svolti', true, 15728640, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "lavori-svolti read" ON storage.objects;
CREATE POLICY "lavori-svolti read" ON storage.objects
  FOR SELECT USING (bucket_id = 'lavori-svolti');

DROP POLICY IF EXISTS "lavori-svolti write" ON storage.objects;
CREATE POLICY "lavori-svolti write" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'lavori-svolti'
    AND (public.has_role(auth.uid(), 'admin') OR public.has_permission(auth.uid(), 'marketing', 'write'))
  );

DROP POLICY IF EXISTS "lavori-svolti update" ON storage.objects;
CREATE POLICY "lavori-svolti update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'lavori-svolti'
    AND (public.has_role(auth.uid(), 'admin') OR public.has_permission(auth.uid(), 'marketing', 'write'))
  );

DROP POLICY IF EXISTS "lavori-svolti delete" ON storage.objects;
CREATE POLICY "lavori-svolti delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'lavori-svolti'
    AND (public.has_role(auth.uid(), 'admin') OR public.has_permission(auth.uid(), 'marketing', 'write'))
  );
