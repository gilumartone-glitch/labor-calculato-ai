// Invio e ricezione delle fatture elettroniche tramite l'intermediario dello SDI (Openapi).
// Tutto passa dalla funzione sul server "gestionale-sdi": nome utente e password non arrivano mai al browser.
import { supabase } from "@/integrations/supabase/client";
import { importaFatture, leggiFile, mappaAnagrafiche, spacchetta } from "./archivio-fatture";

// deno-lint-ignore no-explicit-any
const db = supabase as any; // eslint-disable-line @typescript-eslint/no-explicit-any

export type AmbienteSdi = "prova" | "produzione";
export type StatoInvioSdi = "inviata" | "consegnata" | "mancata_consegna" | "scartata" | "errore";
export type NotificaSdi = { tipo: string; messaggio: string; data: string | null; file: string | null };
export type InvioSdi = {
  id: string; ambiente: AmbienteSdi; documento_id: string | null; autofattura_id: string | null; nome_file: string;
  uuid_esterno: string | null; stato: StatoInvioSdi; messaggio: string | null; notifiche: NotificaSdi[]; inviata_il: string; aggiornata_il: string;
};
export type IntermediarioSdi = "openapi";
export type StatoSdi = { disponibile: boolean; intermediario: IntermediarioSdi; ambiente: AmbienteSdi; chiave_prova: boolean; chiave_produzione: boolean; pronto: boolean; motivo?: string };
export type Riferimento = { documento_id: string } | { autofattura_id: string };

export const STATO_SDI: Record<StatoInvioSdi, { etichetta: string; spiegazione: string; tono: "attesa" | "bene" | "male" }> = {
  inviata: { etichetta: "Inviata, in attesa dello SDI", spiegazione: "Lo SDI di solito risponde in pochi minuti, al massimo entro 5 giorni.", tono: "attesa" },
  consegnata: { etichetta: "Consegnata", spiegazione: "Lo SDI ha accettato la fattura e l'ha consegnata al destinatario.", tono: "bene" },
  mancata_consegna: { etichetta: "Emessa, consegna non riuscita", spiegazione: "La fattura è valida ed è nel cassetto fiscale del cliente, ma lo SDI non è riuscito a recapitarla: conviene mandargli la copia.", tono: "attesa" },
  scartata: { etichetta: "Scartata dallo SDI", spiegazione: "Per il fisco la fattura non è stata emessa: va corretto l'errore e rinviata, con lo stesso numero, entro 5 giorni.", tono: "male" },
  errore: { etichetta: "Invio non riuscito", spiegazione: "Il file non è arrivato allo SDI: si può riprovare.", tono: "male" },
};

/** Un documento si può (ri)inviare? In produzione solo se non c'è già un invio andato a buon fine o in attesa. */
export function siPuoInviare(invii: Pick<InvioSdi, "ambiente" | "stato">[], ambiente: AmbienteSdi): boolean {
  if (ambiente === "prova") return true;
  return !invii.some((i) => i.ambiente === "produzione" && i.stato !== "scartata" && i.stato !== "errore");
}
/** L'invio che conta da mostrare: l'ultimo dell'ambiente attivo. */
export function invioCorrente(invii: InvioSdi[], ambiente: AmbienteSdi): InvioSdi | null {
  return [...invii].filter((i) => i.ambiente === ambiente).sort((a, b) => b.inviata_il.localeCompare(a.inviata_il))[0] ?? null;
}

async function chiama<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("gestionale-sdi", { body });
  if (error) {
    let motivo = error.message;
    try { const corpo = await (error as { context?: Response }).context?.json(); if (corpo?.error) motivo = corpo.error; else if (corpo?.invio?.messaggio) motivo = corpo.invio.messaggio; } catch { /* resta il messaggio generico */ }
    throw new Error(motivo);
  }
  // Gli esiti previsti (es. credenziali rifiutate) arrivano senza errore HTTP.
  if (typeof data?.error === "string") throw new Error(data.error);
  return data as T;
}

export async function statoSdi(): Promise<StatoSdi> {
  try {
    const s = await chiama<Partial<StatoSdi>>({ azione: "stato" });
    if (typeof s?.pronto !== "boolean") throw new Error("La funzione sul server non è aggiornata.");
    if (s.intermediario !== "openapi") throw new Error("Il collegamento Openapi non è ancora aggiornato sul server.");
    return { disponibile: true, intermediario: "openapi", ambiente: s.ambiente === "produzione" ? "produzione" : "prova", chiave_prova: Boolean(s.chiave_prova), chiave_produzione: Boolean(s.chiave_produzione), pronto: s.pronto };
  } catch (e) {
    return { disponibile: false, intermediario: "openapi", ambiente: "prova", chiave_prova: false, chiave_produzione: false, pronto: false, motivo: e instanceof Error ? e.message : String(e) };
  }
}
export const salvaCredenzialiSdi = (ambiente: AmbienteSdi, utente: string, password: string) => chiama<{ salvate: boolean }>({ azione: "credenziali", ambiente, utente, password });
export const scegliAmbienteSdi = (ambiente: AmbienteSdi) => chiama<{ ambiente: AmbienteSdi }>({ azione: "ambiente", ambiente });
export type UtenzaSdi = { registrata?: boolean; ambiente: AmbienteSdi; partita_iva: string | null; descrizione: string | null; pec: string | null; scaduta: boolean; scadenza: string | null };
export const scegliIntermediarioSdi = (intermediario: IntermediarioSdi) => chiama<{ intermediario: IntermediarioSdi }>({ azione: "intermediario", intermediario });
/** Openapi: salva la chiave (token) dell'ambiente indicato. */
export const salvaChiaveSdi = (ambiente: AmbienteSdi, chiave: string) => chiama<{ salvata: boolean }>({ azione: "chiave", ambiente, chiave });
/** Openapi: registra l'azienda presso l'intermediario (una volta per ambiente). Firma e conservazione si scelgono qui: cambiarle dopo costa. */
export const registraAziendaSdi = (a: { denominazione: string; email: string }, opzioni: { firma: boolean; conservazione: boolean }) =>
  chiama<UtenzaSdi>({ azione: "registra_azienda", denominazione: a.denominazione, email: a.email, ...opzioni });
export const provaSdi = () => chiama<UtenzaSdi>({ azione: "prova" });
export type CreditoOpenapi = { configurato: boolean; credito: number | null; soglia: number; errore: string | null };
/** Il credito residuo del conto Openapi (fatture, ricezione e ricerche per partita IVA lo consumano). */
export const creditoOpenapi = () => chiama<CreditoOpenapi>({ azione: "credito" });
/** Salva l'accesso del conto Openapi (email e API key di produzione) che serve a leggere il credito, e lo legge subito. */
export const salvaContoOpenapi = (email: string, chiave: string) => chiama<CreditoOpenapi>({ azione: "conto", email, chiave });
/** Vero quando il credito è noto ed è sotto la soglia di avviso. */
export const creditoInEsaurimento = (c: CreditoOpenapi | null): boolean => Boolean(c && c.credito !== null && c.credito < c.soglia);
/** Solo in ambiente di prova: chiede a Openapi di far arrivare la fattura finta di un fornitore, per collaudare la ricezione. */
export const simulaRicevutaSdi = () => chiama<{ richiesta: boolean; numero: string }>({ azione: "simula_ricevuta" });

export async function inviiDi(rif: Riferimento): Promise<InvioSdi[]> {
  let q = db.from("gest_sdi_invii").select("*").order("inviata_il", { ascending: false });
  q = "documento_id" in rif ? q.eq("documento_id", rif.documento_id) : q.eq("autofattura_id", rif.autofattura_id);
  const { data, error } = await q;
  if (error) throw new Error("Il registro degli invii allo SDI non è ancora attivo sul server.");
  return (data ?? []) as InvioSdi[];
}
export async function inviaSdi(rif: Riferimento, nome_file: string, xml: string): Promise<InvioSdi> {
  return (await chiama<{ invio: InvioSdi }>({ azione: "invia", ...rif, nome_file, xml })).invio;
}
export async function aggiornaInvioSdi(invio_id: string): Promise<InvioSdi> {
  return (await chiama<{ invio: InvioSdi }>({ azione: "aggiorna", invio_id })).invio;
}

export type VoceRicevuta = { nome: string; mittente: string; numero: string; data: string | null };
export type RicevuteSdi = { ambiente: AmbienteSdi; trovate: number; giaInArchivio: number; file: { nome: string; byte: Uint8Array }[]; falliti: number; rimaste: number };
/** Le ricerche sono limitate: i file si scaricano a gruppi, con una pausa tra un gruppo e l'altro. */
export const GRUPPO_RICEVUTE = 8;
export const TETTO_RICEVUTE = 40;
const daBase64 = (t: string) => Uint8Array.from(atob(t.replace(/\s+/g, "")), (c) => c.charCodeAt(0));
export const aGruppi = <T,>(voci: T[], n: number): T[][] => Array.from({ length: Math.ceil(voci.length / n) }, (_, i) => voci.slice(i * n, i * n + n));

/** Scarica dall'intermediario le fatture dei fornitori arrivate dallo SDI da una certa data, saltando quelle già in archivio (riconosciute dal nome del file). */
export async function scaricaRicevuteSdi(partita_iva: string, dal: string, avanzamento?: (testo: string) => void, pausaMs = 62_000): Promise<RicevuteSdi> {
  const voci: VoceRicevuta[] = []; let ambiente: AmbienteSdi = "prova";
  for (let pagina = 1; pagina <= 10; pagina++) {
    const r = await chiama<{ ambiente: AmbienteSdi; ultima: boolean; voci: VoceRicevuta[] }>({ azione: "ricevute_elenco", partita_iva, dal, pagina });
    ambiente = r.ambiente; voci.push(...(r.voci ?? []));
    if (r.ultima || (r.voci ?? []).length === 0) break;
  }
  const nomi = [...new Set(voci.map((v) => v.nome))];
  const presenti = new Set<string>();
  for (const gruppo of aGruppi(nomi, 100)) {
    const { data, error } = await db.from("gest_fatture_storiche").select("nome_file").in("nome_file", gruppo);
    if (error) throw new Error("L'archivio delle fatture non è ancora attivo sul server.");
    for (const x of data ?? []) presenti.add(x.nome_file);
  }
  const mancanti = nomi.filter((n) => !presenti.has(n));
  const daScaricare = mancanti.slice(0, TETTO_RICEVUTE);
  const file: RicevuteSdi["file"] = []; let falliti = 0;
  const gruppi = aGruppi(daScaricare, GRUPPO_RICEVUTE);
  for (let i = 0; i < gruppi.length; i++) {
    // l'elenco ha già consumato richieste: prima di ogni gruppo si aspetta che il minuto passi
    avanzamento?.(`Scarico dallo SDI… ${file.length} di ${daScaricare.length} (pausa di un minuto tra un gruppo e l'altro)`);
    await new Promise((ok) => setTimeout(ok, i === 0 && nomi.length <= 100 ? 0 : pausaMs));
    const r = await chiama<{ file: { nome: string; base64: string }[]; falliti: string[] }>({ azione: "ricevute_file", nomi: gruppi[i] });
    for (const f of r.file ?? []) { try { file.push({ nome: f.nome, byte: daBase64(f.base64) }); } catch { falliti++; } }
    falliti += r.falliti?.length ?? 0;
  }
  return { ambiente, trovate: nomi.length, giaInArchivio: presenti.size, file, falliti, rimaste: mancanti.length - daScaricare.length };
}

/* ---------- Scarico automatico: le fatture "in arrivo" lasciate dal server ---------- */
export type ControlloSdi = { eseguito_il: string; ambiente: AmbienteSdi; trovate: number; nuove: number; errore: string | null };
/** L'ultimo controllo automatico fatto dal server (null se non ce ne sono o la tabella non c'è ancora). */
export async function ultimoControlloSdi(): Promise<ControlloSdi | null> {
  const { data, error } = await db.from("gest_sdi_controlli").select("eseguito_il, ambiente, trovate, nuove, errore").order("eseguito_il", { ascending: false }).limit(1);
  return error ? null : ((data?.[0] as ControlloSdi | undefined) ?? null);
}
/** Il controllo automatico è acceso? Con un valore lo accende o lo spegne (solo amministratore). null = non ancora attivo sul server. */
export async function automaticoSdi(attivo?: boolean): Promise<boolean | null> {
  const { data, error } = await db.rpc("gest_sdi_automatico_stato", { _attivo: attivo ?? null });
  if (error) { if (attivo !== undefined) throw new Error(error.message); return null; }
  return data === true;
}
export type EsitoArrivo = { lette: number; importate: number; giaPresenti: number; nonLeggibili: number; registrate: number; daControllare: number; daAssociare: number; associateDaSole: number };
export type EsitoRegistrazione = { esito: "registrata" | "da_controllare" | "ignorata" | "fuori_periodo" | "da_associare"; documento_id?: string | null; motivo?: string | null; avviso?: string | null; gia?: boolean; /** associata da sola ai DDT in entrata */ automatica?: boolean; ddt?: number };
/** Registra come fattura fornitore (documento confermato, scadenze, voce in Contabilità) una fattura ricevuta che è in archivio.
 *  Decide tutto il database: senza `forza` registra solo quelle arrivate dallo SDI dal giorno di avvio. */
export async function registraFatturaRicevuta(storicaId: string, fileSdi: string | null, forza = false): Promise<EsitoRegistrazione> {
  const { data, error } = await db.rpc("gest_registra_fattura_ricevuta", { _storica_id: storicaId, _file_sdi: fileSdi, _forza: forza });
  if (error) throw new Error(error.message);
  return data as EsitoRegistrazione;
}
/** Somma gli esiti di più registrazioni: contano solo quelle fatte adesso, non quelle già a posto da prima. */
export function contaRegistrazioni(esiti: EsitoRegistrazione[]): { registrate: number; daControllare: number; daAssociare: number; associateDaSole: number } {
  const nuovi = esiti.filter((e) => !e.gia);
  const quante = (x: EsitoRegistrazione["esito"]) => nuovi.filter((e) => e.esito === x).length;
  return { registrate: quante("registrata"), daControllare: quante("da_controllare"), daAssociare: quante("da_associare"), associateDaSole: nuovi.filter((e) => e.esito === "registrata" && e.automatica).length };
}
/** Mette in archivio le fatture che il server ha scaricato da solo. Si chiama all'apertura del Gestionale: se non c'è niente in arrivo non fa nulla. */
export async function archiviaInArrivo(
  azienda: { partita_iva: string; codice_fiscale?: string | null },
  anagrafiche: { id: string; partita_iva?: string | null; codice_fiscale?: string | null }[],
): Promise<EsitoArrivo | null> {
  const { data, error } = await db.from("gest_sdi_ricevute").select("id, nome_file, contenuto").is("archiviata_il", null).order("scaricata_il").limit(40);
  if (error || !data || data.length === 0 || !azienda.partita_iva.trim()) return null;
  const esito: EsitoArrivo = { lette: data.length, importate: 0, giaPresenti: 0, nonLeggibili: 0, registrate: 0, daControllare: 0, daAssociare: 0, associateDaSole: 0 };
  const buoni: string[] = []; const rotti: string[] = []; const fatture = [];
  const ricevute: { chiave: string; file: string }[] = [];
  for (const r of data as { id: string; nome_file: string; contenuto: string }[]) {
    try {
      const file = await spacchetta([{ nome: r.nome_file, byte: daBase64(r.contenuto) }]);
      const letto = leggiFile(file, azienda);
      if (letto.fatture.length === 0) { rotti.push(r.id); continue; }
      fatture.push(...letto.fatture); buoni.push(r.id);
      for (const f of letto.fatture) if (f.direzione === "ricevuta") ricevute.push({ chiave: f.chiave, file: r.nome_file });
    } catch { rotti.push(r.id); }
  }
  if (fatture.length > 0) {
    const r = await importaFatture(fatture, mappaAnagrafiche(anagrafiche));
    esito.importate = r.importate; esito.giaPresenti = r.giaPresenti;
  }
  // Le fatture dei fornitori diventano fatture fornitori con le loro scadenze. Se qualcosa non va la fattura resta in archivio
  // e tra quelle da controllare: l'archiviazione non si ferma.
  if (ricevute.length > 0) {
    try {
      const chiavi = [...new Set(ricevute.map((x) => x.chiave))];
      const { data: salvate } = await db.from("gest_fatture_storiche").select("id, chiave").in("chiave", chiavi);
      const idDi = new Map(((salvate ?? []) as { id: string; chiave: string }[]).map((x) => [x.chiave, x.id]));
      const esiti: EsitoRegistrazione[] = [];
      for (const x of ricevute) {
        const id = idDi.get(x.chiave);
        if (!id) continue;
        try { esiti.push(await registraFatturaRicevuta(id, x.file)); } catch { /* funzione non ancora attiva sul server, o fattura rifiutata: resta in archivio */ }
      }
      Object.assign(esito, contaRegistrazioni(esiti));
    } catch { /* l'archivio è comunque salvato */ }
  }
  esito.nonLeggibili = rotti.length;
  // si segnano solo dopo che l'archivio le ha salvate: se qualcosa va storto restano in arrivo e si riprova
  if (buoni.length > 0) await db.rpc("gest_sdi_segna_archiviate", { _ids: buoni, _esito: "in archivio" });
  if (rotti.length > 0) await db.rpc("gest_sdi_segna_archiviate", { _ids: rotti, _esito: "file non leggibile come fattura" });
  return esito;
}


export type RicevutaDaControllare = {
  storica_id: string; esito: "registrata" | "da_controllare"; documento_id: string | null; motivo: string | null; avviso: string | null; creato_il: string;
  numero: string; data: string; controparte: string; totale: number; tipo_documento: string;
};
/** Le fatture dei fornitori che non si sono registrate da sole (ancora aperte) e quelle registrate con un avviso. null = funzione non attiva sul server. */
export async function ricevuteDaControllare(): Promise<RicevutaDaControllare[] | null> {
  const { data, error } = await db.from("gest_fatture_ricevute_registrate")
    .select("storica_id, esito, documento_id, motivo, avviso, creato_il, chiusa_il")
    .or("esito.eq.da_controllare,avviso.not.is.null").is("chiusa_il", null).order("creato_il", { ascending: false }).limit(200);
  if (error) return null;
  const righe = (data ?? []) as { storica_id: string; esito: "registrata" | "da_controllare"; documento_id: string | null; motivo: string | null; avviso: string | null; creato_il: string }[];
  if (righe.length === 0) return [];
  const { data: fatture, error: e2 } = await db.from("gest_fatture_storiche").select("id, numero, data, controparte, totale, tipo_documento").in("id", righe.map((r) => r.storica_id));
  if (e2) throw new Error(e2.message);
  const perId = new Map(((fatture ?? []) as { id: string; numero: string; data: string; controparte: string; totale: number; tipo_documento: string }[]).map((f) => [f.id, f]));
  return righe.flatMap((r) => { const f = perId.get(r.storica_id); return f ? [{ ...r, numero: f.numero, data: f.data, controparte: f.controparte, totale: Number(f.totale), tipo_documento: f.tipo_documento }] : []; });
}
/** Toglie dall'elenco una fattura sistemata a mano. */
export async function chiudiRicevuta(storicaId: string): Promise<void> {
  const { error } = await db.rpc("gest_fattura_ricevuta_chiudi", { _storica_id: storicaId });
  if (error) throw new Error(error.message);
}

export type FatturaDaAssociare = { storica_id: string; motivo: string | null; creato_il: string; numero: string; data: string; controparte: string; totale: number; imponibile: number };
/** Le fatture dei fornitori arrivate che aspettano di essere associate ai DDT in entrata. null = funzione non attiva sul server. */
export async function fattureDaAssociare(): Promise<FatturaDaAssociare[] | null> {
  const { data, error } = await db.from("gest_fatture_ricevute_registrate").select("storica_id, motivo, creato_il").eq("esito", "da_associare").is("chiusa_il", null).order("creato_il", { ascending: false }).limit(300);
  if (error) return null;
  const righe = (data ?? []) as { storica_id: string; motivo: string | null; creato_il: string }[];
  if (righe.length === 0) return [];
  const { data: fatture, error: e2 } = await db.from("gest_fatture_storiche").select("id, numero, data, controparte, totale, imponibile").in("id", righe.map((r) => r.storica_id));
  if (e2) throw new Error(e2.message);
  const perId = new Map(((fatture ?? []) as { id: string; numero: string; data: string; controparte: string; totale: number; imponibile: number }[]).map((f) => [f.id, f]));
  return righe.flatMap((r) => { const f = perId.get(r.storica_id); return f ? [{ ...r, numero: f.numero, data: f.data, controparte: f.controparte, totale: Number(f.totale), imponibile: Number(f.imponibile) }] : []; });
}
export type DdtDaAssociare = { id: string; numero: number | null; anno: number | null; data: string; riferimento_esterno: string | null; data_esterna: string | null; oggetto: string | null; imponibile: number; totale: number; righe: number };
/** I DDT in entrata del fornitore di quella fattura che non hanno ancora la loro fattura. */
export async function ddtDaAssociare(storicaId: string): Promise<DdtDaAssociare[]> {
  const { data, error } = await db.rpc("gest_ddt_da_associare", { _storica_id: storicaId });
  if (error) throw new Error(error.message);
  return ((data ?? []) as DdtDaAssociare[]).map((d) => ({ ...d, imponibile: Number(d.imponibile), totale: Number(d.totale), righe: Number(d.righe) }));
}
export type EsitoAssociazione = { esito: "registrata"; documento_id: string; numero: number; anno: number; avviso: string | null } | { esito: "totale_diverso"; totale_ddt: number; totale_fattura: number };
/** Associa la fattura ai DDT scelti: nasce la fattura fornitore con le loro righe. Se i totali non coincidono non scrive niente, a meno di `forza`. */
export async function associaFatturaDdt(storicaId: string, ddtIds: string[], forza = false): Promise<EsitoAssociazione> {
  const { data, error } = await db.rpc("gest_associa_fattura_ddt", { _storica_id: storicaId, _ddt_ids: ddtIds, _forza: forza });
  if (error) throw new Error(error.message);
  return data as EsitoAssociazione;
}

/** Come è stata trattata una fattura ricevuta: registrata, da associare, da controllare… null = non ancora trattata (o funzione non attiva). */
export async function esitoFatturaRicevuta(storicaId: string): Promise<{ esito: string; documento_id: string | null } | null> {
  const { data, error } = await db.from("gest_fatture_ricevute_registrate").select("esito, documento_id").eq("storica_id", storicaId).maybeSingle();
  if (error || !data) return null;
  return data as { esito: string; documento_id: string | null };
}
