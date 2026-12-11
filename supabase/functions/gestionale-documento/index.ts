/**
 * Dà il PDF di un documento a chi ha il collegamento, senza login.
 * Il cliente riceve un indirizzo del sito (flow.tecnofra.it/d/<codice>): quella pagina chiama
 * questa funzione, che cerca il codice in gest_link_documenti e, se non è scaduto, restituisce
 * un indirizzo firmato valido pochi minuti. Il magazzino resta privato e il codice non si indovina.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (corpo: unknown, stato = 200) =>
  new Response(JSON.stringify(corpo), { status: stato, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const codice = new URL(req.url).searchParams.get("c")
      ?? (req.method === "POST" ? (await req.json().catch(() => ({})))?.codice : null);
    // il codice è quello che generiamo noi: lettere, cifre, trattini
    if (!codice || typeof codice !== "string" || !/^[A-Za-z0-9_-]{10,64}$/.test(codice)) {
      return json({ error: "Collegamento non valido." }, 400);
    }

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data, error } = await admin
      .from("gest_link_documenti")
      .select("percorso, nome_file, scade_il")
      .eq("codice", codice)
      .maybeSingle();
    if (error) return json({ error: "Non riesco a leggere il collegamento." }, 500);
    if (!data) return json({ error: "Collegamento non trovato." }, 404);
    if (new Date(data.scade_il).getTime() < Date.now()) {
      return json({ error: "Il collegamento è scaduto: chiedi il documento a chi te l'ha mandato." }, 410);
    }

    // breve: serve solo ad arrivare al file, il collegamento del cliente resta quello del sito
    const firma = await admin.storage.from("gest-documenti").createSignedUrl(data.percorso, 300, {
      download: data.nome_file,
    });
    if (firma.error || !firma.data?.signedUrl) return json({ error: "Non riesco a preparare il file." }, 500);

    return json({ url: firma.data.signedUrl, nome_file: data.nome_file });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Errore" }, 500);
  }
});
