// Banche — movimenti e saldo di Stripe, come per PayPal: ogni movimento del saldo Stripe (incassi al netto della
// commissione, rimborsi, accrediti sul conto) entra in bank_transactions sotto la banca «Stripe».
// La chiave è quella già inserita in Impostazioni › Servizi per il pagamento online (gest_segreti «stripe_chiave», cifrata):
// qui si legge soltanto, non si incassa e non si sposta denaro.
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { authorizeBankSync } from "../_shared/bank-schedule.ts";
import { registerAutomaticBankCash } from "../_shared/bank-auto-cash.ts";
import { movimentoStripe, saldoStripe, type MovimentoSaldoStripe } from "./regole.ts";

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const API = "https://api.stripe.com/v1";
const BANCA = "Stripe", CONTO = "STRIPE AZIENDALE";
/** Come per gli altri conti: niente prima dell'avvio delle banche. */
const DATA_INIZIO = "2026-10-24";

/* ---- la chiave cifrata, come nelle altre funzioni del Gestionale ---- */
const daB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function decifra(cifrato: string): Promise<string | null> {
  try {
    const [v, iv, ct] = cifrato.split(":");
    if (v !== "v1") return null;
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`gestionale-segreti:${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!}`));
    const chiave = await crypto.subtle.importKey("raw", hash, "AES-GCM", false, ["decrypt"]);
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: daB64(iv) }, chiave, daB64(ct)));
  } catch { return null; }
}

class Errore extends Error { constructor(msg: string, public status = 502) { super(msg); } }
const SENZA_PERMESSO = "La chiave di Stripe non può leggere saldo e movimenti. In Stripe › Sviluppatori › Chiavi API apri la chiave usata dal Gestionale e dai «Lettura» a: Saldo, Origini dei movimenti del saldo, Addebiti, Bonifici (payout). Poi riprova.";

async function leggi(chiave: string, percorso: string): Promise<{ ok: true; dati: Record<string, unknown> } | { ok: false; status: number }> {
  let r: Response;
  try { r = await fetch(`${API}${percorso}`, { headers: { Authorization: `Bearer ${chiave}` }, signal: AbortSignal.timeout(25000) }); }
  catch { throw new Errore("Stripe non risponde: riprova fra poco."); }
  const dati = await r.json().catch(() => ({}));
  if (r.ok) return { ok: true, dati };
  if (r.status === 401) throw new Errore("Stripe ha rifiutato la chiave: controllala in Impostazioni › Servizi.", 401);
  return { ok: false, status: r.status };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Metodo non consentito" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL") ?? "";
    const client = createClient(url, Deno.env.get("SUPABASE_ANON_KEY") ?? "", { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");
    const authorization = await authorizeBankSync(req, client, admin, Deno.env.get("BANK_SCHEDULE_TOKEN"));
    if (authorization.error) return json({ error: authorization.error }, authorization.status);

    const { data: riga } = await admin.from("gest_segreti").select("valore_cifrato").eq("chiave", "stripe_chiave").maybeSingle();
    const chiave = riga?.valore_cifrato ? await decifra(riga.valore_cifrato) : null;
    if (!chiave) return json({ error: "Stripe non è collegato: la chiave si inserisce in Impostazioni › Servizi › Pagamento online." }, 400);

    // ultimi 90 giorni, mai prima dell'avvio delle banche
    const da = Math.max(Math.floor((Date.now() - 90 * 86400000) / 1000), Math.floor(Date.parse(`${DATA_INIZIO}T00:00:00Z`) / 1000));
    const rows: Record<string, unknown>[] = [];
    let skipped = 0, conDettaglio = true, dopo = "";
    for (let pagina = 0; pagina < 60; pagina++) {
      const q = new URLSearchParams({ limit: "100", "created[gte]": String(da) });
      if (dopo) q.set("starting_after", dopo);
      if (conDettaglio) q.append("expand[]", "data.source");
      let risposta = await leggi(chiave, `/balance_transactions?${q}`);
      // la chiave può non avere il permesso di leggere chi ha pagato: si importa lo stesso, con la descrizione di Stripe
      if (!risposta.ok && conDettaglio && (risposta.status === 403 || risposta.status === 400)) {
        conDettaglio = false; q.delete("expand[]");
        risposta = await leggi(chiave, `/balance_transactions?${q}`);
      }
      if (!risposta.ok) return json({ error: risposta.status === 403 ? SENZA_PERMESSO : `Lettura dei movimenti di Stripe non riuscita (${risposta.status}).` }, risposta.status === 403 ? 403 : 502);
      const elenco = (risposta.dati.data ?? []) as MovimentoSaldoStripe[];
      for (const t of elenco) {
        const m = movimentoStripe(t, DATA_INIZIO);
        if (!m) { skipped++; continue; }
        rows.push({ bank: BANCA, account_ref: CONTO, external_id: `st-${t.id}`, booking_date: m.data, description: m.descrizione, amount: m.importo, currency: "EUR", source: "stripe", created_by: authorization.actor });
      }
      if (!risposta.dati.has_more || elenco.length === 0) break;
      dopo = elenco[elenco.length - 1].id;
    }

    let imported = 0;
    for (let i = 0; i < rows.length; i += 500) {
      const { data, error } = await admin.from("bank_transactions").upsert(rows.slice(i, i + 500), { onConflict: "bank,account_ref,external_id", ignoreDuplicates: true }).select("id");
      if (error) throw new Errore("Salvataggio dei movimenti di Stripe non riuscito.", 500);
      imported += data?.length ?? 0;
    }

    // il saldo si legge da Stripe: non è la somma dei movimenti importati
    let balanceWarning: string | null = null;
    const now = new Date().toISOString();
    const saldo = await leggi(chiave, "/balance");
    const valore = saldo.ok ? saldoStripe(saldo.dati) : null;
    if (valore !== null) {
      const { error } = await admin.from("bank_accounts").upsert({ bank: BANCA, account_ref: CONTO, display_name: "Stripe", currency: "EUR", is_active: true, balance: valore, balance_date: now, last_sync_at: now }, { onConflict: "bank,account_ref" });
      if (error) throw new Errore("Salvataggio del saldo di Stripe non riuscito.", 500);
    } else {
      balanceWarning = !saldo.ok && saldo.status === 403 ? "La chiave di Stripe non può leggere il saldo: dai «Lettura» al permesso Saldo." : "Stripe non ha fornito il saldo in euro; resta l'ultimo letto.";
      await admin.from("bank_accounts").update({ last_sync_at: now }).eq("bank", BANCA).eq("account_ref", CONTO);
      await admin.from("bank_sync_log").insert({ bank: BANCA, outcome: "blocked", message: balanceWarning });
    }
    await registerAutomaticBankCash(admin);
    return json({ imported, read: rows.length, skipped, balance_updated: valore !== null, balance_warning: balanceWarning, senza_nomi: !conDettaglio });
  } catch (e) {
    const status = e instanceof Errore ? e.status : 500;
    return json({ error: e instanceof Errore ? e.message : "Importazione da Stripe non riuscita." }, status);
  }
});
