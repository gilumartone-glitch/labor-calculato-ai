// Progettazione › Stampa 3D: confronto del prezzo calcolato con la concorrenza.
//
// Il browser manda i dati del pezzo e il prezzo calcolato. La funzione legge i prezzi
// della concorrenza registrati in Parametri (catalogs, chiave stampa3d:parametri:v1),
// chiede all'AI (gateway Lovable) una fascia di prezzo di mercato per un pezzo così
// e decide da sola se il nostro prezzo è sotto, in linea o sopra quella fascia.
// Più prezzi reali sono registrati, più la stima è affidabile: senza, l'AI lo dichiara.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const AI_URL = "https://ai.gateway.lovable.dev/v1/chat/completions";
const CHIAVE_PARAMETRI = "stampa3d:parametri:v1";

const testo = (v: unknown, max = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const numero = (v: unknown) => {
  const x = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(x) ? x : 0;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) return json({ error: "Servizio AI non configurato (LOVABLE_API_KEY)." }, 500);

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader) return json({ error: "Accesso mancante." }, 401);
    const utente = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authHeader } } });
    const { data: chi, error: erroreChi } = await utente.auth.getUser();
    if (erroreChi || !chi?.user) return json({ error: "Accesso non valido." }, 401);

    const corpo = await req.json().catch(() => ({})) as Record<string, unknown>;
    const pezzo = {
      descrizione: testo(corpo.descrizione),
      stampante: testo(corpo.stampante, 80),
      materiale: testo(corpo.materiale, 60),
      dimensioni: testo(corpo.dimensioni, 60),
      pesoGrammi: numero(corpo.pesoGrammi),
      oreStampa: numero(corpo.oreStampa),
      quantita: Math.max(1, Math.floor(numero(corpo.quantita) || 1)),
      finitura: corpo.finitura === true,
      prezzoPezzo: numero(corpo.prezzoPezzo),
    };
    if (pezzo.prezzoPezzo <= 0) return json({ error: "Manca il prezzo calcolato." }, 400);
    if (!pezzo.descrizione && !pezzo.dimensioni && pezzo.pesoGrammi <= 0) {
      return json({ error: "Per il confronto servono almeno descrizione, dimensioni o peso del pezzo." }, 400);
    }

    // Prezzi della concorrenza registrati a mano in Parametri.
    const { data: riga } = await utente.from("catalogs").select("data").eq("dept", CHIAVE_PARAMETRI).maybeSingle();
    const rilevati = Array.isArray((riga?.data as any)?.rilevati) ? (riga!.data as any).rilevati : [];
    const elenco = rilevati.slice(0, 60).map((r: any, i: number) =>
      `${i + 1}. ${testo(r.fonte, 60) || "fonte non indicata"} (${testo(r.data, 20) || "data non indicata"}): ${testo(r.descrizione, 120)}` +
      ` · ${testo(r.dimensioni, 40) || "dimensioni ?"} · ${numero(r.pesoGrammi) || "?"} g · ${testo(r.materiale, 40) || "materiale ?"}` +
      ` · ${Math.max(1, numero(r.quantita) || 1)} pz · ${numero(r.prezzoPezzo).toFixed(2)} € a pezzo IVA esclusa`,
    ).join("\n");

    const sistema = `Sei un analista prezzi per un laboratorio italiano di scenografia (Tecnofra) che vende stampa 3D FDM/FGF: una Bambu Lab 30x30x30 cm e una stampante grande formato 100x100x100 cm.
Stima la fascia di prezzo di mercato in Italia, IVA esclusa, per UN pezzo come quello descritto, venduto da servizi di stampa 3D FDM professionali (non hobbisti a 1 €, non servizi industriali SLS/MJF/resina).
Basati prima di tutto sui prezzi reali della concorrenza forniti dall'utente, confrontando pezzi simili per dimensioni, peso, materiale e ore; poi sulla tua conoscenza generale del mercato. Non inventare fonti, nomi di concorrenti o prezzi specifici che non ti sono stati dati.
Affidabilità: "alta" solo se ci sono almeno 3 prezzi registrati di pezzi davvero simili; "media" se ce n'è qualcuno confrontabile; "bassa" se ti basi solo sulla conoscenza generale.
Rispondi SOLO con JSON: {"fascia_min": numero, "fascia_max": numero, "prezzo_tipico": numero, "affidabilita": "bassa"|"media"|"alta", "confrontati": [numeri dei prezzi registrati usati], "motivazione": "massimo 3 frasi in italiano", "consiglio": "una frase in italiano su come muovere il prezzo"}.`;

    const utenteMsg = `PEZZO DA VALUTARE
Descrizione: ${pezzo.descrizione || "non indicata"}
Stampante: ${pezzo.stampante || "non indicata"}
Materiale: ${pezzo.materiale || "non indicato"}
Dimensioni: ${pezzo.dimensioni || "non indicate"}
Peso: ${pezzo.pesoGrammi > 0 ? `${pezzo.pesoGrammi} g` : "non indicato"}
Ore di stampa a pezzo: ${pezzo.oreStampa || "non indicate"}
Quantità: ${pezzo.quantita}
Finitura (carteggiatura/verniciatura): ${pezzo.finitura ? "sì" : "no, grezzo di stampa"}
Nostro prezzo calcolato: ${pezzo.prezzoPezzo.toFixed(2)} € a pezzo IVA esclusa

PREZZI DELLA CONCORRENZA REGISTRATI (${rilevati.length})
${elenco || "Nessuno registrato."}`;

    const r = await fetch(AI_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [{ role: "system", content: sistema }, { role: "user", content: utenteMsg }],
        response_format: { type: "json_object" },
      }),
    });
    if (r.status === 429) return json({ error: "Troppe richieste all'AI: riprova tra un minuto." }, 429);
    if (r.status === 402) return json({ error: "Crediti AI di Lovable esauriti." }, 402);
    if (!r.ok) return json({ error: `L'AI non ha risposto (${r.status}).` }, 502);
    const risposta = await r.json();
    let dati: Record<string, unknown> = {};
    try { dati = JSON.parse(risposta.choices?.[0]?.message?.content ?? "{}"); } catch { /* sotto */ }

    let min = numero(dati.fascia_min);
    let max = numero(dati.fascia_max);
    if (min > max) [min, max] = [max, min];
    if (!(max > 0)) return json({ error: "L'AI non ha dato una fascia di prezzo utilizzabile." }, 502);

    // Il giudizio lo decide il codice, non l'AI: confronto netto con la fascia.
    const p = pezzo.prezzoPezzo;
    const giudizio = p < min ? "sotto" : p > max ? "sopra" : "in_linea";
    const affidabilita = ["bassa", "media", "alta"].includes(String(dati.affidabilita)) ? String(dati.affidabilita) : "bassa";

    return json({
      fasciaMin: Math.round(min * 100) / 100,
      fasciaMax: Math.round(max * 100) / 100,
      prezzoTipico: Math.round(numero(dati.prezzo_tipico) * 100) / 100 || null,
      giudizio,
      affidabilita: rilevati.length === 0 ? "bassa" : affidabilita,
      prezziRegistrati: rilevati.length,
      motivazione: testo(dati.motivazione, 600),
      consiglio: testo(dati.consiglio, 300),
      quando: new Date().toISOString(),
    });
  } catch (e) {
    console.error("stampa3d-concorrenza", e instanceof Error ? e.message : "errore");
    return json({ error: "Errore nel confronto con la concorrenza." }, 500);
  }
});
