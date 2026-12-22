// Gestionale — pagamento online delle conferme d'ordine con Stripe (carta, Google Pay, Apple Pay e, se attivo, PayPal).
// Il cliente riceve un collegamento del sito, flow.tecnofra.it/paga/<codice>: quella pagina chiama questa funzione, che
// apre al momento una pagina di pagamento di Stripe per l'importo scritto in gest_pagamenti_online. Così il collegamento
// non scade (le pagine di Stripe durano 24 ore) e l'importo lo decide il server, non l'indirizzo.
// «Pagato» si scrive solo dopo averlo letto da Stripe: al ritorno del cliente, dall'avviso di Stripe (webhook) o da «Verifica».
// La chiave di Stripe sta cifrata in gest_segreti («stripe_chiave»), inserita dall'amministratore in Impostazioni › Servizi:
// non torna al browser e non va nei log.
// Azioni senza login (le fa il cliente): apri, esito. Con login: verifica. Solo amministratore: servizio_stato, servizio_chiave, servizio_avviso.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const SITO = (Deno.env.get("GESTIONALE_SITO") ?? "https://flow.tecnofra.it").replace(/\/+$/, "");
const STRIPE = "https://api.stripe.com/v1";
const CHIAVE_STRIPE = "stripe_chiave";
const CHIAVE_AVVISO = "stripe_avviso_segreto";
const CODICE = /^[A-Za-z0-9_-]{20,64}$/;
// deno-lint-ignore no-explicit-any
type Db = any;
// deno-lint-ignore no-explicit-any
type Dati = any;

/* ---- segreti cifrati, come nelle altre funzioni del Gestionale ---- */
const b64 = (b: Uint8Array) => { let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
const daB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function chiaveCifratura(): Promise<CryptoKey> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`gestionale-segreti:${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!}`));
  return crypto.subtle.importKey("raw", hash, "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function cifra(testo: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await chiaveCifratura(), new TextEncoder().encode(testo)));
  return `v1:${b64(iv)}:${b64(ct)}`;
}
async function decifra(cifrato: string): Promise<string | null> {
  try {
    const [v, iv, ct] = cifrato.split(":");
    if (v !== "v1") return null;
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: daB64(iv) }, await chiaveCifratura(), daB64(ct)));
  } catch { return null; }
}
async function segreto(admin: Db, chiave: string): Promise<{ valore: string; aggiornato_il: string } | null> {
  const { data, error } = await admin.from("gest_segreti").select("valore_cifrato, aggiornato_il").eq("chiave", chiave).maybeSingle();
  if (error || !data) return null;
  const valore = await decifra(data.valore_cifrato);
  return valore ? { valore, aggiornato_il: data.aggiornato_il } : null;
}
async function salvaSegreto(admin: Db, chiave: string, valore: string, chi: string | null): Promise<void> {
  // spegnere = salvare un valore vuoto: nel Gestionale non si cancella
  const esito = await admin.from("gest_segreti").upsert({ chiave, valore_cifrato: await cifra(valore), aggiornato_il: new Date().toISOString(), aggiornato_da: chi }, { onConflict: "chiave" });
  if (esito.error) throw new Errore("Non riesco a salvare la chiave.", 500);
}

class Errore extends Error { constructor(msg: string, public status = 502) { super(msg); } }
/** Mai una chiave nei messaggi o nei log. */
const pulito = (t: unknown) => String(t ?? "").replace(/\b(sk|rk|whsec)_[A-Za-z0-9_]+/g, "…").replace(/\s+/g, " ").trim().slice(0, 300);

/* ---- Stripe ---- */
async function stripe(chiave: string, metodo: "GET" | "POST", percorso: string, campi?: [string, string][]): Promise<Dati> {
  const controllo = new AbortController();
  const tempo = setTimeout(() => controllo.abort(), 20000);
  try {
    const corpo = campi ? new URLSearchParams(campi) : null;
    const r = await fetch(`${STRIPE}${percorso}${metodo === "GET" && corpo ? `?${corpo}` : ""}`, {
      method: metodo, signal: controllo.signal,
      headers: { Authorization: `Bearer ${chiave}`, ...(metodo === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
      body: metodo === "POST" && corpo ? corpo : undefined,
    });
    const dati = await r.json().catch(() => ({}));
    if (!r.ok) {
      const e = new Errore(pulito(dati?.error?.message) || `Stripe ha risposto ${r.status}.`, r.status === 401 ? 401 : 502);
      (e as Dati).codice = dati?.error?.code ?? dati?.error?.type;
      (e as Dati).parametro = dati?.error?.param;
      throw e;
    }
    return dati;
  } catch (e) {
    if (e instanceof Errore) throw e;
    throw new Errore("Stripe non risponde: riprova fra poco.");
  } finally { clearTimeout(tempo); }
}

const centesimi = (euro: number) => Math.round(euro * 100);

/**
 * Apre una pagina di pagamento di Stripe per il collegamento. I metodi si limitano a carta (che porta con sé Google Pay e
 * Apple Pay) e, se acceso nelle impostazioni, PayPal: Klarna e gli altri metodi accesi sull'account restano fuori di proposito.
 * Dalla versione 2026-09-30 dell'API il parametro è `allowed_payment_method_types` (filtra fra i metodi accesi sull'account:
 * PayPal non ancora attivato semplicemente non compare); `payment_method_types` è stato tolto e resta solo come riserva
 * per un account fermo a una versione precedente.
 */
async function apriPagina(chiave: string, riga: Dati, conPaypal: boolean): Promise<Dati> {
  const campi = (parametro: string, paypal: boolean): [string, string][] => [
    ["mode", "payment"],
    ["locale", "it"],
    ["client_reference_id", riga.codice],
    ["metadata[codice]", riga.codice],
    ["payment_intent_data[metadata][codice]", riga.codice],
    ["payment_intent_data[description]", String(riga.descrizione ?? "Tecnofra").slice(0, 200)],
    ["line_items[0][quantity]", "1"],
    ["line_items[0][price_data][currency]", "eur"],
    ["line_items[0][price_data][unit_amount]", String(centesimi(Number(riga.importo)))],
    ["line_items[0][price_data][product_data][name]", String(riga.descrizione ?? "Tecnofra").slice(0, 200)],
    [`${parametro}[0]`, "card"],
    ...(paypal ? [[`${parametro}[1]`, "paypal"] as [string, string]] : []),
    ["success_url", `${SITO}/paga/${riga.codice}?esito=ok&s={CHECKOUT_SESSION_ID}`],
    ["cancel_url", `${SITO}/paga/${riga.codice}?esito=annullato`],
  ];
  const riguarda = (e: unknown, cosa: RegExp) => e instanceof Errore && e.status !== 401 && cosa.test(`${(e as Dati).parametro ?? ""} ${(e as Dati).codice ?? ""} ${e.message}`);
  // dal modo di oggi al più prudente: ci si ferma al primo che Stripe accetta
  const tentativi: [string, boolean][] = [["allowed_payment_method_types", conPaypal], ["allowed_payment_method_types", false], ["payment_method_types", conPaypal], ["payment_method_types", false]];
  let ultimo: unknown = null;
  for (const [parametro, paypal] of tentativi.filter(([, p], i) => conPaypal || (!p && i % 2 === 1))) {
    try {
      return await stripe(chiave, "POST", "/checkout/sessions", campi(parametro, paypal));
    } catch (e) {
      ultimo = e;
      // si riprova solo se il rifiuto riguarda i metodi di pagamento: chiave sbagliata, importo o rete non migliorano riprovando
      if (!riguarda(e, /payment_method_types|paypal/i)) throw e;
      console.warn(`gestionale-pagamento: Stripe rifiuta ${parametro}${paypal ? " con PayPal" : ""}: ${pulito((e as Error).message)}`);
    }
  }
  throw ultimo;
}

/** Se la pagina di Stripe risulta pagata, lo scrive sul collegamento (una volta sola) e torna vero. */
async function registraSePagata(admin: Db, chiave: string, codice: string, sessione: string): Promise<boolean> {
  if (!/^cs_[A-Za-z0-9_]{10,200}$/.test(sessione)) return false;
  const s = await stripe(chiave, "GET", `/checkout/sessions/${sessione}`, [["expand[]", "payment_intent.latest_charge"]]);
  // la pagina deve essere di questo collegamento: altrimenti un pagamento varrebbe per un altro documento
  if (s?.client_reference_id !== codice || s?.payment_status !== "paid") return false;
  const pagamento = s.payment_intent;
  const metodo = pagamento?.latest_charge?.payment_method_details?.type ?? (Array.isArray(s.payment_method_types) && s.payment_method_types.length === 1 ? s.payment_method_types[0] : null);
  const portafoglio = pagamento?.latest_charge?.payment_method_details?.card?.wallet?.type ?? null;
  const { error } = await admin.from("gest_pagamenti_online").update({
    stato: "pagato",
    pagato_il: new Date((pagamento?.latest_charge?.created ?? s.created ?? Date.now() / 1000) * 1000).toISOString(),
    importo_pagato: Number(s.amount_total ?? 0) / 100,
    metodo: portafoglio ?? metodo,
    stripe_sessione: s.id,
    stripe_pagamento: typeof pagamento === "string" ? pagamento : pagamento?.id ?? null,
    aggiornato_il: new Date().toISOString(),
  }).eq("codice", codice).eq("stato", "aperto");
  if (error) throw new Errore("Il pagamento è andato a buon fine ma non riesco a registrarlo: avvisa Tecnofra.", 500);
  return true;
}

const rigaDi = async (admin: Db, codice: string): Promise<Dati | null> =>
  (await admin.from("gest_pagamenti_online").select("*").eq("codice", codice).maybeSingle()).data ?? null;

/** Quello che può sapere chi ha il collegamento: niente dati interni. */
const perCliente = (r: Dati) => ({ descrizione: r.descrizione, importo: Number(r.importo ?? 0), pagato: r.stato === "pagato", pagato_il: r.pagato_il, importo_pagato: r.importo_pagato == null ? null : Number(r.importo_pagato) });

/** L'avviso di Stripe è autentico se la firma torna col segreto dell'avviso (HMAC-SHA256 di «tempo.corpo»). */
async function firmaValida(corpo: string, intestazione: string, segretoAvviso: string): Promise<boolean> {
  const parti = Object.fromEntries(intestazione.split(",").map((p) => p.trim().split("=") as [string, string]).filter((p) => p.length === 2 && p[0] === "t"));
  const firme = intestazione.split(",").map((p) => p.trim()).filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  const tempo = Number(parti.t);
  if (!tempo || firme.length === 0 || Math.abs(Date.now() / 1000 - tempo) > 600) return false;
  const chiave = await crypto.subtle.importKey("raw", new TextEncoder().encode(segretoAvviso), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const firma = new Uint8Array(await crypto.subtle.sign("HMAC", chiave, new TextEncoder().encode(`${tempo}.${corpo}`)));
  const attesa = [...firma].map((b) => b.toString(16).padStart(2, "0")).join("");
  // confronto a tempo costante
  return firme.some((f) => { if (f.length !== attesa.length) return false; let d = 0; for (let i = 0; i < f.length; i++) d |= f.charCodeAt(i) ^ attesa.charCodeAt(i); return d === 0; });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  try {
    const grezzo = await req.text();

    /* ---- avviso di Stripe (webhook): arriva senza login, vale solo con la firma ---- */
    const firma = req.headers.get("stripe-signature");
    if (firma) {
      const segretoAvviso = (await segreto(admin, CHIAVE_AVVISO))?.valore;
      const chiave = (await segreto(admin, CHIAVE_STRIPE))?.valore;
      if (!segretoAvviso || !chiave || !(await firmaValida(grezzo, firma, segretoAvviso))) return json({ error: "Firma non valida." }, 400);
      const evento = JSON.parse(grezzo);
      if (evento?.type === "checkout.session.completed" || evento?.type === "checkout.session.async_payment_succeeded") {
        const s = evento.data?.object;
        const codice = String(s?.client_reference_id ?? "");
        // non ci si fida del contenuto dell'avviso: la pagina si rilegge da Stripe
        if (CODICE.test(codice) && typeof s?.id === "string") await registraSePagata(admin, chiave, codice, s.id);
      }
      return json({ ricevuto: true });
    }

    const corpo = grezzo ? JSON.parse(grezzo) : {};
    const azione = String(corpo.azione ?? "");

    /* ---- il cliente apre il collegamento ---- */
    if (azione === "apri" || azione === "esito") {
      const codice = String(corpo.codice ?? "");
      if (!CODICE.test(codice)) return json({ error: "Collegamento non valido." }, 400);
      let riga = await rigaDi(admin, codice);
      if (!riga || !(Number(riga.importo) > 0)) return json({ error: "Collegamento non trovato." }, 404);
      const chiave = (await segreto(admin, CHIAVE_STRIPE))?.valore;

      if (riga.stato !== "pagato" && chiave) {
        // al ritorno dalla pagina di Stripe, o se una pagina aperta prima è stata pagata senza tornare qui
        const sessione = azione === "esito" ? String(corpo.sessione ?? "") : String(riga.stripe_sessione ?? "");
        if (sessione && await registraSePagata(admin, chiave, codice, sessione).catch((e) => { if (azione === "esito") throw e; return false; })) riga = await rigaDi(admin, codice);
      }
      if (riga.stato === "pagato" || azione === "esito") return json(perCliente(riga));

      if (riga.offerta === "no") return json({ error: "Per questo documento il pagamento online non è attivo: usa il bonifico indicato sul documento." }, 410);
      if (!chiave) return json({ error: "Il pagamento online non è attivo in questo momento: usa il bonifico indicato sul documento." }, 503);
      const { data: imp } = await admin.from("gest_impostazioni").select("valore").eq("chiave", "pagamento_online").maybeSingle();
      let conPaypal = false;
      try { conPaypal = JSON.parse(imp?.valore ?? "{}")?.paypal === true; } catch { /* resta spento */ }
      // al cliente niente messaggi tecnici di Stripe: il dettaglio va nel registro della funzione
      const pagina = await apriPagina(chiave, riga, conPaypal).catch((e) => {
        console.error("gestionale-pagamento: pagina non aperta:", pulito(e instanceof Error ? e.message : e));
        throw new Errore("In questo momento non riesco ad aprire il pagamento online. Riprova fra poco, oppure usa il bonifico indicato sul documento.", 502);
      });
      await admin.from("gest_pagamenti_online").update({ stripe_sessione: pagina.id, aggiornato_il: new Date().toISOString() }).eq("codice", codice).eq("stato", "aperto");
      return json({ ...perCliente(riga), url: pagina.url });
    }

    /* ---- da qui serve il login ---- */
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: chi } = token ? await admin.auth.getUser(token) : { data: { user: null } };
    if (!chi?.user) return json({ error: "Accesso richiesto." }, 401);

    if (azione === "verifica") {
      const { data: puo } = await admin.rpc("has_permission", { _user_id: chi.user.id, _page: "gestionale", _required: "read" });
      if (puo !== true) return json({ error: "Non hai accesso al Gestionale." }, 403);
      const codice = String(corpo.codice ?? "");
      const riga = CODICE.test(codice) ? await rigaDi(admin, codice) : null;
      if (!riga) return json({ error: "Collegamento non trovato." }, 404);
      const chiave = (await segreto(admin, CHIAVE_STRIPE))?.valore;
      if (!chiave) return json({ error: "Manca la chiave di Stripe: si inserisce in Impostazioni › Servizi." }, 409);
      const pagato = riga.stato === "pagato" || (riga.stripe_sessione ? await registraSePagata(admin, chiave, codice, riga.stripe_sessione) : false);
      return json({ pagato, mai_aperto: !riga.stripe_sessione });
    }

    const { data: ruolo } = await admin.from("user_roles").select("role").eq("user_id", chi.user.id).eq("role", "admin").limit(1);
    if (!ruolo || ruolo.length === 0) return json({ error: "I servizi li configura solo l'amministratore." }, 403);

    if (azione === "servizio_chiave") {
      const valore = String(corpo.chiave ?? "").trim();
      if (valore) {
        if (!/^(sk|rk)_(live|test)_[A-Za-z0-9]{16,}$/.test(valore)) return json({ error: "Non sembra una chiave segreta di Stripe: comincia con sk_live_ (o rk_live_ se è una chiave con restrizioni)." }, 400);
        // si prova prima di salvarla: una chiave sbagliata lascerebbe i clienti davanti a un errore
        await stripe(valore, "GET", "/checkout/sessions", [["limit", "1"]]).catch((e) => { throw new Errore(e instanceof Errore && e.status === 401 ? "Stripe non riconosce questa chiave." : `Stripe non accetta questa chiave per le pagine di pagamento: ${pulito((e as Error).message)}`, 400); });
      }
      await salvaSegreto(admin, CHIAVE_STRIPE, valore, chi.user.id);
    } else if (azione === "servizio_avviso") {
      const valore = String(corpo.segreto ?? "").trim();
      if (valore && !/^whsec_[A-Za-z0-9]{16,}$/.test(valore)) return json({ error: "Il segreto dell'avviso di Stripe comincia con whsec_." }, 400);
      await salvaSegreto(admin, CHIAVE_AVVISO, valore, chi.user.id);
    } else if (azione !== "servizio_stato") {
      return json({ error: "Azione non prevista." }, 400);
    }
    const [k, a] = await Promise.all([segreto(admin, CHIAVE_STRIPE), segreto(admin, CHIAVE_AVVISO)]);
    return json({
      disponibile: true,
      attivo: !!k, aggiornato_il: k?.aggiornato_il ?? null, di_prova: k ? /^(sk|rk)_test_/.test(k.valore) : false,
      avviso: !!a,
      indirizzo_avviso: `${Deno.env.get("SUPABASE_URL")!.replace(/\/+$/, "")}/functions/v1/gestionale-pagamento`,
    });
  } catch (e) {
    const stato = e instanceof Errore ? e.status : 500;
    console.error("gestionale-pagamento:", pulito(e instanceof Error ? e.message : e));
    return json({ error: e instanceof Errore ? e.message : "Qualcosa non ha funzionato: riprova fra poco." }, stato === 401 ? 502 : stato);
  }
});
