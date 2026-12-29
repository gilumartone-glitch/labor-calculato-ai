// Controllo di accesso per le funzioni chiamate dal sito: la chiave pubblica del sito non basta,
// serve una persona entrata nell'app con il permesso sulla pagina indicata (o amministratore).
// Restituisce la risposta di rifiuto, oppure null se si può proseguire.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const rifiuto = (messaggio: string, status: number) =>
  new Response(JSON.stringify({ error: messaggio }), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

export async function soloConPermesso(req: Request, pagina: string, livello: 'read' | 'write'): Promise<Response | null> {
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader) return rifiuto('Accesso mancante.', 401);
  const url = Deno.env.get('SUPABASE_URL')!;
  const utente = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authHeader } } });
  const { data: chi, error } = await utente.auth.getUser();
  if (error || !chi?.user) return rifiuto('Devi entrare nell\'app per usare questa funzione.', 401);
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const [{ data: ruoli }, { data: puo }] = await Promise.all([
    admin.from('user_roles').select('role').eq('user_id', chi.user.id).eq('role', 'admin').limit(1),
    utente.rpc('has_permission', { _user_id: chi.user.id, _page: pagina, _required: livello }),
  ]);
  if (!(ruoli && ruoli.length > 0) && puo !== true) return rifiuto('Non hai il permesso per questa funzione.', 403);
  return null;
}
