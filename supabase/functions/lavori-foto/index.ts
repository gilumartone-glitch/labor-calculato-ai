// Foto dei "Lavori svolti" per il sito tecnofra.it.
// Il bucket `lavori-svolti` è privato: questa funzione pubblica (senza login) restituisce SOLO le foto
// dei lavori pubblicati, con cache lunga. Uso: GET /functions/v1/lavori-foto?p=<cartella>/<file>.jpg
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const BUCKET = 'lavori-svolti';
// <uuid>/<uuid>.jpg oppure <uuid>/<uuid>-mini.jpg
const PERCORSO = /^[0-9a-f-]{36}\/[0-9a-f-]{36}(-mini)?\.jpg$/;

const headersBase = {
  'Access-Control-Allow-Origin': '*',
  'X-Content-Type-Options': 'nosniff',
};

const errore = (status: number, msg: string) =>
  new Response(msg, { status, headers: { ...headersBase, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: { ...headersBase, 'Access-Control-Allow-Methods': 'GET' } });
  if (req.method !== 'GET' && req.method !== 'HEAD') return errore(405, 'Metodo non consentito');

  const p = new URL(req.url).searchParams.get('p') ?? '';
  if (!PERCORSO.test(p)) return errore(400, 'Percorso non valido');

  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) return errore(500, 'Errore lettura');
  const supabase = createClient(url, serviceKey, {
    auth: { persistSession: false },
  });

  // La foto deve appartenere a un lavoro pubblicato (come originale o come miniatura).
  const { data: lavori, error: errLavoro } = await supabase
    .from('marketing_lavori')
    .select('id, slug, spettacolo, foto')
    .eq('pubblicato', true)
    .or(`foto.cs.${JSON.stringify([{ path: p }])},foto.cs.${JSON.stringify([{ thumb: p }])}`)
    .limit(1);
  if (errLavoro) {
    const codice = /^[A-Z0-9_]{1,32}$/.test(errLavoro.code ?? '') ? errLavoro.code : 'non_specificato';
    console.error('lavori-foto: lettura fallita', codice);
    return errore(500, 'Errore lettura');
  }
  if (!lavori?.length) return errore(404, 'Foto non trovata');

  const { data: file, error } = await supabase.storage.from(BUCKET).download(p);
  if (error || !file) return errore(404, 'Foto non trovata');

  // Nome leggibile per chi scarica la foto: «<titolo-del-lavoro>-<numero>.jpg».
  const lavoro = lavori[0] as { slug?: string; spettacolo?: string; foto?: { path?: string; thumb?: string }[] };
  const indice = (lavoro.foto ?? []).findIndex((f) => f.path === p || f.thumb === p);
  const base = (lavoro.spettacolo || lavoro.slug || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'tecnofra';
  const nome = `${base}-${String(indice + 1).padStart(2, '0')}${p.endsWith('-mini.jpg') ? '-anteprima' : ''}.jpg`;

  return new Response(req.method === 'HEAD' ? null : file, {
    headers: {
      ...headersBase,
      'Content-Type': 'image/jpeg',
      'Content-Disposition': `inline; filename="${nome}"`,
      // Il nome del file è univoco e non cambia mai: la foto si può tenere in cache a lungo.
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
});
