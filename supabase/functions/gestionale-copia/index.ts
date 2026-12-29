// Gestionale — copia notturna di tutto il database in uno spazio esterno compatibile S3 (Cloudflare R2, Backblaze B2…).
// Legge le tabelle a pezzi col ruolo di servizio, comprime e cifra ogni pezzo con la parola del titolare, lo deposita, e alla fine
// scrive l'indice e toglie le copie più vecchie della regola (30 giornaliere + la prima di ognuno degli ultimi 12 mesi).
// Indirizzo, chiavi dello spazio e parola stanno cifrati in gest_segreti: non tornano mai al browser e non finiscono nei log.
// Azioni: stato (chi legge il Gestionale); salva, prova, attiva, adesso, avanza (solo amministratore).
// Più il giro automatico, chiamato dal database ogni minuto con una parola d'ordine: porta avanti la copia in corso, e alle 2 di notte ne apre una nuova.
// Ogni chiamata fa un giro corto e risponde: niente lavoro in sottofondo.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";
import { cartellaDelGiorno, chiaveDaParola, daTogliere, impronta, NOME_INDICE, nomeParte, nuovoSale, RADICE, righePerPezzo, sigilla } from "./formato.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
// deno-lint-ignore no-explicit-any
type Db = any;

// --- segreti (stessa cifratura delle altre funzioni del Gestionale) ---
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

const K = { indirizzo: "copia_s3_indirizzo", bucket: "copia_s3_bucket", regione: "copia_s3_regione", id: "copia_s3_chiave_id", segreta: "copia_s3_chiave_segreta", parola: "copia_parola" } as const;

// --- spazio esterno ---
type Spazio = { s3: AwsClient; base: string };
async function spazio(admin: Db): Promise<Spazio | null> {
  const [indirizzo, bucket, regione, id, segreta] = await Promise.all([K.indirizzo, K.bucket, K.regione, K.id, K.segreta].map((k) => segreto(admin, k)));
  if (!indirizzo || !bucket || !id || !segreta) return null;
  return { s3: new AwsClient({ accessKeyId: id, secretAccessKey: segreta, service: "s3", region: regione || "auto" }), base: `${indirizzo.replace(/\/+$/, "")}/${bucket}` };
}
const percorso = (chiave: string) => chiave.split("/").map(encodeURIComponent).join("/");
async function deposita(sp: Spazio, chiave: string, byte: Uint8Array): Promise<void> {
  const r = await sp.s3.fetch(`${sp.base}/${percorso(chiave)}`, { method: "PUT", body: byte as unknown as BodyInit, headers: { "Content-Type": "application/octet-stream" } });
  if (!r.ok) { await r.body?.cancel(); throw new Error(`Lo spazio esterno ha rifiutato il file (${r.status}).`); }
  await r.body?.cancel();
}
async function togli(sp: Spazio, chiave: string): Promise<void> {
  const r = await sp.s3.fetch(`${sp.base}/${percorso(chiave)}`, { method: "DELETE" });
  await r.body?.cancel();
  if (!r.ok && r.status !== 404) throw new Error(`Lo spazio esterno non ha tolto il file (${r.status}).`);
}
const dentro = (xml: string, etichetta: string) => [...xml.matchAll(new RegExp(`<${etichetta}>([^<]*)</${etichetta}>`, "g"))].map((m) => m[1].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'"));
/** Elenco di ciò che sta sotto un prefisso: i file (`chiavi`) oppure, col separatore, le sottocartelle (`cartelle`). */
async function elenca(sp: Spazio, prefisso: string, cartelle: boolean): Promise<string[]> {
  const trovati: string[] = [];
  let seguito: string | null = null;
  for (let giro = 0; giro < 50; giro++) {
    const q = new URLSearchParams({ "list-type": "2", prefix: prefisso });
    if (cartelle) q.set("delimiter", "/");
    if (seguito) q.set("continuation-token", seguito);
    const r = await sp.s3.fetch(`${sp.base}?${q}`);
    const xml = await r.text();
    if (!r.ok) throw new Error(`Lo spazio esterno non ha dato l'elenco (${r.status}).`);
    trovati.push(...(cartelle ? dentro(xml, "Prefix").filter((p) => p !== prefisso) : dentro(xml, "Key")));
    seguito = dentro(xml, "NextContinuationToken")[0] ?? null;
    if (!seguito) break;
  }
  return trovati;
}

// --- la copia ---
type Parte = { tabella: string; n: number; righe: number; byte: number; impronta: string };
type Avanzamento = { sale: string; tabelle: { nome: string; passo: number }[]; i: number; da: number; n: number; parti: Parte[]; occupato_fino?: number };
const oggiRoma = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome", dateStyle: "short" }).format(new Date());
// Ogni chiamata fa UN giro corto e risponde: niente lavoro lasciato «in sottofondo» (la piattaforma può fermarlo senza dire niente).
// Un giro si ferma quando ha usato circa un secondo di calcolo o venti di orologio; il resto lo fa la chiamata dopo
// (il pianificatore ogni minuto, oppure la pagina aperta ogni pochi secondi).
const CALCOLO_PER_GIRO = 900;
const OROLOGIO_PER_GIRO = 20_000;
const PRENOTAZIONE = 45_000;

async function chiudiConErrore(admin: Db, id: number, messaggio: string) {
  await admin.from("gest_copie_notturne").update({ stato: "errore", errore: messaggio.slice(0, 500), finita_il: new Date().toISOString(), aggiornata_il: new Date().toISOString(), avanzamento: null }).eq("id", id);
}

/** Fa avanzare la copia `id` di un giro. "finita" (bene o male), "continua" (serve un altro giro), "occupata" (ci sta lavorando un'altra chiamata). */
async function avanza(admin: Db, id: number): Promise<"finita" | "continua" | "occupata"> {
  const inizio = Date.now();
  const { data: riga } = await admin.from("gest_copie_notturne").select("*").eq("id", id).maybeSingle();
  if (!riga || riga.stato !== "in_corso") return "finita";
  const av = riga.avanzamento as Avanzamento;
  if ((av.occupato_fino ?? 0) > Date.now()) return "occupata";
  // prenotazione: passa solo chi trova la riga com'era quando l'ha letta
  let segno = riga.aggiornata_il as string;
  const salva = async (campi: Record<string, unknown>): Promise<boolean> => {
    const adesso = new Date().toISOString();
    const { data } = await admin.from("gest_copie_notturne").update({ ...campi, aggiornata_il: adesso }).eq("id", id).eq("stato", "in_corso").eq("aggiornata_il", segno).select("aggiornata_il");
    if (!data || data.length === 0) return false;
    segno = data[0].aggiornata_il;
    return true;
  };
  av.occupato_fino = Date.now() + PRENOTAZIONE;
  if (!(await salva({ avanzamento: av }))) return "occupata";
  try {
    let calcolo = 0;
    const misura = async <T>(lavoro: () => Promise<T>): Promise<T> => { const t = performance.now(); try { return await lavoro(); } finally { calcolo += performance.now() - t; } };
    const sp = await spazio(admin);
    const parola = await segreto(admin, K.parola);
    if (!sp || !parola) throw new Error("Spazio esterno o parola della copia non configurati.");
    const sale = daB64(av.sale);
    const chiave = await misura(() => chiaveDaParola(parola, sale));
    const cartella = riga.cartella as string;
    let righe = Number(riga.righe), byte = Number(riga.byte);

    let fatte = 0; // un giro deposita sempre almeno un file, altrimenti non si andrebbe mai avanti
    while (av.i < av.tabelle.length) {
      if (fatte > 0 && (calcolo > CALCOLO_PER_GIRO || Date.now() - inizio > OROLOGIO_PER_GIRO)) {
        av.occupato_fino = 0;
        await salva({ avanzamento: av, righe, byte, parti: av.parti.length, tabelle: av.i });
        return "continua";
      }
      const t = av.tabelle[av.i];
      const { data, error } = await admin.rpc("gest_copia_leggi", { _tabella: t.nome, _da: av.da, _quante: t.passo });
      if (error) throw new Error(`Lettura di ${t.nome} non riuscita: ${error.message}`);
      // il database manda testo, una riga JSON per linea: non si rilegge come numeri, si deposita com'è
      const testo = typeof data === "string" ? data : "";
      let lette = 0;
      if (testo) { lette = 1; for (let k = testo.indexOf("\n"); k !== -1; k = testo.indexOf("\n", k + 1)) lette += 1; }
      if (lette > 0) {
        const { file, improntaChiaro } = await misura(async () => {
          const chiaro = new TextEncoder().encode(testo + "\n");
          return { file: await sigilla(chiave, sale, chiaro), improntaChiaro: await impronta(chiaro) };
        });
        await deposita(sp, `${cartella}/${nomeParte(t.nome, av.n)}`, file);
        av.parti.push({ tabella: t.nome, n: av.n, righe: lette, byte: file.length, impronta: improntaChiaro });
        righe += lette; byte += file.length;
        av.da += lette; av.n += 1; fatte += 1;
      }
      if (lette < t.passo) { av.i += 1; av.da = 0; av.n = 0; }
      // dopo ogni file si scrive a che punto si è: se la chiamata viene interrotta si riparte da qui
      av.occupato_fino = Date.now() + PRENOTAZIONE;
      if (lette > 0 && !(await salva({ avanzamento: av, righe, byte, parti: av.parti.length, tabelle: av.i }))) return "occupata";
    }

    // indice: che cosa c'è nella copia, per controllarla e ricaricarla
    const perTabella: Record<string, number> = {};
    for (const t of av.tabelle) perTabella[t.nome] = 0;
    for (const p of av.parti) perTabella[p.tabella] += p.righe;
    const indice = { formato: "tecnofra-copia-notturna", versione: 1, giorno: riga.giorno, creata_il: new Date().toISOString(), tabelle: perTabella, parti: av.parti };
    const fileIndice = await sigilla(chiave, sale, new TextEncoder().encode(JSON.stringify(indice)));
    await deposita(sp, `${cartella}/${NOME_INDICE}`, fileIndice);
    byte += fileIndice.length;

    // conservazione: si tolgono solo le copie fuori regola, e solo dopo che quella di oggi è completa
    let tolte = 0; let avviso: string | null = null;
    try {
      const giorni = (await elenca(sp, `${RADICE}/`, true)).map((p) => p.slice(RADICE.length + 1).replace(/\/$/, ""));
      // conta come copia solo una cartella con l'indice: una copia rimasta a metà non deve prendere il posto di una buona
      const complete: string[] = [], aMeta: string[] = [];
      for (const g of giorni) ((await elenca(sp, `${cartellaDelGiorno(g)}/${NOME_INDICE}`, false)).length > 0 ? complete : aMeta).push(g);
      const settimanaFa = new Date(`${riga.giorno}T00:00:00Z`); settimanaFa.setUTCDate(settimanaFa.getUTCDate() - 7);
      const vecchieAMeta = aMeta.filter((g) => /^\d{4}-\d{2}-\d{2}$/.test(g) && g < settimanaFa.toISOString().slice(0, 10));
      for (const g of [...daTogliere(complete, riga.giorno), ...vecchieAMeta]) {
        for (const k of await elenca(sp, `${cartellaDelGiorno(g)}/`, false)) await togli(sp, k);
        tolte += 1;
      }
      // le copie fatte a mano in più nello stesso giorno stanno a parte e si tengono 30 giorni
      const limite = new Date(`${riga.giorno}T00:00:00Z`); limite.setUTCDate(limite.getUTCDate() - 30);
      for (const p of await elenca(sp, `${RADICE}-extra/`, true)) {
        const data = /\/(\d{4}-\d{2}-\d{2})-\d+\/$/.exec(p)?.[1];
        if (!data || data >= limite.toISOString().slice(0, 10)) continue;
        for (const k of await elenca(sp, p, false)) await togli(sp, k);
        tolte += 1;
      }
    } catch (e) { avviso = `Copia fatta; pulizia delle copie vecchie non riuscita: ${e instanceof Error ? e.message : "errore"}`; }

    await admin.from("gest_copie_notturne").update({
      stato: "ok", finita_il: new Date().toISOString(), aggiornata_il: new Date().toISOString(), avanzamento: null,
      tabelle: av.tabelle.length, righe, byte, parti: av.parti.length + 1, tolte, errore: avviso,
    }).eq("id", id);
    return "finita";
  } catch (e) {
    await chiudiConErrore(admin, id, e instanceof Error ? e.message : "Errore non previsto.");
    return "finita";
  }
}

/** La copia rimasta in corso, se c'è. Una copia ferma da più di mezz'ora si chiude come non riuscita. */
async function copiaInCorso(admin: Db): Promise<number | null> {
  const { data } = await admin.from("gest_copie_notturne").select("id, aggiornata_il").eq("stato", "in_corso").order("id", { ascending: false }).limit(1);
  if (!data || data.length === 0) return null;
  if (Date.now() - new Date(data[0].aggiornata_il).getTime() > 30 * 60_000) {
    await chiudiConErrore(admin, data[0].id, "Copia interrotta: non è più andata avanti.");
    return null;
  }
  return data[0].id;
}

/** Apre una copia nuova (o riprende quella in corso). Una sola per volta. */
async function apriCopia(admin: Db, origine: "automatica" | "manuale"): Promise<{ id: number } | { error: string }> {
  if ((await copiaInCorso(admin)) !== null) return { error: "Una copia è già in corso." };
  const { data: elenco, error } = await admin.rpc("gest_copia_elenco_tabelle");
  if (error || !elenco?.length) return { error: "Elenco delle tabelle non disponibile." };
  const giorno = oggiRoma();
  // una copia a mano nello stesso giorno di un'altra va in una cartella sua, così non si mescolano i pezzi
  const { count } = await admin.from("gest_copie_notturne").select("id", { count: "exact", head: true }).eq("giorno", giorno);
  const cartella = (count ?? 0) === 0 ? cartellaDelGiorno(giorno) : `${RADICE}-extra/${giorno}-${String((count ?? 0) + 1).padStart(2, "0")}`;
  // (un secondo tentativo nello stesso giorno non riscrive mai sopra i file del primo)
  const avanzamento: Avanzamento = {
    sale: b64(nuovoSale()), i: 0, da: 0, n: 0, parti: [],
    tabelle: (elenco as { nome: string; righe_stimate: number; byte_totali: number }[]).map((t) => ({ nome: t.nome, passo: righePerPezzo(Number(t.righe_stimate), Number(t.byte_totali)) })),
  };
  const { data: nuova, error: e2 } = await admin.from("gest_copie_notturne").insert({ giorno, origine, cartella, avanzamento }).select("id").single();
  if (e2 || !nuova) return { error: "Copia non avviata." };
  return { id: nuova.id };
}

const SOLO_ASCII = /^[\x21-\x7e]+$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader) return json({ error: "Accesso mancante." }, 401);
    const admin: Db = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const corpo = await req.json().catch(() => ({})) as Record<string, unknown>;

    const parolaOrdine = req.headers.get("x-gest-copia-parola");
    if (parolaOrdine !== null) {
      // chiamata del pianificatore (o della funzione stessa per proseguire): vale solo con la parola d'ordine giusta
      const { data: c } = await admin.from("gest_copia_automatica").select("parola, attivo").maybeSingle();
      if (!c?.parola || parolaOrdine.length < 32 || parolaOrdine !== c.parola) return json({ error: "Accesso non valido." }, 401);
      // prima si porta avanti la copia rimasta in corso (anche una avviata a mano); se non ce n'è e il database dice che è ora, se ne apre una
      const aperta = await copiaInCorso(admin);
      if (aperta !== null) return json({ copia: aperta, esito: await avanza(admin, aperta) });
      if (corpo.avvia !== true) return json({ niente: true });
      if (!c.attivo) return json({ spento: true });
      const nuova = await apriCopia(admin, "automatica");
      if ("error" in nuova) return json(nuova);
      return json({ copia: nuova.id, esito: await avanza(admin, nuova.id) });
    }

    const utente = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authHeader } } });
    const { data: chi, error: erroreChi } = await utente.auth.getUser();
    if (erroreChi || !chi?.user) return json({ error: "Accesso non valido." }, 401);
    const io = chi.user.id;
    const azione = String(corpo.azione ?? "stato");
    const eAdmin = async () => { const { data } = await admin.from("user_roles").select("role").eq("user_id", io).eq("role", "admin").limit(1); return Boolean(data && data.length > 0); };

    const stato = async () => {
      const [indirizzo, bucket, regione, id, segreta, parola] = await Promise.all([K.indirizzo, K.bucket, K.regione, K.id, K.segreta, K.parola].map((k) => segreto(admin, k)));
      const { data: c } = await admin.from("gest_copia_automatica").select("attivo").maybeSingle();
      const { data: ultime } = await admin.from("gest_copie_notturne").select("id, giorno, origine, stato, avviata_il, finita_il, tabelle, righe, byte, parti, tolte, errore").order("id", { ascending: false }).limit(15);
      return {
        indirizzo: indirizzo ?? "", bucket: bucket ?? "", regione: regione ?? "auto",
        chiave_presente: Boolean(id && segreta), parola_presente: Boolean(parola),
        pronta: Boolean(indirizzo && bucket && id && segreta && parola),
        attiva: Boolean(c?.attivo), ultime: ultime ?? [],
      };
    };

    if (azione === "stato") {
      const { data: puo } = await utente.rpc("has_permission", { _user_id: io, _page: "gestionale", _required: "read" });
      if (puo !== true) return json({ error: "Non hai accesso al Gestionale." }, 403);
      return json(await stato());
    }
    if (!(await eAdmin())) return json({ error: "La copia notturna la configura solo l'amministratore." }, 403);

    if (azione === "salva") {
      const testo = (v: unknown) => (typeof v === "string" ? v.trim() : "");
      const indirizzo = testo(corpo.indirizzo).replace(/\/+$/, ""), bucket = testo(corpo.bucket), regione = testo(corpo.regione) || "auto";
      const id = testo(corpo.chiave_id), segreta = testo(corpo.chiave_segreta);
      const parola = typeof corpo.parola === "string" ? corpo.parola : "";
      if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(indirizzo)) return json({ error: "L'indirizzo dello spazio deve cominciare con https:// e non avere altro dopo il nome (niente cartelle)." }, 400);
      if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) return json({ error: "Nome del contenitore (bucket) non valido." }, 400);
      if (!/^[a-z0-9-]{1,40}$/i.test(regione)) return json({ error: "Regione non valida." }, 400);
      if ((id || segreta) && (!SOLO_ASCII.test(id) || !SOLO_ASCII.test(segreta) || id.length > 200 || segreta.length > 400)) return json({ error: "Servono tutte e due le chiavi dello spazio, senza spazi." }, 400);
      if (parola && (parola.length < 12 || parola.length > 200)) return json({ error: "La parola della copia deve avere almeno 12 caratteri." }, 400);
      if (parola && (await segreto(admin, K.parola)) && corpo.cambia_parola !== true) return json({ error: "Una parola c'è già: per cambiarla va confermato. Le copie già fatte si aprono solo con la parola di prima." }, 409);
      const scritture = [salvaSegreto(admin, K.indirizzo, indirizzo, io), salvaSegreto(admin, K.bucket, bucket, io), salvaSegreto(admin, K.regione, regione, io)];
      if (id && segreta) scritture.push(salvaSegreto(admin, K.id, id, io), salvaSegreto(admin, K.segreta, segreta, io));
      if (parola) scritture.push(salvaSegreto(admin, K.parola, parola, io));
      if ((await Promise.all(scritture)).some((r) => r.error)) return json({ error: "Impostazioni non salvate." }, 503);
      return json(await stato());
    }

    if (azione === "prova") {
      const sp = await spazio(admin);
      if (!sp) return json({ ok: false, error: "Mancano indirizzo, contenitore o chiavi dello spazio." });
      if (!(await segreto(admin, K.parola))) return json({ ok: false, error: "Manca la parola della copia." });
      try {
        const chiave = `prova/collegamento-${Date.now()}.txt`;
        await deposita(sp, chiave, new TextEncoder().encode("Prova di collegamento della copia notturna."));
        await elenca(sp, "prova/", false);
        await togli(sp, chiave);
        return json({ ok: true });
      } catch (e) { return json({ ok: false, error: e instanceof Error ? e.message : "Collegamento non riuscito." }); }
    }

    if (azione === "attiva") {
      const accesa = corpo.attiva === true;
      if (accesa && !(await stato()).pronta) return json({ error: "Prima vanno salvati lo spazio, le chiavi e la parola." }, 400);
      const { error } = await admin.from("gest_copia_automatica").update({ attivo: accesa }).eq("id", true);
      if (error) return json({ error: "Non modificata." }, 503);
      return json(await stato());
    }

    if (azione === "adesso") {
      if (!(await stato()).pronta) return json({ error: "Prima vanno salvati lo spazio, le chiavi e la parola." }, 400);
      const aperta = await apriCopia(admin, "manuale");
      if ("error" in aperta) return json(aperta, 409);
      await avanza(admin, aperta.id);
      return json({ avviata: aperta.id, ...(await stato()) });
    }

    if (azione === "avanza") {
      // la pagina aperta porta avanti la copia in corso, un giro per chiamata
      const aperta = await copiaInCorso(admin);
      if (aperta !== null) await avanza(admin, aperta);
      return json(await stato());
    }

    return json({ error: "Azione non riconosciuta." }, 400);
  } catch (e) {
    console.error("gestionale-copia", e instanceof Error ? e.message : "errore");
    return json({ error: "Errore non previsto." }, 500);
  }
});
