// Importazione nel Lab delle foto già presenti su tecnofra.it (vecchia galleria «In Scena»).
// Il browser del Lab non può leggere le immagini di tecnofra.it (manca CORS): questa funzione le scarica
// e le restituisce così come sono. Solo utenti con permesso di scrittura su Marketing, solo immagini
// della cartella uploads di tecnofra.it. Uso: POST { url: "https://tecnofra.it/wp-content/uploads/....webp" }
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CONSENTITO = /^https:\/\/tecnofra\.it\/wp-content\/uploads\/[\w\-./%]+\.(webp|png|jpe?g)$/i;
const MAX_BYTE = 15 * 1024 * 1024;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Metodo non consentito' }, 405);
  try {
    const authHeader = req.headers.get('Authorization') ?? '';
    if (!authHeader) return json({ error: 'Accesso mancante.' }, 401);
    const utente = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: chi, error: erroreChi } = await utente.auth.getUser();
    if (erroreChi || !chi?.user) return json({ error: 'Accesso non valido.' }, 401);
    const [{ data: admin }, { data: scrive }] = await Promise.all([
      utente.rpc('has_role', { _user_id: chi.user.id, _role: 'admin' }),
      utente.rpc('has_permission', { _user_id: chi.user.id, _page: 'marketing', _required: 'write' }),
    ]);
    if (!admin && !scrive) return json({ error: 'Permesso negato.' }, 403);

    const corpo = await req.json().catch(() => ({})) as { url?: unknown };
    const url = typeof corpo.url === 'string' ? corpo.url.trim() : '';
    if (url.includes('..') || !CONSENTITO.test(url)) return json({ error: 'Indirizzo non consentito.' }, 400);

    const r = await fetch(url, { headers: { Accept: 'image/webp,image/png,image/jpeg,image/*' }, redirect: 'error' });
    const tipo = r.headers.get('content-type') ?? '';
    if (!r.ok || !tipo.startsWith('image/')) {
      console.error('lavori-importa: download non riuscito', r.status, tipo.slice(0, 40));
      return json({ error: `Il sito ha risposto ${r.status}${tipo.startsWith('image/') ? '' : ' (non è un’immagine: forse una verifica di Cloudflare)'}.` }, 502);
    }
    const dati = await r.arrayBuffer();
    if (dati.byteLength > MAX_BYTE) return json({ error: 'Immagine troppo grande.' }, 413);
    return new Response(dati, {
      headers: { ...corsHeaders, 'Content-Type': 'application/octet-stream', 'X-Tipo-Immagine': tipo, 'Cache-Control': 'no-store' },
    });
  } catch (e) {
    console.error('lavori-importa', e instanceof Error ? e.message : 'errore');
    return json({ error: 'Errore importazione.' }, 500);
  }
});
