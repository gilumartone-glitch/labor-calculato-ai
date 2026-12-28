// Gestionale — invio delle fatture elettroniche allo SDI tramite un intermediario: Aruba (Fatturazione Elettronica) oppure Openapi (sdi.openapi.it), a scelta dell'amministratore.
// Nome utente e password di Aruba stanno cifrati in gest_segreti: non vengono mai restituiti al browser né scritti nei log.
// Azioni: stato, credenziali e ambiente (amministratore), prova, simula_ricevuta (solo in prova), conto e credito (credito residuo di Openapi), invia, aggiorna, ricevute_elenco, ricevute_file.
// Più il controllo automatico delle ricevute, chiamato ogni ora dal database con una parola d'ordine.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { avvisiCredenzialiAruba, codiceAccessoAruba } from "./accesso-esito.ts";
import { intermediarioAttivo, intermediarioDellInvio } from "./intermediario.ts";
import { ErroreConfigurazioneSdi, esitoConfigurazioneSdi, partitaIvaDaImpostazioni, partitaIvaSdi } from "./azienda-config.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

type Ambiente = "prova" | "produzione";
const env = (nome: string, predefinito: string) => (Deno.env.get(nome) ?? predefinito).replace(/\/+$/, "");
const AUTH: Record<Ambiente, string> = {
  prova: env("GESTIONALE_ARUBA_AUTH_PROVA", "https://demoauth.fatturazioneelettronica.aruba.it"),
  produzione: env("GESTIONALE_ARUBA_AUTH", "https://auth.fatturazioneelettronica.aruba.it"),
};
const WS: Record<Ambiente, string> = {
  prova: env("GESTIONALE_ARUBA_WS_PROVA", "https://demows.fatturazioneelettronica.aruba.it"),
  produzione: env("GESTIONALE_ARUBA_WS", "https://ws.fatturazioneelettronica.aruba.it"),
};
const SUFFISSO: Record<Ambiente, string> = { prova: "_prova", produzione: "" };
const kUtente = (a: Ambiente) => `aruba_sdi_utente${SUFFISSO[a]}`;
const kPassword = (a: Ambiente) => `aruba_sdi_password${SUFFISSO[a]}`;
const kSessione = (a: Ambiente) => `aruba_sdi_sessione${SUFFISSO[a]}`;
const CHIAVE_AMBIENTE = "aruba_sdi_ambiente";
type Intermediario = "aruba" | "openapi";
const OPENAPI: Record<Ambiente, string> = { prova: env("GESTIONALE_SDI_URL_PROVA", "https://test.sdi.openapi.it"), produzione: env("GESTIONALE_SDI_URL", "https://sdi.openapi.it") };
const kToken = (a: Ambiente) => `openapi_sdi_token${SUFFISSO[a]}`;
/** Il credito del conto Openapi si legge con l'accesso del conto (email e API key), non con i token dello SDI. */
const OAUTH_OPENAPI = env("GESTIONALE_OPENAPI_OAUTH", "https://oauth.openapi.com");
const K_CONTO_EMAIL = "openapi_conto_email";
const K_CONTO_CHIAVE = "openapi_conto_chiave";
/** Sotto questa cifra il Gestionale avvisa che il credito sta per finire. */
const SOGLIA_CREDITO = 10;
/** Con la firma automatica di Aruba il trasmittente nel file deve essere Aruba PEC. */
const TRASMITTENTE_ARUBA = "01879020517";
// deno-lint-ignore no-explicit-any
type Db = any;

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
async function segreto(admin: Db, chiave: string): Promise<string | null> {
  const { data, error } = await admin.from("gest_segreti").select("valore_cifrato").eq("chiave", chiave).maybeSingle();
  if (error || !data) return null;
  return (await decifra(data.valore_cifrato)) || null;
}
const salvaSegreto = async (admin: Db, chiave: string, valore: string, chi: string | null) =>
  admin.from("gest_segreti").upsert({ chiave, valore_cifrato: await cifra(valore), aggiornato_il: new Date().toISOString(), aggiornato_da: chi }, { onConflict: "chiave" });
async function ambienteAttivo(admin: Db): Promise<Ambiente> {
  return (await segreto(admin, CHIAVE_AMBIENTE)) === "produzione" ? "produzione" : "prova";
}


/** Le credenziali dell'intermediario per quell'ambiente ci sono? */
async function credenzialiPresenti(admin: Db, chi: Intermediario, a: Ambiente): Promise<boolean> {
  return chi === "openapi" ? Boolean(await segreto(admin, kToken(a))) : Boolean((await segreto(admin, kUtente(a))) && (await segreto(admin, kPassword(a))));
}
const mancano = (chi: Intermediario, a: Ambiente) => `${chi === "openapi" ? "Manca la chiave di Openapi" : "Mancano nome utente e password di Aruba"} per l'ambiente di ${a}: si ${chi === "openapi" ? "inserisce" : "inseriscono"} in Impostazioni › Servizi.`;
/** Un invio registrato è di Aruba se il suo identificativo è un nome di file, di Openapi se è un codice. */

class Errore extends Error { constructor(msg: string, public status = 502, public codice?: string) { super(msg); } }
const pulito = (t: unknown) => String(t ?? "").replace(/Bearer\s+\S+/gi, "Bearer …").replace(/\s+/g, " ").trim().slice(0, 500);

async function richiesta(url: string, init: RequestInit): Promise<{ status: number; dati: any; testo: string }> {
  const controllo = new AbortController();
  const timer = setTimeout(() => controllo.abort(), 25_000);
  try {
    const r = await fetch(url, { ...init, signal: controllo.signal });
    const testo = await r.text();
    let dati: any = null;
    try { dati = JSON.parse(testo); } catch { /* non è JSON */ }
    return { status: r.status, dati, testo: testo.slice(0, 2000) };
  } catch (e) {
    throw new Errore(e instanceof Error && e.name === "AbortError" ? "Aruba non ha risposto in tempo." : "Aruba non è raggiungibile.");
  } finally { clearTimeout(timer); }
}

type Sessione = { access: string; refresh: string; scade: number; rinnovabile: number; utente: string };
/** Il gettone di accesso di Aruba dura 30 minuti e l'accesso è limitato a una richiesta al minuto: si conserva (cifrato) e si rinnova. */
async function accesso(admin: Db, ambiente: Ambiente, chi: string | null, forza = false): Promise<Sessione> {
  const utente = await segreto(admin, kUtente(ambiente));
  const password = await segreto(admin, kPassword(ambiente));
  if (!utente || !password) throw new Errore(`Mancano nome utente e password di Aruba per l'ambiente di ${ambiente}: si inseriscono in Impostazioni › Servizi.`, 400);
  const ora = Date.now();
  let vecchia: Sessione | null = null;
  try { vecchia = JSON.parse((await segreto(admin, kSessione(ambiente))) ?? "null"); } catch { vecchia = null; }
  if (vecchia && vecchia.utente !== utente) vecchia = null;
  if (!forza && vecchia && vecchia.scade - 60_000 > ora) return vecchia;
  const chiedi = (corpo: Record<string, string>) => richiesta(`${AUTH[ambiente]}/auth/signin`, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8", Accept: "application/json" }, body: new URLSearchParams(corpo).toString(),
  });
  let r = vecchia && vecchia.rinnovabile - 60_000 > ora ? await chiedi({ grant_type: "refresh_token", refresh_token: vecchia.refresh }) : null;
  if (!r || r.status !== 200 || !r.dati?.access_token) r = await chiedi({ grant_type: "password", username: utente, password });
  if (r.status === 429) throw new Errore("Aruba accetta un solo accesso al minuto: riprova tra un minuto.", 429);
  if (r.status !== 200 || !r.dati?.access_token) {
    if (r.status === 400 || r.status === 401) {
      const nomeAmbiente = ambiente === "prova" ? "di prova (DEMO)" : "vero";
      const codice = codiceAccessoAruba(r.dati);
      const motivo = codice === "invalid_grant"
        ? "Aruba non accetta l'accesso con i dati salvati. Il codice non distingue fra dati non riconosciuti e condizioni dell'utenza."
        : "La risposta non conferma che nome utente o password siano errati.";
      const avvisi = codice === "invalid_grant" ? avvisiCredenzialiAruba(utente, password) : [];
      const nota = avvisi.length ? ` Controllo dei dati salvati: ${avvisi.join("; ")}. Reinseriscili digitandoli a mano.` : "";
      throw new Errore(`Aruba ha rifiutato l'accesso nell'ambiente ${nomeAmbiente} (HTTP ${r.status}, ${codice}). ${motivo}${nota}`, 400, "aruba_accesso_rifiutato");
    }
    throw new Errore(`Accesso ad Aruba non riuscito (errore ${r.status}).`);
  }
  const nuova: Sessione = { access: String(r.dati.access_token), refresh: String(r.dati.refresh_token ?? ""), scade: ora + (Number(r.dati.expires_in) || 1800) * 1000, rinnovabile: ora + 3_600_000, utente };
  await salvaSegreto(admin, kSessione(ambiente), JSON.stringify(nuova), chi);
  return nuova;
}

/** Chiama i servizi di Aruba con il gettone; se è stato revocato, rifà l'accesso una volta. */
async function aruba(admin: Db, ambiente: Ambiente, chi: string | null, percorso: string, init: RequestInit = {}): Promise<{ status: number; dati: any; testo: string; utente: string }> {
  for (let giro = 0; ; giro++) {
    const s = await accesso(admin, ambiente, chi, giro > 0);
    const r = await richiesta(`${WS[ambiente]}${percorso}`, { ...init, headers: { Accept: "application/json", ...(init.headers ?? {}), Authorization: `Bearer ${s.access}` } });
    if (r.status === 401 && giro === 0) continue;
    if (r.status === 429) throw new Errore("Troppe richieste ad Aruba in poco tempo: riprova tra un minuto.", 429);
    return { ...r, utente: s.utente };
  }
}

const ERRORI_INVIO: Record<string, string> = {
  "0012": "Aruba ha rifiutato l'accesso.", "0033": "Il file supera i 5 MB.", "0034": "Aruba ha già ricevuto questo stesso file di recente.",
  "0092": "Il file non rispetta il tracciato della fattura elettronica.", "0093": "Deleghe non valide sull'utenza Aruba.",
  "0094": "Il trasmittente nel file non è Aruba.", "0096": "Aruba ha trovato un errore nei controlli sul contenuto.", "0097": "Spazio esaurito sull'utenza Aruba.",
};

/** Chiama Openapi con la chiave salvata; la chiave non esce mai, nemmeno nei messaggi d'errore. */
async function openapi(admin: Db, ambiente: Ambiente, percorso: string, init: RequestInit = {}): Promise<{ status: number; dati: any; testo: string; ok: boolean }> {
  const token = await segreto(admin, kToken(ambiente));
  if (!token) throw new Errore(mancano("openapi", ambiente), 400);
  const controllo = new AbortController();
  const timer = setTimeout(() => controllo.abort(), 25_000);
  try {
    const r = await fetch(`${OPENAPI[ambiente]}${percorso}`, { ...init, signal: controllo.signal, headers: { Accept: "application/json", ...(init.headers ?? {}), Authorization: `Bearer ${token}` } });
    const testo = (await r.text()).slice(0, 8_000_000);
    let dati: any = null;
    try { dati = JSON.parse(testo); } catch { /* non è JSON */ }
    return { status: r.status, dati, testo, ok: r.ok && dati?.success !== false };
  } catch (e) {
    throw new Errore(e instanceof Error && e.name === "AbortError" ? "Openapi non ha risposto in tempo." : "Openapi non è raggiungibile.");
  } finally { clearTimeout(timer); }
}
const motivoOpenapi = (r: { status: number; dati: any; testo: string }): string => {
  // il motivo dato da Openapi aiuta a capire (chiave dell'altro ambiente, permesso mancante): si mostra ripulito da qualsiasi sequenza che possa essere una chiave
  const detto = pulito(r.dati?.message || r.dati?.error?.message || (typeof r.dati?.error === "string" ? r.dati.error : "")).replace(/[A-Za-z0-9_\-.]{20,}/g, "…").slice(0, 200);
  if (r.status === 401 || r.status === 403) return `Openapi ha rifiutato la chiave (errore ${r.status}${detto ? `: ${detto}` : ""}). Controlla che sia quella dell'ambiente attivo e che abbia i permessi SDI.`;
  if (r.status === 402) return "Credito Openapi esaurito: va ricaricato.";
  const m = r.dati?.message || r.dati?.error?.message || (typeof r.dati?.error === "string" ? r.dati.error : "") || (r.dati ? "" : r.testo.slice(0, 300));
  return pulito(m) || `Openapi ha risposto con errore ${r.status}.`;
};
/** Dalle notifiche dello SDI (via Openapi) allo stato dell'invio. NS scarto; RC consegnata; MC e AT mancata consegna (la fattura è comunque emessa). */
export function statoDaNotifiche(tipi: string[]): "inviata" | "consegnata" | "mancata_consegna" | "scartata" {
  const t = tipi.map((x) => x.toUpperCase());
  if (t.includes("NS")) return "scartata";
  if (t.includes("RC") || t.includes("NE") || t.includes("DT")) return "consegnata";
  if (t.includes("MC") || t.includes("AT")) return "mancata_consegna";
  return "inviata";
}
const partitaIvaAzienda = async (admin: Db): Promise<string> => {
  const { data: az, error } = await admin.from("gest_impostazioni").select("valore").eq("chiave", "azienda").maybeSingle();
  if (error) throw new Errore("Non riesco a leggere i dati aziendali: riprova tra poco.", 503);
  return partitaIvaDaImpostazioni(az?.valore);
};

/** Dallo stato della fattura in Aruba (nome o codice) allo stato dell'invio. */
export function statoDaAruba(stato: unknown): "inviata" | "consegnata" | "mancata_consegna" | "scartata" | "errore" {
  const t = String(stato ?? "").trim().toLowerCase();
  if (t === "2" || t.startsWith("errore")) return "errore";
  if (t === "4" || t.startsWith("scartat") || t === "9" || t.startsWith("rifiutat")) return "scartata";
  if (t === "5" || t.startsWith("non consegnat") || t === "6" || t.startsWith("recapito")) return "mancata_consegna";
  if (["7", "8", "10"].includes(t) || t.startsWith("consegnat") || t.startsWith("accettat") || t.startsWith("decorrenza")) return "consegnata";
  return "inviata";
}
const b64Testo = (testo: string) => b64(new TextEncoder().encode(testo));

type Voce = { nome: string; mittente: string; numero: string; data: string | null };
/** Il credito residuo del conto Openapi. Senza accesso del conto salvato risponde «non configurato». */
async function creditoOpenapi(admin: Db): Promise<{ configurato: boolean; credito: number | null; soglia: number; errore: string | null }> {
  const [email, chiave] = await Promise.all([segreto(admin, K_CONTO_EMAIL), segreto(admin, K_CONTO_CHIAVE)]);
  if (!email || !chiave) return { configurato: false, credito: null, soglia: SOGLIA_CREDITO, errore: null };
  const controllo = new AbortController();
  const timer = setTimeout(() => controllo.abort(), 15_000);
  try {
    const r = await fetch(`${OAUTH_OPENAPI}/wallet`, { signal: controllo.signal, headers: { Accept: "application/json", Authorization: `Basic ${btoa(`${email}:${chiave}`)}` } });
    const dati = await r.json().catch(() => null);
    const credito = Number(dati?.data?.credit);
    if (!r.ok || !Number.isFinite(credito)) {
      return { configurato: true, credito: null, soglia: SOGLIA_CREDITO, errore: r.status === 401 || r.status === 403 ? "Openapi non accetta l'email e la API key del conto." : `Openapi non restituisce il credito (errore ${r.status}).` };
    }
    return { configurato: true, credito, soglia: SOGLIA_CREDITO, errore: null };
  } catch {
    return { configurato: true, credito: null, soglia: SOGLIA_CREDITO, errore: "Openapi non ha risposto alla richiesta del credito." };
  } finally { clearTimeout(timer); }
}

/** Una pagina dell'elenco delle fatture ricevute da una certa data. */
async function elencoRicevute(admin: Db, chi: Intermediario, ambiente: Ambiente, utenteId: string | null, fiscale: string, dal: string, pagina: number): Promise<{ voci: Voce[]; dati: any }> {
  if (chi === "openapi") {
    const filtri = new URLSearchParams({ type: "1", recipient: fiscale, page: String(pagina) });
    filtri.set("createdAt[after]", dal);
    const r = await openapi(admin, ambiente, `/invoices?${filtri}`);
    if (!r.ok) throw new Errore(motivoOpenapi(r));
    const elenco: any[] = Array.isArray(r.dati?.data) ? r.dati.data : Array.isArray(r.dati?.["hydra:member"]) ? r.dati["hydra:member"] : Array.isArray(r.dati) ? r.dati : [];
    const voci = elenco.map((v) => ({ nome: `${String(v?.uuid ?? "")}.xml`, mittente: String(v?.sender?.business_name ?? v?.sender?.name ?? v?.sender ?? ""), numero: String(v?.number ?? ""), data: v?.date ?? v?.created_at ?? null }))
      .filter((v) => /^[\w-]{8,80}\.xml$/.test(v.nome));
    return { voci, dati: { last: elenco.length === 0, totalElements: voci.length } };
  }
  const s = await accesso(admin, ambiente, utenteId);
  const filtri = new URLSearchParams({ username: s.utente, page: String(pagina), size: "100", startDate: `${dal}T00:00:00.000Z`, endDate: new Date(Date.now() + 86_400_000).toISOString(), countryReceiver: "IT", vatcodeReceiver: fiscale });
  const r = await aruba(admin, ambiente, utenteId, `/services/invoice/in/findByUsername?${filtri}`);
  if (r.status !== 200 || !r.dati) throw new Errore(pulito(r.dati?.errorDescription) || `Aruba non restituisce l'elenco (errore ${r.status}).`);
  const voci = (Array.isArray(r.dati.content) ? r.dati.content : []).map((v: any) => ({
    nome: String(v.filename ?? ""), mittente: String(v.sender?.description ?? ""), numero: String(v.invoices?.[0]?.number ?? ""), data: v.invoices?.[0]?.invoiceDate ?? null,
  })).filter((v: Voce) => /^[\w.-]{5,120}$/.test(v.nome));
  return { voci, dati: r.dati };
}
const fileRicevuta = async (admin: Db, chi: Intermediario, ambiente: Ambiente, utenteId: string | null, nome: string): Promise<string | null> => {
  if (chi === "openapi") {
    const x = await openapi(admin, ambiente, `/invoices_download/${encodeURIComponent(nome.replace(/\.xml$/i, ""))}`, { headers: { Accept: "application/xml" } });
    return x.status >= 200 && x.status < 300 && x.testo.includes("FatturaElettronica") ? b64(new TextEncoder().encode(x.testo)) : null;
  }
  const x = await aruba(admin, ambiente, utenteId, `/services/invoice/in/getByFilename?${new URLSearchParams({ filename: nome, includeFile: "true", includePdf: "false" })}`);
  return x.status === 200 && typeof x.dati?.file === "string" && x.dati.file.length > 0 ? x.dati.file : null;
};

/** Il controllo automatico: scarica da Aruba al massimo 8 fatture nuove degli ultimi 15 giorni e le mette "in arrivo". Scrive sempre una riga nel registro dei controlli. */
async function controlloAutomatico(admin: Db): Promise<{ ambiente: Ambiente; trovate: number; nuove: number; errore: string | null }> {
  const ambiente = await ambienteAttivo(admin);
  let trovate = 0, nuove = 0, errore: string | null = null;
  try {
    const chi = await intermediarioAttivo(admin);
    if (!(await credenzialiPresenti(admin, chi, ambiente))) return { ambiente, trovate, nuove, errore: null }; // non ancora configurato: niente rumore nel registro
    const fiscale = await partitaIvaAzienda(admin);
    const dal = new Date(Date.now() - 15 * 86_400_000).toISOString().slice(0, 10);
    const voci: Voce[] = [];
    for (let pagina = 1; pagina <= 3; pagina++) {
      const e = await elencoRicevute(admin, chi, ambiente, null, fiscale, dal, pagina);
      voci.push(...e.voci);
      if (e.dati.last !== false || e.voci.length === 0) break;
    }
    const nomi = [...new Set(voci.map((v) => v.nome))]; trovate = nomi.length;
    const presenti = new Set<string>();
    for (let i = 0; i < nomi.length; i += 100) {
      const gruppo = nomi.slice(i, i + 100);
      const [a, b] = await Promise.all([
        admin.from("gest_sdi_ricevute").select("nome_file").eq("ambiente", ambiente).in("nome_file", gruppo),
        admin.from("gest_fatture_storiche").select("nome_file").in("nome_file", gruppo),
      ]);
      if (a.error) throw new Errore("La tabella delle fatture in arrivo non c'è ancora.");
      for (const x of [...(a.data ?? []), ...(b.data ?? [])]) presenti.add(x.nome_file);
    }
    for (const nome of nomi.filter((n) => !presenti.has(n)).slice(0, 8)) {
      const contenuto = await fileRicevuta(admin, chi, ambiente, null, nome);
      if (!contenuto) continue;
      const v = voci.find((x) => x.nome === nome)!;
      const { error } = await admin.from("gest_sdi_ricevute").insert({ ambiente, nome_file: nome, mittente: v.mittente || null, numero: v.numero || null, data: v.data, contenuto });
      if (!error) nuove++;
    }
  } catch (e) {
    errore = e instanceof Errore ? e.message : "Errore imprevisto.";
    if (!(e instanceof Errore)) console.error("controllo automatico SDI", e instanceof Error ? e.message : String(e));
  }
  await admin.from("gest_sdi_controlli").insert({ ambiente, trovate, nuove, errore });
  return { ambiente, trovate, nuove, errore };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader) return json({ error: "Accesso mancante." }, 401);
    const parola = req.headers.get("x-gest-sdi-parola");
    if (parola !== null) {
      // chiamata del pianificatore del database: vale solo con la parola d'ordine giusta e fa solo il controllo automatico
      const servizio: Db = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      const { data: c } = await servizio.from("gest_sdi_automatico").select("parola, attivo").maybeSingle();
      if (!c?.parola || parola.length < 32 || parola !== c.parola) return json({ error: "Accesso non valido." }, 401);
      if (!c.attivo) return json({ spento: true });
      return json(await controlloAutomatico(servizio));
    }
    const utente = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authHeader } } });
    const { data: chi, error: erroreChi } = await utente.auth.getUser();
    if (erroreChi || !chi?.user) return json({ error: "Accesso non valido." }, 401);
    const admin: Db = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const corpo = await req.json().catch(() => ({})) as Record<string, unknown>;
    const azione = String(corpo.azione ?? "stato");
    const io = chi.user.id;
    const eAdmin = async () => { const { data } = await admin.from("user_roles").select("role").eq("user_id", io).eq("role", "admin").limit(1); return Boolean(data && data.length > 0); };
    const puo = async (livello: "read" | "write") => { const { data } = await utente.rpc("has_permission", { _user_id: io, _page: "gestionale", _required: livello }); return data === true; };
    const chiE = await intermediarioAttivo(admin);
    const pronto = (a: Ambiente) => credenzialiPresenti(admin, chiE, a);

    if (azione === "stato") {
      if (!(await puo("read"))) return json({ error: "Non hai accesso al Gestionale." }, 403);
      const ambiente = await ambienteAttivo(admin);
      const [prova, produzione] = await Promise.all([pronto("prova"), pronto("produzione")]);
      return json({ intermediario: chiE, ambiente, chiave_prova: prova, chiave_produzione: produzione, pronto: ambiente === "prova" ? prova : produzione });
    }

    if (azione === "credito") {
      if (!(await puo("read"))) return json({ error: "Non hai accesso al Gestionale." }, 403);
      return json(await creditoOpenapi(admin));
    }
    if (azione === "conto") {
      if (!(await eAdmin())) return json({ error: "Il conto Openapi lo configura solo l'amministratore." }, 403);
      const email = typeof corpo.email === "string" ? corpo.email.trim() : "";
      const chiave = typeof corpo.chiave === "string" ? corpo.chiave.trim() : "";
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !chiave || chiave.length > 2000 || /\s/.test(chiave)) return json({ error: "Servono l'email del conto Openapi e la sua API key di produzione." }, 400);
      const [a, b] = await Promise.all([salvaSegreto(admin, K_CONTO_EMAIL, email, io), salvaSegreto(admin, K_CONTO_CHIAVE, chiave, io)]);
      if (a.error || b.error) return json({ error: "Accesso del conto non salvato." }, 503);
      return json(await creditoOpenapi(admin));
    }

    if (["credenziali", "ambiente", "prova", "intermediario", "chiave", "registra_azienda", "simula_ricevuta"].includes(azione)) {
      if (!(await eAdmin())) return json({ error: "Lo SDI lo configura solo l'amministratore." }, 403);
      const quale: Ambiente = corpo.ambiente === "produzione" ? "produzione" : "prova";
      if (azione === "intermediario") {
        if (corpo.intermediario !== "openapi") return json({ ok: false, error: "Openapi è l'unico intermediario disponibile." });
        return json({ intermediario: "openapi" });
      }
      if (azione === "chiave") {
        const token = typeof corpo.chiave === "string" ? corpo.chiave.trim() : "";
        if (!token || token.length > 2000 || /\s/.test(token)) return json({ error: "La chiave non ha un formato valido." }, 400);
        const { error } = await salvaSegreto(admin, kToken(quale), token, io);
        if (error) { console.error("chiave SDI non salvata", error.message); return json({ error: "Chiave non salvata." }, 503); }
        return json({ salvata: true });
      }
      if (azione === "registra_azienda" || (azione === "prova" && chiE === "openapi")) {
        if (chiE !== "openapi") return json({ error: "La registrazione dell'azienda serve solo con Openapi." }, 400);
        const amb = await ambienteAttivo(admin);
        const fiscale = await partitaIvaAzienda(admin);
        if (azione === "registra_azienda") {
          const nome = String(corpo.denominazione ?? "").trim().slice(0, 200);
          const email = String(corpo.email ?? "").trim();
          if (!nome || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "Servono denominazione ed email dell'azienda (Impostazioni › Dati azienda)." }, 400);
          const r = await openapi(admin, amb, "/business_registry_configurations", { method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ fiscal_id: fiscale, name: nome, email, apply_signature: corpo.firma === true, apply_legal_storage: corpo.conservazione === true }) });
          if (!r.ok) return json({ error: motivoOpenapi(r) }, 502);
        }
        const r = await openapi(admin, amb, `/business_registry_configurations/${fiscale}`);
        if (r.status !== 404 && !r.ok) return json({ ok: false, error: `${motivoOpenapi(r)} Ambiente attivo: ${amb === "prova" ? "di prova (test.sdi.openapi.it)" : "vero (sdi.openapi.it)"}.` }, r.status === 401 || r.status === 403 ? 200 : 502);
        const d = r.status === 404 ? null : (r.dati?.data ?? {});
        return json({ ambiente: amb, partita_iva: fiscale, registrata: Boolean(d), pec: d?.email ?? null, scaduta: false, scadenza: null,
          descrizione: d ? `Azienda registrata presso Openapi${d.apply_signature ? ", con firma" : ", senza firma"}${d.apply_legal_storage ? ", con conservazione a norma" : ", senza conservazione a norma"}` : "La chiave funziona; l'azienda è ancora da registrare presso Openapi" });
      }
      if (azione === "simula_ricevuta") {
        // Solo in prova: Openapi fa arrivare la fattura finta di un fornitore, per collaudare la ricezione prima di cambiare il codice destinatario.
        const amb = await ambienteAttivo(admin);
        if (amb !== "prova") return json({ error: "La fattura finta di un fornitore si può far arrivare solo nell'ambiente di prova." }, 400);
        const fiscale = await partitaIvaAzienda(admin);
        const numero = `PROVA-${String(Date.now()).slice(-7)}`;
        const sede = { indirizzo: "Via di Prova 1", cap: "20145", comune: "Milano", provincia: "MI", nazione: "IT" };
        const fattura = {
          fattura_elettronica_header: {
            dati_trasmissione: { codice_destinatario: "JKKZDGR" },
            cedente_prestatore: { dati_anagrafici: { id_fiscale_iva: { id_paese: "IT", id_codice: "12345678901" }, anagrafica: { denominazione: "FORNITORE DI PROVA SRL" }, regime_fiscale: "RF01" }, sede },
            cessionario_committente: { dati_anagrafici: { id_fiscale_iva: { id_paese: "IT", id_codice: fiscale }, anagrafica: { denominazione: "Destinatario di prova" } }, sede },
          },
          fattura_elettronica_body: [{
            dati_generali: { dati_generali_documento: { tipo_documento: "TD01", divisa: "EUR", data: new Date().toISOString().slice(0, 10), numero } },
            dati_beni_servizi: {
              dettaglio_linee: [{ numero_linea: 1, descrizione: "Riga di prova per il collaudo della ricezione", prezzo_unitario: "10.00", prezzo_totale: "10.00", aliquota_iva: "22.00" }],
              dati_riepilogo: [{ aliquota_iva: "22.00", imponibile_importo: "10.00", imposta: "2.20" }],
            },
          }],
        };
        // Openapi chiede di dire quale servizio simulare («supplier-invoice»): la documentazione non spiega dove metterlo, quindi si provano le forme possibili.
        const chiedi = (percorso: string, corpo: Record<string, unknown>) => openapi(admin, amb, percorso, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
        const tentativi: [string, Record<string, unknown>][] = [
          ["/simulate?services=supplier-invoice", { services: "supplier-invoice", fiscal_id: fiscale, ...fattura }],
          ["/simulate", { services: ["supplier-invoice"], fiscal_id: fiscale, ...fattura }],
          ["/simulate", { services: "supplier-invoice", fiscal_id: fiscale, payload: fattura }],
        ];
        let r = await chiedi(...tentativi[0]);
        const motivi = [motivoOpenapi(r)];
        for (let i = 1; i < tentativi.length && !r.ok; i++) { r = await chiedi(...tentativi[i]); motivi.push(motivoOpenapi(r)); }
        if (!r.ok) return json({ error: [...new Set(motivi)].join(" / ") }, 502);
        return json({ richiesta: true, numero });
      }
      if (azione === "credenziali") {
        return json({ ok: false, error: "Openapi è l'unico intermediario disponibile: inserisci la chiave in Impostazioni › Servizi." });
      }
      if (azione === "ambiente") {
        const { error } = await salvaSegreto(admin, CHIAVE_AMBIENTE, quale, io);
        if (error) return json({ error: "Ambiente non salvato." }, 503);
        return json({ ambiente: quale });
      }
      const ambiente = await ambienteAttivo(admin);
      const s = await accesso(admin, ambiente, io);
      const r = await richiesta(`${AUTH[ambiente]}/auth/userInfo`, { headers: { Accept: "application/json", Authorization: `Bearer ${s.access}` } });
      if (r.status !== 200 || !r.dati) return json({ error: `Accesso riuscito, ma Aruba non restituisce i dati dell'utenza (errore ${r.status}).` }, 502);
      return json({ ambiente, partita_iva: r.dati.vatCode ?? null, descrizione: r.dati.userDescription ?? null, pec: r.dati.pec ?? null,
        scaduta: Boolean(r.dati.accountStatus?.expired), scadenza: r.dati.accountStatus?.expirationDate ?? null });
    }

    if (azione === "invia") {
      if (!(await puo("write"))) return json({ error: "Non hai il permesso di inviare le fatture." }, 403);
      const xml = typeof corpo.xml === "string" ? corpo.xml : "";
      const nomeFile = String(corpo.nome_file ?? "").trim().slice(0, 80);
      const documentoId = typeof corpo.documento_id === "string" ? corpo.documento_id : null;
      const autofatturaId = typeof corpo.autofattura_id === "string" ? corpo.autofattura_id : null;
      if (Boolean(documentoId) === Boolean(autofatturaId)) return json({ error: "Va indicato il documento da inviare." }, 400);
      const trasmittente = /<IdTrasmittente>[\s\S]*?<\/IdTrasmittente>/;
      if (!xml.includes("FatturaElettronica") || !trasmittente.test(xml) || new TextEncoder().encode(xml).length > 5_000_000 || !/^[\w.-]+\.xml$/i.test(nomeFile)) return json({ error: "File della fattura non valido." }, 400);
      if (documentoId) {
        const { data: doc } = await admin.from("gest_documenti").select("tipo, stato").eq("id", documentoId).maybeSingle();
        // una bozza si può inviare solo all'ambiente di prova, per collaudare il collegamento senza darle un numero
        const bozzaInProva = doc?.stato === "bozza" && (await ambienteAttivo(admin)) === "prova";
        if (!doc || !["fattura", "nota_credito"].includes(doc.tipo) || (doc.stato !== "confermato" && !bozzaInProva)) return json({ error: "Si inviano solo fatture e note di credito confermate (le bozze solo all'ambiente di prova)." }, 400);
      } else {
        const { data: af } = await admin.from("gest_autofatture").select("id").eq("id", autofatturaId).maybeSingle();
        if (!af) return json({ error: "Autofattura non trovata." }, 400);
      }
      const ambiente = await ambienteAttivo(admin);
      if (!(await pronto(ambiente))) return json({ error: mancano(chiE, ambiente) }, 400);
      // in produzione lo stesso documento non parte due volte, a meno che il primo invio sia stato scartato o non sia partito
      if (ambiente === "produzione") {
        let q = admin.from("gest_sdi_invii").select("id, stato").eq("ambiente", "produzione").not("stato", "in", "(scartata,errore)");
        q = documentoId ? q.eq("documento_id", documentoId) : q.eq("autofattura_id", autofatturaId);
        const { data: gia, error } = await q.limit(1);
        if (error) return json({ error: "Il registro degli invii non è ancora attivo (va applicata la migrazione)." }, 503);
        if (gia && gia.length > 0) return json({ error: "Questo documento è già stato inviato allo SDI." }, 409);
      }
      let esito: { ok: boolean; nome: string | null; messaggio: string | null };
      try {
        if (chiE === "openapi") {
          const r = await openapi(admin, ambiente, "/invoices", { method: "POST", headers: { "Content-Type": "application/xml" }, body: xml });
          const uuid = r.ok ? String(r.dati?.data?.uuid ?? "") : "";
          esito = { ok: Boolean(uuid), nome: uuid || null, messaggio: uuid ? null : motivoOpenapi(r) };
        } else {
          // con la firma automatica di Aruba il trasmittente nel file deve essere Aruba PEC
          const daInviare = xml.replace(trasmittente, `<IdTrasmittente><IdPaese>IT</IdPaese><IdCodice>${TRASMITTENTE_ARUBA}</IdCodice></IdTrasmittente>`);
          const r = await aruba(admin, ambiente, io, "/services/invoice/upload", { method: "POST", headers: { "Content-Type": "application/json;charset=UTF-8" }, body: JSON.stringify({ dataFile: b64Testo(daInviare) }) });
          const codice = String(r.dati?.errorCode ?? "");
          const ok = r.status === 200 && codice === "0000" && Boolean(r.dati?.uploadFileName);
          esito = { ok, nome: ok ? String(r.dati.uploadFileName) : null,
            messaggio: ok ? null : [ERRORI_INVIO[codice], pulito(r.dati?.errorDescription)].filter(Boolean).join(" — ") || `Aruba ha risposto con errore ${r.status}.` };
        }
      } catch (e) {
        if (!(e instanceof Errore)) throw e;
        esito = { ok: false, nome: null, messaggio: e.message };
      }
      const riga = { ambiente, documento_id: documentoId, autofattura_id: autofatturaId, nome_file: nomeFile, inviata_da: io,
        uuid_esterno: esito.nome, stato: esito.ok ? "inviata" : "errore", messaggio: esito.messaggio };
      const { data: salvata, error: erroreRiga } = await admin.from("gest_sdi_invii").insert(riga).select("*").single();
      if (erroreRiga) { console.error("invio SDI non registrato", erroreRiga.message); return json({ error: esito.ok ? "Fattura inviata ma non registrata nel Gestionale: avvisa chi segue il programma." : esito.messaggio }, 500); }
      return json({ invio: salvata }, esito.ok ? 200 : 502);
    }

    if (azione === "aggiorna") {
      if (!(await puo("read"))) return json({ error: "Non hai accesso al Gestionale." }, 403);
      const { data: invio } = await admin.from("gest_sdi_invii").select("*").eq("id", String(corpo.invio_id ?? "")).maybeSingle();
      if (!invio) return json({ error: "Invio non trovato." }, 404);
      if (!invio.uuid_esterno) return json({ invio });
      let stato: "inviata" | "consegnata" | "mancata_consegna" | "scartata" | "errore";
      let notifiche: { tipo: string; messaggio: string; data: string | null; file: string | null }[];
      if (intermediarioDellInvio(invio.uuid_esterno) === "openapi") {
        const r = await openapi(admin, invio.ambiente, `/invoices_notifications/${encodeURIComponent(invio.uuid_esterno)}`);
        if (!r.ok && r.status !== 404) return json({ error: motivoOpenapi(r) }, 502);
        const elenco: any[] = Array.isArray(r.dati?.data) ? r.dati.data : Array.isArray(r.dati) ? r.dati : [];
        notifiche = elenco.map((n) => ({ tipo: String(n.type ?? "").toUpperCase(), messaggio: pulito(n.message), data: n.created_at ?? null, file: n.file_name ?? null }));
        stato = statoDaNotifiche(notifiche.map((n) => n.tipo));
      } else {
        const r = await aruba(admin, invio.ambiente, io, `/services/invoice/out/getByFilename?${new URLSearchParams({ filename: invio.uuid_esterno, includeFile: "false", includePdf: "false" })}`);
        if (r.status === 404) return json({ invio });
        if (r.status !== 200 || !r.dati) return json({ error: `Aruba non restituisce lo stato (errore ${r.status}).` }, 502);
        const fatture: any[] = Array.isArray(r.dati.invoices) ? r.dati.invoices : [];
        if (fatture.length === 0) return json({ invio });
        const stati = fatture.map((f) => statoDaAruba(f.status));
        stato = (["scartata", "errore", "mancata_consegna", "inviata", "consegnata"] as const).find((x) => stati.includes(x))!;
        notifiche = fatture.map((f) => ({ tipo: String(f.status ?? ""), messaggio: pulito(f.statusDescription), data: r.dati.lastUpdate ?? null, file: r.dati.idSdi ? `SDI ${r.dati.idSdi}` : null }));
      }
      const negativo = stato === "scartata" || stato === "errore";
      const { data: nuova, error } = await admin.from("gest_sdi_invii")
        .update({ stato, notifiche, messaggio: negativo ? notifiche.map((n) => [n.tipo, n.messaggio].filter(Boolean).join(": ")).join(" · ") || null : null, aggiornata_il: new Date().toISOString() })
        .eq("id", invio.id).select("*").single();
      if (error) return json({ error: "Stato non aggiornato." }, 500);
      return json({ invio: nuova });
    }

    if (azione === "ricevute_elenco" || azione === "ricevute_file") {
      // Le fatture dei fornitori arrivate tramite lo SDI. Prima l'elenco (una pagina), poi i file che mancano all'archivio, pochi alla volta: Aruba limita le ricerche a 12 al minuto.
      if (!(await puo("write"))) return json({ error: "Non hai il permesso di scaricare le fatture ricevute." }, 403);
      const ambiente = await ambienteAttivo(admin);
      if (!(await pronto(ambiente))) return json({ error: mancano(chiE, ambiente) }, 400);
      if (azione === "ricevute_elenco") {
        const fiscale = partitaIvaSdi(corpo.partita_iva);
        const dal = String(corpo.dal ?? "");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dal)) return json({ error: "Data non valida." }, 400);
        const pagina = Math.max(1, Math.min(500, Number(corpo.pagina) || 1));
        const e = await elencoRicevute(admin, chiE, ambiente, io, fiscale, dal, pagina);
        const voci = e.voci; const r = { dati: e.dati };
        return json({ ambiente, pagina, ultima: r.dati.last !== false, totale: Number(r.dati.totalElements) || voci.length, voci });
      }
      const nomi = (Array.isArray(corpo.nomi) ? corpo.nomi : []).map(String).filter((n) => /^[\w.-]{5,120}$/.test(n)).slice(0, 8);
      const file: { nome: string; base64: string }[] = []; const falliti: string[] = [];
      for (const nome of nomi) {
        const base64 = await fileRicevuta(admin, chiE, ambiente, io, nome);
        if (base64) file.push({ nome, base64 }); else falliti.push(nome);
      }
      // Anche le fatture scaricate a mano restano «in arrivo» sul server: è da lì che il Gestionale sa che vengono dallo SDI
      // e le registra come fatture fornitori. Se il file c'è già non si tocca.
      if (file.length > 0) {
        const { error } = await admin.from("gest_sdi_ricevute").upsert(file.map((f) => ({ ambiente, nome_file: f.nome, contenuto: f.base64 })), { onConflict: "ambiente,nome_file", ignoreDuplicates: true });
        if (error) console.error("fatture ricevute non annotate", error.message);
      }
      return json({ ambiente, file, falliti });
    }

    return json({ error: "Azione non prevista." }, 400);
  } catch (e) {
    if (e instanceof ErroreConfigurazioneSdi) return json(esitoConfigurazioneSdi(e));
    // Un rifiuto delle credenziali è un esito previsto, non un guasto del server.
    // Il client mostra il motivo senza considerare il collegamento riuscito.
    if (e instanceof Errore && e.codice === "aruba_accesso_rifiutato") return json({ ok: false, codice: e.codice, error: e.message });
    if (e instanceof Errore) return json({ error: e.message }, e.status);
    console.error("gestionale-sdi", e instanceof Error ? e.message : String(e));
    return json({ error: "Errore imprevisto." }, 500);
  }
});
