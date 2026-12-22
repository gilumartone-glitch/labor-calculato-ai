import { supabase } from "@/integrations/supabase/client";
import type { TipoDocumento } from "./documenti";
import { SITO } from "./whatsapp";

/**
 * Pagamento online delle conferme d'ordine: sotto l'IBAN compare un collegamento (e un codice QR) a una pagina
 * di pagamento di Stripe — carta, Google Pay, Apple Pay e, se acceso, PayPal. Klarna resta fuori di proposito.
 *
 * Regola: il collegamento si offre da solo fino alla soglia (commissioni in percentuale: sopra conviene il bonifico);
 * sul singolo documento si può forzare («sempre», anche per un acconto) o togliere («mai»).
 * Una riga per documento in `gest_pagamenti_online`. «Pagato» lo scrive solo la funzione `gestionale-pagamento`,
 * dopo averlo letto da Stripe: da qui non si può segnare un documento come pagato.
 * Finché la tabella non c'è sul server (migrazione non applicata) tutto tace e i documenti escono come prima.
 */

// Accesso tipizzato a mano: vedi nota in ./api.ts
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export type ImpostazioniPagamento = {
  /** il collegamento compare sui documenti */
  attivo: boolean;
  /** fino a questo importo (compreso) si offre da solo */
  soglia: number;
  /** PayPal fra i metodi: va prima attivato sull'account Stripe */
  paypal: boolean;
};
export const PAGAMENTO_PREDEFINITO: ImpostazioniPagamento = { attivo: false, soglia: 1000, paypal: false };
const CHIAVE = "pagamento_online";

export type Offerta = "auto" | "si" | "no";
export type RigaPagamento = {
  documento_id: string;
  codice: string;
  offerta: Offerta;
  importo_fisso: number | null;
  importo: number | null;
  stato: "aperto" | "pagato";
  pagato_il: string | null;
  importo_pagato: number | null;
  metodo: string | null;
  /** una pagina di pagamento è stata aperta almeno una volta */
  aperto: boolean;
};

/** Quello che serve alla stampa: il collegamento da mostrare, oppure la nota che è già stato pagato. */
export type PagaOnline =
  | { url: string; importo: number; parziale: boolean; metodi: string }
  | { pagatoIl: string; importo: number; metodo: string | null };

const arrotonda = (n: number) => Math.round(n * 100) / 100;
/** Importo all'italiana, col punto delle migliaia anche a quattro cifre (1.200,00). */
export const importoIt = (n: number): string =>
  n.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: "always" } as unknown as Intl.NumberFormatOptions);

/** Le impostazioni come sono salvate, con i valori mancanti o sbagliati riportati a quelli di partenza. */
export function leggiImpostazioniDa(valore: string | null | undefined): ImpostazioniPagamento {
  try {
    const v = JSON.parse(valore ?? "{}") as Partial<ImpostazioniPagamento>;
    const soglia = Number(v.soglia);
    return { attivo: v.attivo === true, soglia: Number.isFinite(soglia) && soglia >= 0 ? arrotonda(soglia) : PAGAMENTO_PREDEFINITO.soglia, paypal: v.paypal === true };
  } catch { return { ...PAGAMENTO_PREDEFINITO }; }
}

/**
 * Quanto fa pagare il collegamento: l'importo scelto a mano (un acconto) se sta dentro quello che resta da pagare,
 * altrimenti tutto. Mai più del documento.
 */
export function importoDaChiedere(daPagare: number, fisso: number | null | undefined): number {
  const tutto = arrotonda(Math.max(0, daPagare));
  return fisso != null && fisso > 0 && fisso < tutto ? arrotonda(fisso) : tutto;
}

/** Si offre il collegamento su questo documento? Solo conferme d'ordine già numerate, con qualcosa da pagare. */
export function offreCollegamento(d: { tipo: TipoDocumento; numero: number | null }, daPagare: number, imp: ImpostazioniPagamento, offerta: Offerta = "auto"): boolean {
  if (!imp.attivo || d.tipo !== "ordine" || d.numero == null || !(daPagare > 0) || offerta === "no") return false;
  return offerta === "si" || daPagare <= imp.soglia;
}

/** I metodi come si scrivono sul documento. */
export const metodiOfferti = (imp: Pick<ImpostazioniPagamento, "paypal">): string =>
  `carta, Google Pay, Apple Pay${imp.paypal ? " o PayPal" : ""}`;

const NOMI_METODO: Record<string, string> = { card: "carta", paypal: "PayPal", apple_pay: "Apple Pay", google_pay: "Google Pay", link: "Link", klarna: "Klarna" };
export const nomeMetodo = (metodo: string | null | undefined): string => (metodo ? NOMI_METODO[metodo] ?? metodo : "");

export const indirizzoPagamento = (codice: string): string => `${SITO}/paga/${codice}`;

/** La riga da aggiungere a email e WhatsApp. Vuota se non c'è niente da proporre. */
export function fraseCollegamento(p: PagaOnline | null | undefined): string {
  if (!p || !("url" in p)) return "";
  const euro = importoIt(p.importo);
  return `${p.parziale ? `Per l'acconto di ${euro} €` : "Per il pagamento"} può usare anche ${p.metodi}, da qui: ${p.url}`;
}

function codiceNuovo(): string {
  const b = crypto.getRandomValues(new Uint8Array(21));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const num = (v: unknown): number | null => (v == null ? null : Number(v));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const comeRiga = (r: any): RigaPagamento => ({
  documento_id: r.documento_id, codice: r.codice, offerta: (["auto", "si", "no"].includes(r.offerta) ? r.offerta : "auto") as Offerta,
  importo_fisso: num(r.importo_fisso), importo: num(r.importo), stato: r.stato === "pagato" ? "pagato" : "aperto",
  pagato_il: r.pagato_il ?? null, importo_pagato: num(r.importo_pagato), metodo: r.metodo ?? null, aperto: !!r.stripe_sessione,
});

export async function leggiImpostazioniPagamento(): Promise<ImpostazioniPagamento> {
  const { data, error } = await db.from("gest_impostazioni").select("valore").eq("chiave", CHIAVE).maybeSingle();
  if (error) throw new Error(error.message);
  return leggiImpostazioniDa(data?.valore);
}

/** Solo l'amministratore può salvarle. */
export async function salvaImpostazioniPagamento(imp: ImpostazioniPagamento): Promise<void> {
  const { error } = await db.from("gest_impostazioni").upsert(
    { chiave: CHIAVE, valore: JSON.stringify(leggiImpostazioniDa(JSON.stringify(imp))), descrizione: "Pagamento online delle conferme d'ordine (Stripe)" },
    { onConflict: "chiave" },
  );
  if (error) throw new Error(error.message);
}

/** La riga del documento, o null se non c'è (o se la tabella non c'è ancora sul server). */
export async function leggiPagamento(documentoId: string): Promise<RigaPagamento | null> {
  const { data, error } = await db.from("gest_pagamenti_online").select("*").eq("documento_id", documentoId).maybeSingle();
  if (error || !data) return null;
  return comeRiga(data);
}

/** Scrive la scelta fatta sul documento (come da regola, sempre, mai) e l'eventuale importo a mano. Non tocca un documento già pagato. */
export async function scegliOfferta(documentoId: string, scelta: { offerta: Offerta; importoFisso: number | null }): Promise<RigaPagamento> {
  const attuale = await leggiPagamento(documentoId);
  if (attuale?.stato === "pagato") throw new Error("Questo documento risulta già pagato online: la scelta non si cambia più.");
  const dati = { offerta: scelta.offerta, importo_fisso: scelta.importoFisso != null && scelta.importoFisso > 0 ? arrotonda(scelta.importoFisso) : null, aggiornato_il: new Date().toISOString() };
  const esito = attuale
    ? await db.from("gest_pagamenti_online").update(dati).eq("documento_id", documentoId).eq("stato", "aperto").select("*").maybeSingle()
    : await db.from("gest_pagamenti_online").insert({ documento_id: documentoId, codice: codiceNuovo(), ...dati }).select("*").maybeSingle();
  if (esito.error || !esito.data) throw new Error(esito.error?.message ?? "Non riesco a salvare la scelta.");
  return comeRiga(esito.data);
}

/**
 * Prepara quello che va sul documento al momento di stamparlo o mandarlo: il collegamento con l'importo di adesso,
 * oppure la nota «pagato». Torna null se non c'è niente da mostrare. Non fa mai fallire la stampa: se qualcosa
 * non si legge, il documento esce col solo IBAN.
 */
export async function preparaPagamento(d: { id: string; tipo: TipoDocumento; numero: number | null }, daPagare: number, descrizione: string): Promise<PagaOnline | null> {
  if (d.tipo !== "ordine" || d.numero == null) return null;
  try {
    const [imp, riga] = await Promise.all([leggiImpostazioniPagamento(), leggiPagamento(d.id)]);
    if (riga?.stato === "pagato" && riga.pagato_il) return { pagatoIl: riga.pagato_il, importo: riga.importo_pagato ?? 0, metodo: riga.metodo };
    if (!offreCollegamento(d, daPagare, imp, riga?.offerta ?? "auto")) return null;
    const importo = importoDaChiedere(daPagare, riga?.importo_fisso);
    if (!(importo > 0)) return null;
    let codice = riga?.codice ?? null;
    if (!riga) {
      codice = codiceNuovo();
      const { error } = await db.from("gest_pagamenti_online").insert({ documento_id: d.id, codice, importo, descrizione });
      if (error) return null;
    } else if (riga.importo !== importo) {
      const { error } = await db.from("gest_pagamenti_online").update({ importo, descrizione, aggiornato_il: new Date().toISOString() }).eq("documento_id", d.id).eq("stato", "aperto");
      if (error) return null;
    }
    return codice ? { url: indirizzoPagamento(codice), importo, parziale: importo < arrotonda(daPagare), metodi: metodiOfferti(imp) } : null;
  } catch { return null; }
}

/* ---- servizio (Impostazioni › Servizi) e verifica ---- */
export type StatoStripe = { disponibile: boolean; attivo: boolean; aggiornato_il: string | null; di_prova: boolean; avviso: boolean; indirizzo_avviso: string; motivo?: string };

async function chiama<T>(corpo: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("gestionale-pagamento", { body: corpo });
  // il messaggio utile sta nel corpo della risposta anche quando la funzione risponde con un errore
  let detto = (data as { error?: string } | null)?.error;
  if (!detto && error && typeof (error as { context?: Response }).context?.json === "function") {
    detto = await (error as { context: Response }).context.json().then((j: { error?: string }) => j?.error).catch(() => undefined);
  }
  if (detto) throw new Error(detto);
  if (error) throw new Error("Il servizio dei pagamenti online non risponde: può non essere ancora attivo sul server.");
  return data as T;
}

const SPENTO: StatoStripe = { disponibile: false, attivo: false, aggiornato_il: null, di_prova: false, avviso: false, indirizzo_avviso: "" };
const comeStato = (s: Partial<StatoStripe> | null): StatoStripe =>
  typeof s?.attivo === "boolean" ? { ...SPENTO, ...s, disponibile: true } : { ...SPENTO, motivo: "La funzione sul server non è aggiornata." };

export async function statoStripe(): Promise<StatoStripe> {
  try { return comeStato(await chiama<Partial<StatoStripe>>({ azione: "servizio_stato" })); }
  catch (e) { return { ...SPENTO, motivo: e instanceof Error ? e.message : String(e) }; }
}
/** Salva la chiave segreta di Stripe (cifrata, sul server; viene provata prima). Vuota = pagamento online spento. */
export const salvaChiaveStripe = async (chiave: string): Promise<StatoStripe> => comeStato(await chiama<Partial<StatoStripe>>({ azione: "servizio_chiave", chiave: chiave.trim() }));
/** Salva il segreto dell'avviso di Stripe (webhook). Vuoto = avviso spento. */
export const salvaAvvisoStripe = async (segreto: string): Promise<StatoStripe> => comeStato(await chiama<Partial<StatoStripe>>({ azione: "servizio_avviso", segreto: segreto.trim() }));

/** Chiede a Stripe se il collegamento è stato pagato; se sì, la funzione lo registra. */
export const verificaPagamento = (codice: string): Promise<{ pagato: boolean; mai_aperto: boolean }> => chiama({ azione: "verifica", codice });
/** La pagina pubblica: apre la pagina di pagamento, o dice che è già pagato. */
export type EsitoPubblico = { descrizione: string | null; importo: number; pagato: boolean; pagato_il: string | null; importo_pagato: number | null; url?: string };
export const apriPagamento = (codice: string): Promise<EsitoPubblico> => chiama({ azione: "apri", codice });
export const esitoPagamento = (codice: string, sessione: string): Promise<EsitoPubblico> => chiama({ azione: "esito", codice, sessione });
