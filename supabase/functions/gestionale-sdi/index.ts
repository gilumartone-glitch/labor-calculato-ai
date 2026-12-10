// Gestionale — invio delle fatture elettroniche allo SDI tramite Openapi (sdi.openapi.it).
// La chiave di Openapi sta cifrata in gest_segreti: non viene mai restituita al browser né scritta nei log.
// Azioni: stato, chiave (amministratore), registra_azienda (amministratore), invia, aggiorna, ricevute.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const BASI: Record<string, string> = {
  prova: (Deno.env.get("GESTIONALE_SDI_URL_PROVA") ?? "https://test.sdi.openapi.it").replace(/\/+$/, ""),
  produzione: (Deno.env.get("GESTIONALE_SDI_URL") ?? "https://sdi.openapi.it").replace(/\/+$/, ""),
};
const CHIAVE = { prova: "openapi_sdi_token_prova", produzione: "openapi_sdi_token" } as const;
const CHIAVE_AMBIENTE = "openapi_sdi_ambiente";
type Ambiente = "prova" | "produzione";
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
const salvaSegreto = async (admin: Db, chiave: string, valore: string, chi: string) =>
  admin.from("gest_segreti").upsert({ chiave, valore_cifrato: await cifra(valore), aggiornato_il: new Date().toISOString(), aggiornato_da: chi }, { onConflict: "chiave" });
async function ambienteAttivo(admin: Db): Promise<Ambiente> {
  return (await segreto(admin, CHIAVE_AMBIENTE)) === "produzione" ? "produzione" : "prova";
}

/** Chiama Openapi senza mai far uscire la chiave: in caso di errore restituisce solo stato e messaggio ripulito. */
async function openapi(ambiente: Ambiente, token: string, percorso: string, init: RequestInit = {}, intero = false): Promise<{ ok: boolean; status: number; dati: any; testo: string }> {
  const controllo = new AbortController();
  const timer = setTimeout(() => controllo.abort(), 25_000);
  try {
    const r = await fetch(`${BASI[ambiente]}${percorso}`, { ...init, signal: controllo.signal, headers: { Accept: "application/json", ...(init.headers ?? {}), Authorization: `Bearer ${token}` } });
    const testo = (await r.text()).slice(0, intero ? 8_000_000 : 20_000);
    let dati: any = null;
    try { dati = JSON.parse(testo); } catch { /* non è JSON */ }
    return { ok: r.ok && dati?.success !== false, status: r.status, dati, testo };
  } catch (e) {
    return { ok: false, status: 0, dati: null, testo: e instanceof Error && e.name === "AbortError" ? "Il servizio non ha risposto in tempo." : "Servizio non raggiungibile." };
  } finally { clearTimeout(timer); }
}
const motivo = (r: { status: number; dati: any; testo: string }): string => {
  const m = r.dati?.message || r.dati?.error?.message || (typeof r.dati?.error === "string" ? r.dati.error : "") || (r.dati ? "" : r.testo);
  const pulito = String(m ?? "").replace(/Bearer\s+\S+/gi, "Bearer …").replace(/\s+/g, " ").trim().slice(0, 400);
  if (r.status === 401 || r.status === 403) return "Openapi ha rifiutato la chiave: controlla che sia quella giusta per questo ambiente e che abbia i permessi SDI.";
  if (r.status === 402) return "Credito Openapi esaurito: va ricaricato.";
  return pulito || (r.status ? `Openapi ha risposto con errore ${r.status}.` : "Servizio non raggiungibile.");
};

/** Dalle notifiche dello SDI allo stato dell'invio. NS scarto; RC consegnata; MC e AT mancata consegna (la fattura è comunque emessa). */
export function statoDaNotifiche(tipi: string[]): "inviata" | "consegnata" | "mancata_consegna" | "scartata" {
  const t = tipi.map((x) => x.toUpperCase());
  if (t.includes("NS")) return "scartata";
  if (t.includes("RC") || t.includes("NE") || t.includes("DT")) return "consegnata";
  if (t.includes("MC") || t.includes("AT")) return "mancata_consegna";
  return "inviata";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader) return json({ error: "Accesso mancante." }, 401);
    const utente = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authHeader } } });
    const { data: chi, error: erroreChi } = await utente.auth.getUser();
    if (erroreChi || !chi?.user) return json({ error: "Accesso non valido." }, 401);
    const admin: Db = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const corpo = await req.json().catch(() => ({})) as Record<string, unknown>;
    const azione = String(corpo.azione ?? "stato");
    const eAdmin = async () => { const { data } = await admin.from("user_roles").select("role").eq("user_id", chi.user.id).eq("role", "admin").limit(1); return Boolean(data && data.length > 0); };
    const puo = async (livello: "read" | "write") => { const { data } = await utente.rpc("has_permission", { _user_id: chi.user.id, _page: "gestionale", _required: livello }); return data === true; };

    if (azione === "stato") {
      if (!(await puo("read"))) return json({ error: "Non hai accesso al Gestionale." }, 403);
      const ambiente = await ambienteAttivo(admin);
      const [prova, produzione] = await Promise.all([segreto(admin, CHIAVE.prova), segreto(admin, CHIAVE.produzione)]);
      return json({ ambiente, chiave_prova: Boolean(prova), chiave_produzione: Boolean(produzione), pronto: Boolean(ambiente === "prova" ? prova : produzione) });
    }

    if (azione === "chiave" || azione === "ambiente" || azione === "registra_azienda" || azione === "azienda") {
      if (!(await eAdmin())) return json({ error: "Lo SDI lo configura solo l'amministratore." }, 403);
      if (azione === "chiave") {
        const quale: Ambiente = corpo.ambiente === "produzione" ? "produzione" : "prova";
        const token = typeof corpo.chiave === "string" ? corpo.chiave.trim() : "";
        if (token.length > 2000 || /\s/.test(token)) return json({ error: "La chiave non ha un formato valido." }, 400);
        const { error } = await salvaSegreto(admin, CHIAVE[quale], token, chi.user.id);
        if (error) { console.error("chiave SDI non salvata", error.message); return json({ error: "Chiave non salvata." }, 503); }
        return json({ salvata: true });
      }
      if (azione === "ambiente") {
        const quale: Ambiente = corpo.ambiente === "produzione" ? "produzione" : "prova";
        const { error } = await salvaSegreto(admin, CHIAVE_AMBIENTE, quale, chi.user.id);
        if (error) return json({ error: "Ambiente non salvato." }, 503);
        return json({ ambiente: quale });
      }
      const ambiente = await ambienteAttivo(admin);
      const token = await segreto(admin, CHIAVE[ambiente]);
      if (!token) return json({ error: `Manca la chiave Openapi per l'ambiente di ${ambiente}.` }, 400);
      const fiscale = String(corpo.partita_iva ?? "").replace(/\s+/g, "").toUpperCase().replace(/^IT/, "");
      if (!/^\d{11}$/.test(fiscale)) return json({ error: "Partita IVA dell'azienda non valida: compila Impostazioni › Dati azienda." }, 400);
      if (azione === "azienda") {
        const r = await openapi(ambiente, token, `/business_registry_configurations/${fiscale}`);
        if (r.status === 404) return json({ ambiente, registrata: false });
        if (!r.ok) return json({ error: motivo(r) }, 502);
        const d = r.dati?.data ?? {};
        return json({ ambiente, registrata: true, firma: Boolean(d.apply_signature), conservazione: Boolean(d.apply_legal_storage), email: d.email ?? null });
      }
      const nome = String(corpo.denominazione ?? "").trim().slice(0, 200);
      const email = String(corpo.email ?? "").trim();
      if (!nome || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "Servono denominazione ed email dell'azienda (Impostazioni › Dati azienda)." }, 400);
      const r = await openapi(ambiente, token, "/business_registry_configurations", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fiscal_id: fiscale, name: nome, email, apply_signature: corpo.firma === true, apply_legal_storage: corpo.conservazione === true }),
      });
      if (!r.ok) return json({ error: motivo(r) }, 502);
      return json({ ambiente, registrata: true });
    }

    if (azione === "invia") {
      if (!(await puo("write"))) return json({ error: "Non hai il permesso di inviare le fatture." }, 403);
      const xml = typeof corpo.xml === "string" ? corpo.xml : "";
      const nomeFile = String(corpo.nome_file ?? "").trim().slice(0, 80);
      const documentoId = typeof corpo.documento_id === "string" ? corpo.documento_id : null;
      const autofatturaId = typeof corpo.autofattura_id === "string" ? corpo.autofattura_id : null;
      if (Boolean(documentoId) === Boolean(autofatturaId)) return json({ error: "Va indicato il documento da inviare." }, 400);
      if (!xml.includes("FatturaElettronica") || new TextEncoder().encode(xml).length > 5_000_000 || !/^[\w.-]+\.xml$/i.test(nomeFile)) return json({ error: "File della fattura non valido." }, 400);
      if (documentoId) {
        const { data: doc } = await admin.from("gest_documenti").select("tipo, stato").eq("id", documentoId).maybeSingle();
        if (!doc || doc.stato !== "confermato" || !["fattura", "nota_credito"].includes(doc.tipo)) return json({ error: "Si inviano solo fatture e note di credito confermate." }, 400);
      } else {
        const { data: af } = await admin.from("gest_autofatture").select("id").eq("id", autofatturaId).maybeSingle();
        if (!af) return json({ error: "Autofattura non trovata." }, 400);
      }
      const ambiente = await ambienteAttivo(admin);
      const token = await segreto(admin, CHIAVE[ambiente]);
      if (!token) return json({ error: `Manca la chiave Openapi per l'ambiente di ${ambiente}: va inserita in Impostazioni › Servizi.` }, 400);
      // in produzione lo stesso documento non parte due volte, a meno che il primo invio sia stato scartato o non sia partito
      if (ambiente === "produzione") {
        let q = admin.from("gest_sdi_invii").select("id, stato").eq("ambiente", "produzione").not("stato", "in", "(scartata,errore)");
        q = documentoId ? q.eq("documento_id", documentoId) : q.eq("autofattura_id", autofatturaId);
        const { data: gia, error } = await q.limit(1);
        if (error) return json({ error: "Il registro degli invii non è ancora attivo (va applicata la migrazione)." }, 503);
        if (gia && gia.length > 0) return json({ error: "Questo documento è già stato inviato allo SDI." }, 409);
      }
      const r = await openapi(ambiente, token, "/invoices", { method: "POST", headers: { "Content-Type": "application/xml" }, body: xml });
      const riga = {
        ambiente, documento_id: documentoId, autofattura_id: autofatturaId, nome_file: nomeFile, inviata_da: chi.user.id,
        uuid_esterno: r.ok ? String(r.dati?.data?.uuid ?? "") || null : null,
        stato: r.ok && r.dati?.data?.uuid ? "inviata" : "errore",
        messaggio: r.ok && r.dati?.data?.uuid ? null : motivo(r),
      };
      const { data: salvata, error: erroreRiga } = await admin.from("gest_sdi_invii").insert(riga).select("*").single();
      if (erroreRiga) { console.error("invio SDI non registrato", erroreRiga.message); return json({ error: riga.stato === "inviata" ? "Fattura inviata ma non registrata nel Gestionale: avvisa chi segue il programma." : riga.messaggio }, 500); }
      return json({ invio: salvata }, riga.stato === "inviata" ? 200 : 502);
    }

    if (azione === "aggiorna") {
      if (!(await puo("read"))) return json({ error: "Non hai accesso al Gestionale." }, 403);
      const { data: invio } = await admin.from("gest_sdi_invii").select("*").eq("id", String(corpo.invio_id ?? "")).maybeSingle();
      if (!invio) return json({ error: "Invio non trovato." }, 404);
      if (!invio.uuid_esterno) return json({ invio });
      const token = await segreto(admin, CHIAVE[invio.ambiente as Ambiente]);
      if (!token) return json({ error: "Manca la chiave Openapi." }, 400);
      const r = await openapi(invio.ambiente, token, `/invoices_notifications/${encodeURIComponent(invio.uuid_esterno)}`);
      if (!r.ok && r.status !== 404) return json({ error: motivo(r) }, 502);
      const elenco: any[] = Array.isArray(r.dati?.data) ? r.dati.data : Array.isArray(r.dati) ? r.dati : [];
      const notifiche = elenco.map((n) => ({ tipo: String(n.type ?? "").toUpperCase(), messaggio: String(n.message ?? "").slice(0, 1000), data: n.created_at ?? null, file: n.file_name ?? null }));
      const stato = statoDaNotifiche(notifiche.map((n) => n.tipo));
      const scarto = notifiche.find((n) => n.tipo === "NS");
      const { data: nuova, error } = await admin.from("gest_sdi_invii")
        .update({ stato, notifiche, messaggio: scarto?.messaggio || null, aggiornata_il: new Date().toISOString() }).eq("id", invio.id).select("*").single();
      if (error) return json({ error: "Stato non aggiornato." }, 500);
      return json({ invio: nuova });
    }

    if (azione === "ricevute") {
      // Le fatture dei fornitori arrivate tramite lo SDI: una pagina dell'elenco, con il file XML di ognuna. Il browser le mette nell'archivio.
      if (!(await puo("write"))) return json({ error: "Non hai il permesso di scaricare le fatture ricevute." }, 403);
      const ambiente = await ambienteAttivo(admin);
      const token = await segreto(admin, CHIAVE[ambiente]);
      if (!token) return json({ error: `Manca la chiave Openapi per l'ambiente di ${ambiente}: va inserita in Impostazioni › Servizi.` }, 400);
      const fiscale = String(corpo.partita_iva ?? "").replace(/\s+/g, "").toUpperCase().replace(/^IT/, "");
      if (!/^\d{11}$/.test(fiscale)) return json({ error: "Partita IVA dell'azienda non valida: compila Impostazioni › Dati azienda." }, 400);
      const dal = String(corpo.dal ?? "");
      if (dal && !/^\d{4}-\d{2}-\d{2}$/.test(dal)) return json({ error: "Data non valida." }, 400);
      const pagina = Math.max(1, Math.min(500, Number(corpo.pagina) || 1));
      const filtri = new URLSearchParams({ type: "1", recipient: fiscale, page: String(pagina) });
      if (dal) filtri.set("createdAt[after]", dal);
      const r = await openapi(ambiente, token, `/invoices?${filtri}`, {}, true);
      if (!r.ok) return json({ error: motivo(r) }, 502);
      const elenco: any[] = Array.isArray(r.dati?.data) ? r.dati.data : Array.isArray(r.dati?.["hydra:member"]) ? r.dati["hydra:member"] : Array.isArray(r.dati) ? r.dati : [];
      const file: { uuid: string; nome: string; xml: string }[] = []; const falliti: string[] = [];
      for (const voce of elenco.slice(0, 50)) {
        const uuid = String(voce?.uuid ?? "");
        if (!/^[\w-]{8,80}$/.test(uuid)) continue;
        const x = await openapi(ambiente, token, `/invoices_download/${uuid}`, { headers: { Accept: "application/xml" } }, true);
        if (x.status >= 200 && x.status < 300 && x.testo.includes("FatturaElettronica")) file.push({ uuid, nome: String(voce?.filename ?? voce?.file_name ?? `${uuid}.xml`).slice(0, 120), xml: x.testo });
        else falliti.push(uuid);
      }
      return json({ ambiente, pagina, trovate: elenco.length, file, falliti });
    }

    return json({ error: "Azione non prevista." }, 400);
  } catch (e) {
    console.error("gestionale-sdi", e instanceof Error ? e.message : String(e));
    return json({ error: "Errore imprevisto." }, 500);
  }
});
