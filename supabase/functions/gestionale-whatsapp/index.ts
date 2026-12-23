// Gestionale — invio diretto dei documenti su WhatsApp, dal numero dell'azienda, senza aprire WhatsApp.
// Il numero +39 081 759 4411 resta sull'app WhatsApp Business del telefono ed è collegato in «coexistence» alla
// piattaforma WhatsApp tramite Telnyx: questa funzione chiama Telnyx, che consegna il messaggio col PDF allegato.
// Due modi, secondo le regole di WhatsApp:
//   - col MODELLO approvato da Meta (se ne è stato indicato uno in Impostazioni): arriva sempre, anche a chi non
//     ha mai scritto all'azienda; il PDF è l'intestazione del modello, il testo è quello approvato;
//   - senza modello: messaggio libero col PDF e la didascalia; arriva solo se il cliente ha scritto all'azienda
//     nelle ultime 24 ore (altrimenti WhatsApp lo scarta: lo si vede con «esito»).
// La chiave di Telnyx sta cifrata in gest_segreti («telnyx_chiave»), inserita dall'amministratore in
// Impostazioni › Servizi: non torna al browser e non va nei log.
// Azioni — con accesso al Gestionale: stato, invia, esito. Solo amministratore: servizio_chiave, servizio_modello.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const TELNYX = "https://api.telnyx.com/v2";
const CHIAVE_TELNYX = "telnyx_chiave";
const IMPOSTAZIONE = "whatsapp_diretto";
/** Il numero dell'azienda, quello collegato a Telnyx. */
const MITTENTE = Deno.env.get("GESTIONALE_WHATSAPP_NUMERO") ?? "+390817594411";
const BUCKET = "gest-documenti";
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

class Errore extends Error { constructor(msg: string, public status = 502) { super(msg); } }
/** Mai una chiave nei messaggi o nei log. */
const pulito = (t: unknown) => String(t ?? "").replace(/\bKEY[A-Za-z0-9_]{10,}/g, "…").replace(/\s+/g, " ").trim().slice(0, 300);

async function telnyx(chiave: string, metodo: "GET" | "POST", percorso: string, corpo?: unknown): Promise<Dati> {
  const controllo = new AbortController();
  const tempo = setTimeout(() => controllo.abort(), 25000);
  try {
    const r = await fetch(`${TELNYX}${percorso}`, {
      method: metodo, signal: controllo.signal,
      headers: { Authorization: `Bearer ${chiave}`, Accept: "application/json", ...(corpo ? { "Content-Type": "application/json" } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    const dati = await r.json().catch(() => ({}));
    if (!r.ok) {
      const primo = Array.isArray(dati?.errors) ? dati.errors[0] : null;
      const e = new Errore(pulito(primo?.detail ?? primo?.title) || `Telnyx ha risposto ${r.status}.`, r.status === 401 ? 401 : 502);
      (e as Dati).codice = primo?.code;
      throw e;
    }
    return dati;
  } catch (e) {
    if (e instanceof Errore) throw e;
    throw new Errore("Telnyx non risponde: riprova fra poco.");
  } finally { clearTimeout(tempo); }
}

type Impostazione = { modello: string; lingua: string };
async function leggiImpostazione(admin: Db): Promise<Impostazione> {
  const { data } = await admin.from("gest_impostazioni").select("valore").eq("chiave", IMPOSTAZIONE).maybeSingle();
  try {
    const v = JSON.parse(String(data?.valore ?? "{}"));
    return { modello: typeof v?.modello === "string" ? v.modello : "", lingua: typeof v?.lingua === "string" && v.lingua ? v.lingua : "it" };
  } catch { return { modello: "", lingua: "it" }; }
}

/**
 * Il profilo di messaggistica di Telnyx da cui parte il numero. Per un numero che non è di Telnyx (il nostro, in
 * coexistence) va indicato a ogni invio: senza, Telnyx risponde «10004 Invalid source number».
 * Si prende quello col nome che parla di WhatsApp; se non c'è, il primo. Si crea nel portale di Telnyx e va assegnato al numero.
 */
async function profiloMessaggi(chiave: string): Promise<string> {
  const elenco = (await telnyx(chiave, "GET", "/messaging_profiles?page[size]=50"))?.data;
  const profili: Dati[] = Array.isArray(elenco) ? elenco.filter((p: Dati) => typeof p?.id === "string" && p.enabled !== false) : [];
  const scelto = profili.find((p) => /whatsapp/i.test(String(p.name ?? ""))) ?? profili[0];
  if (!scelto) throw new Errore("Su Telnyx manca il profilo di messaggistica del numero: si crea in Messaging e si assegna al numero WhatsApp.", 409);
  return scelto.id;
}

/** Una riga per i parametri di un modello: WhatsApp non accetta a capo, tabulazioni o più di quattro spazi di fila. */
const inRiga = (t: unknown, max: number) => String(t ?? "").replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, max);

async function stato(admin: Db) {
  const [k, imp] = await Promise.all([segreto(admin, CHIAVE_TELNYX), leggiImpostazione(admin)]);
  return { disponibile: true, attivo: !!k, aggiornato_il: k?.aggiornato_il ?? null, numero: MITTENTE, modello: imp.modello, lingua: imp.lingua };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Metodo non previsto." }, 405);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  try {
    const corpo = await req.json().catch(() => ({}));
    const azione = String(corpo.azione ?? "");

    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: chi } = token ? await admin.auth.getUser(token) : { data: { user: null } };
    if (!chi?.user) return json({ error: "Accesso richiesto." }, 401);
    const puo = async (livello: "read" | "write") =>
      (await admin.rpc("has_permission", { _user_id: chi.user!.id, _page: "gestionale", _required: livello })).data === true;

    if (azione === "stato") {
      if (!(await puo("read"))) return json({ error: "Non hai accesso al Gestionale." }, 403);
      return json(await stato(admin));
    }

    if (azione === "esito") {
      if (!(await puo("read"))) return json({ error: "Non hai accesso al Gestionale." }, 403);
      const id = String(corpo.messaggio_id ?? "");
      if (!/^[0-9a-f-]{16,64}$/i.test(id)) return json({ error: "Messaggio non valido." }, 400);
      const chiave = (await segreto(admin, CHIAVE_TELNYX))?.valore;
      if (!chiave) return json({ error: "Manca la chiave di Telnyx: si inserisce in Impostazioni › Servizi." }, 409);
      const m = (await telnyx(chiave, "GET", `/messages/${id}`))?.data ?? {};
      const a = Array.isArray(m.to) ? m.to[0] : null;
      const errori = Array.isArray(m.errors) ? m.errors.map((e: Dati) => pulito(e?.detail ?? e?.title)).filter(Boolean) : [];
      return json({ stato: String(a?.status ?? "sconosciuto"), errori });
    }

    if (azione === "invia") {
      if (!(await puo("write"))) return json({ error: "Non puoi inviare documenti dal Gestionale." }, 403);
      const numero = String(corpo.numero ?? "").replace(/\D/g, "");
      if (!/^[0-9]{6,15}$/.test(numero)) return json({ error: "Numero del cliente non valido: va scritto col prefisso del paese." }, 400);
      const documentoId = String(corpo.documento_id ?? "");
      const codice = String(corpo.link_codice ?? "");
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(codice)) return json({ error: "Manca il PDF da allegare." }, 400);
      const chiave = (await segreto(admin, CHIAVE_TELNYX))?.valore;
      if (!chiave) return json({ error: "Manca la chiave di Telnyx: si inserisce in Impostazioni › Servizi." }, 409);

      // il PDF: quello già caricato per questo documento, dato a Telnyx con un indirizzo firmato che vale un'ora
      const { data: link } = await admin.from("gest_link_documenti").select("percorso, nome_file, documento_id").eq("codice", codice).maybeSingle();
      if (!link || (link.documento_id && link.documento_id !== documentoId)) return json({ error: "Il PDF di questo documento non si trova: ripreparalo." }, 404);
      const firma = await admin.storage.from(BUCKET).createSignedUrl(link.percorso, 3600);
      if (firma.error || !firma.data?.signedUrl) return json({ error: "Non riesco a leggere il PDF da allegare." }, 500);
      const documento = { link: firma.data.signedUrl, filename: inRiga(link.nome_file, 120) || "documento.pdf" };

      const imp = await leggiImpostazione(admin);
      const conModello = imp.modello !== "";
      const messaggio = conModello
        ? {
            type: "template",
            template: {
              name: imp.modello, language: { policy: "deterministic", code: imp.lingua },
              components: [
                { type: "header", parameters: [{ type: "document", document: documento }] },
                // {{1}} che cosa si manda («il preventivo n. 12/2026 del 23/12/2026»), {{2}} una riga in più (collegamento, pagamento)
                { type: "body", parameters: [{ type: "text", text: inRiga(corpo.cosa, 200) || "il documento richiesto" }, { type: "text", text: inRiga(corpo.riga, 600) || "Grazie." }] },
              ],
            },
          }
        : { type: "document", document: { ...documento, caption: String(corpo.testo ?? "").trim().slice(0, 1000) } };

      const risposta = await telnyx(chiave, "POST", "/messages/whatsapp", { from: MITTENTE, to: `+${numero}`, messaging_profile_id: await profiloMessaggi(chiave), whatsapp_message: messaggio });
      const id = String(risposta?.data?.id ?? "");
      const statoInvio = String(risposta?.data?.to?.[0]?.status ?? "queued");

      // registro di sola aggiunta: se la riga non si scrive il messaggio è comunque partito, e lo si dice
      const reg = await admin.from("gest_whatsapp_invii").insert({ documento_id: documentoId, numero, canale: "api", link_codice: codice, creato_da: chi.user.id, messaggio_id: id || null });
      return json({ messaggio_id: id, stato: statoInvio, con_modello: conModello, registrato: !reg.error });
    }

    const { data: ruolo } = await admin.from("user_roles").select("role").eq("user_id", chi.user.id).eq("role", "admin").limit(1);
    if (!ruolo || ruolo.length === 0) return json({ error: "I servizi li configura solo l'amministratore." }, 403);

    if (azione === "servizio_chiave") {
      const valore = String(corpo.chiave ?? "").trim();
      if (valore) {
        if (!/^KEY[A-Za-z0-9_]{20,}$/.test(valore)) return json({ error: "Non sembra una chiave API di Telnyx: comincia con KEY." }, 400);
        // si prova prima di salvarla
        await telnyx(valore, "GET", "/whatsapp/message_templates?page[size]=1").catch((e) => {
          throw new Errore(e instanceof Errore && e.status === 401 ? "Telnyx non riconosce questa chiave." : `Telnyx non accetta questa chiave per WhatsApp: ${e instanceof Error ? e.message : ""}`, 400);
        });
      }
      // spegnere = salvare un valore vuoto: nel Gestionale non si cancella
      const esito = await admin.from("gest_segreti").upsert({ chiave: CHIAVE_TELNYX, valore_cifrato: await cifra(valore), aggiornato_il: new Date().toISOString(), aggiornato_da: chi.user.id }, { onConflict: "chiave" });
      if (esito.error) throw new Errore("Non riesco a salvare la chiave.", 500);
    } else if (azione === "servizio_modello") {
      const modello = String(corpo.modello ?? "").trim().toLowerCase();
      const lingua = String(corpo.lingua ?? "it").trim() || "it";
      if (modello && !/^[a-z0-9_]{1,512}$/.test(modello)) return json({ error: "Il nome del modello ha solo lettere minuscole, cifre e trattini bassi." }, 400);
      if (!/^[a-z]{2}(_[A-Z]{2})?$/.test(lingua)) return json({ error: "Lingua non valida: per esempio it oppure en_US." }, 400);
      if (modello) {
        const chiave = (await segreto(admin, CHIAVE_TELNYX))?.valore;
        if (!chiave) return json({ error: "Inserisci prima la chiave di Telnyx." }, 409);
        const elenco = (await telnyx(chiave, "GET", `/whatsapp/message_templates?filter[search]=${encodeURIComponent(modello)}`))?.data ?? [];
        const trovato = (Array.isArray(elenco) ? elenco : []).find((t: Dati) => t?.name === modello && t?.language === lingua);
        if (!trovato) return json({ error: `Su WhatsApp non c'è un modello «${modello}» in lingua ${lingua}.` }, 400);
        if (String(trovato.status).toUpperCase() !== "APPROVED") return json({ error: `Il modello «${modello}» non è ancora approvato da Meta (stato: ${trovato.status}).` }, 400);
      }
      const esito = await admin.from("gest_impostazioni").upsert({ chiave: IMPOSTAZIONE, valore: JSON.stringify({ modello, lingua }), descrizione: "Invio diretto su WhatsApp: modello di messaggio approvato da Meta" }, { onConflict: "chiave" });
      if (esito.error) throw new Errore("Non riesco a salvare il modello.", 500);
    } else if (azione !== "servizio_stato") {
      return json({ error: "Azione non prevista." }, 400);
    }
    return json(await stato(admin));
  } catch (e) {
    const s = e instanceof Errore ? e.status : 500;
    console.error("gestionale-whatsapp:", pulito(e instanceof Error ? e.message : e));
    return json({ error: e instanceof Errore ? e.message : "Qualcosa non ha funzionato: riprova fra poco." }, s === 401 ? 502 : s);
  }
});
