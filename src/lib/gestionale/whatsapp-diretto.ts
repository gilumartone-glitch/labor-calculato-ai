import { supabase } from "@/integrations/supabase/client";

/**
 * Invio diretto su WhatsApp dal numero dell'azienda, senza aprire WhatsApp: lo fa la funzione `gestionale-whatsapp`
 * tramite Telnyx (il numero resta sull'app del telefono, in «coexistence»). Qui solo le chiamate e le regole di testo.
 */
export type StatoDiretto = { disponibile: boolean; attivo: boolean; aggiornato_il: string | null; numero: string; modello: string; lingua: string; motivo?: string };
const SPENTO: StatoDiretto = { disponibile: false, attivo: false, aggiornato_il: null, numero: "", modello: "", lingua: "it" };

async function chiama<T>(corpo: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("gestionale-whatsapp", { body: corpo });
  // il messaggio utile sta nel corpo della risposta anche quando la funzione risponde con un errore
  let detto = (data as { error?: string } | null)?.error;
  if (!detto && error && typeof (error as { context?: Response }).context?.json === "function") {
    detto = await (error as { context: Response }).context.json().then((j: { error?: string }) => j?.error).catch(() => undefined);
  }
  if (detto) throw new Error(detto);
  if (error) throw new Error("Il servizio di invio su WhatsApp non risponde: può non essere ancora attivo sul server.");
  return data as T;
}
const comeStato = (s: Partial<StatoDiretto> | null): StatoDiretto =>
  typeof s?.attivo === "boolean" ? { ...SPENTO, ...s, disponibile: true } : { ...SPENTO, motivo: "La funzione sul server non è aggiornata." };

/** L'invio diretto è acceso (c'è la chiave)? Non lancia: se la funzione non c'è, è spento. */
export async function statoDiretto(servizio = false): Promise<StatoDiretto> {
  try { return comeStato(await chiama<Partial<StatoDiretto>>({ azione: servizio ? "servizio_stato" : "stato" })); }
  catch (e) { return { ...SPENTO, motivo: e instanceof Error ? e.message : String(e) }; }
}
/** Salva la chiave API di Telnyx (cifrata, sul server; viene provata prima). Vuota = invio diretto spento. */
export const salvaChiaveTelnyx = async (chiave: string): Promise<StatoDiretto> => comeStato(await chiama<Partial<StatoDiretto>>({ azione: "servizio_chiave", chiave: chiave.trim() }));
/** Indica il modello di messaggio approvato da Meta da usare per gli invii. Vuoto = messaggio libero (solo entro 24 ore). */
export const salvaModelloWhatsApp = async (modello: string, lingua: string): Promise<StatoDiretto> => comeStato(await chiama<Partial<StatoDiretto>>({ azione: "servizio_modello", modello: modello.trim(), lingua: lingua.trim() || "it" }));

export type EsitoInvio = { messaggio_id: string; stato: string; con_modello: boolean; registrato: boolean };
export const inviaDiretto = (v: { documentoId: string; numero: string; linkCodice: string; testo: string; cosa: string; riga: string }): Promise<EsitoInvio> =>
  chiama({ azione: "invia", documento_id: v.documentoId, numero: v.numero, link_codice: v.linkCodice, testo: v.testo, cosa: v.cosa, riga: v.riga });
export const esitoDiretto = (messaggioId: string): Promise<{ stato: string; errori: string[] }> => chiama({ azione: "esito", messaggio_id: messaggioId });

/** Come dire alla persona a che punto è il messaggio, dagli stati di Telnyx. */
export function leggiStato(stato: string): { testo: string; fallito: boolean; arrivato: boolean } {
  const s = stato.toLowerCase();
  if (["delivered", "read"].includes(s)) return { testo: s === "read" ? "letto dal cliente" : "consegnato al cliente", fallito: false, arrivato: true };
  if (["failed", "delivery_failed", "sending_failed", "delivery_unconfirmed", "expired", "rejected"].includes(s)) return { testo: "non consegnato", fallito: true, arrivato: false };
  if (s === "sent") return { testo: "inviato, in attesa della consegna", fallito: false, arrivato: false };
  return { testo: "in partenza", fallito: false, arrivato: false };
}

/**
 * Il testo del modello approvato da Meta (va creato uguale nel WhatsApp Manager, categoria «Utilità», intestazione
 * «Documento»): {{1}} è che cosa si manda, {{2}} una riga in più. Sta qui perché chi scrive i due pezzi li veda insieme.
 */
export const NOME_MODELLO = "documento_tecnofra";
export const TESTO_MODELLO = "Buongiorno, da Tecnofra le inviamo in allegato {{1}}.\n\n{{2}}\n\nPer qualsiasi domanda può rispondere a questo messaggio o chiamarci allo 081 759 4411.";
