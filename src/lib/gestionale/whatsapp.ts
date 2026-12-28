/**
 * Invio dei documenti su WhatsApp.
 *
 * WhatsApp non permette di allegare un file da un collegamento: si può solo aprire una chat
 * con un messaggio già scritto. Quindi il PDF si carica nel magazzino «gest-documenti» e nel
 * messaggio ci va il link per scaricarlo, valido 30 giorni. Il messaggio parte dall'account
 * WhatsApp aperto sul computer o sul telefono: dev'essere quello dell'azienda (NUMERO_AZIENDA).
 */
import { supabase } from "@/integrations/supabase/client";
import { numeroDocumento, type TipoDocumento } from "./documenti";
import { nomeNeiMessaggi, type DatiAzienda } from "./fattura-pa";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

/** Il numero WhatsApp dell'azienda: è l'account da cui vanno mandati i documenti. */
export const NUMERO_AZIENDA = "+39 081 759 4411";

/** Quanto resta scaricabile il PDF dal link mandato al cliente. */
export const GIORNI_LINK = 30;

const BUCKET = "gest-documenti";

const dataIt = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");

const NOME: Record<TipoDocumento, { articolo: string; nome: string }> = {
  preventivo: { articolo: "il", nome: "preventivo" },
  ordine: { articolo: "la", nome: "conferma d'ordine" },
  ddt: { articolo: "il", nome: "documento di trasporto" },
  fattura: { articolo: "la", nome: "fattura" },
  nota_credito: { articolo: "la", nome: "nota di credito" },
  bolla_carico: { articolo: "la", nome: "bolla di carico" },
  fattura_fornitore: { articolo: "la", nome: "fattura" },
  nota_credito_fornitore: { articolo: "la", nome: "nota di credito" },
};

export type DocumentoWhatsApp = {
  tipo: TipoDocumento;
  numero: number | null;
  anno: number | null;
  serie: string | null;
  data_documento?: string | null;
  oggetto?: string | null;
  /** la frase col collegamento per pagare online, se il documento lo offre (`fraseCollegamento`) */
  pagamento?: string | null;
};

/**
 * Il numero di telefono nel formato che vuole WhatsApp: solo cifre, con il prefisso del paese.
 * Accetta «+39 081 759 4411», «0039…», «081/7594411», «339 1234567». Senza prefisso mette 39,
 * perché le anagrafiche italiane scrivono il numero come lo si compone in Italia (lo 0 resta).
 * Se non riesce a capirlo torna null: il numero lo scrive a mano chi invia.
 */
export function numeroInternazionale(telefono: string | null | undefined): string | null {
  const grezzo = String(telefono ?? "");
  // i pezzi che somigliano a un numero, nell'ordine in cui sono scritti
  const pezzi = grezzo.match(/\+?\d[\d\s./-]{5,}/g) ?? [];
  for (const pezzo of pezzi) {
    const letto = leggiUno(pezzo);
    if (letto) return letto;
    // «333 1234567 / 081 7594411»: due numeri attaccati dalla barra, si prende il primo
    for (const parte of pezzo.split("/")) {
      const p = leggiUno(parte);
      if (p) return p;
    }
  }
  return null;
}

/** Un solo numero: cifre e prefisso. null se non sta nelle lunghezze possibili. */
function leggiUno(pezzo: string): string | null {
  const piu = pezzo.trimStart().startsWith("+");
  let cifre = pezzo.replace(/\D+/g, "");
  if (!cifre) return null;
  if (!piu && cifre.startsWith("00")) cifre = cifre.slice(2);
  else if (!piu && !cifre.startsWith("39")) cifre = `39${cifre}`;
  // un numero italiano sta fra 11 e 13 cifre col prefisso; fuori da 8-15 non si indovina
  if (cifre.length < 8 || cifre.length > 15) return null;
  return cifre;
}

/** Come si legge il numero nel riquadro, per controllarlo prima di inviare. */
export function numeroLeggibile(cifre: string): string {
  if (cifre.startsWith("39")) return `+39 ${cifre.slice(2)}`;
  return `+${cifre}`;
}

const riferimento = (d: DocumentoWhatsApp) => {
  const n = d.numero == null ? "" : numeroDocumento(d);
  const data = dataIt(d.data_documento);
  return [n ? `n. ${n}` : "", data ? `del ${data}` : ""].filter(Boolean).join(" ");
};

/** Il messaggio: breve, con il riferimento del documento e il link per scaricare il PDF. */
export function testoWhatsApp(
  d: DocumentoWhatsApp,
  azienda: Pick<DatiAzienda, "denominazione"> & { nome_breve?: string },
  link: string,
): string {
  const rif = riferimento(d);
  return [
    "Buongiorno,",
    `${NOME[d.tipo].articolo} ${NOME[d.tipo].nome}${rif ? ` ${rif}` : ""} si scarica da qui:`,
    link,
    ...(d.oggetto?.trim() ? ["", `Oggetto: ${d.oggetto.trim()}`] : []),
    ...(d.pagamento?.trim() ? ["", d.pagamento.trim()] : []),
    "",
    `Il collegamento resta valido ${GIORNI_LINK} giorni.`,
    "",
    nomeNeiMessaggi(azienda),
  ].join("\n");
}

/**
 * I due pezzi variabili del modello approvato da Meta per l'invio diretto (vedi `whatsapp-diretto.ts`):
 * che cosa si manda («il preventivo n. 12/2026 del 23/12/2026») e una riga in più col collegamento e il pagamento.
 * Niente a capo: WhatsApp non li accetta nei parametri di un modello.
 */
export function partiPerModello(d: DocumentoWhatsApp, link: string): { cosa: string; riga: string } {
  const rif = riferimento(d);
  const una = (t: string) => t.replace(/\s+/g, " ").trim();
  return {
    cosa: una(`${NOME[d.tipo].articolo} ${NOME[d.tipo].nome}${rif ? ` ${rif}` : ""}${d.oggetto?.trim() ? ` (${d.oggetto.trim()})` : ""}`),
    riga: una(`Può scaricarlo anche da qui per ${GIORNI_LINK} giorni: ${link}${d.pagamento?.trim() ? ` — ${d.pagamento.trim()}` : ""}`),
  };
}

/**
 * I modi per aprire la chat del destinatario col messaggio già scritto.
 * - app: il protocollo di WhatsApp, lo gestisce il sistema operativo. È l'unico che funziona
 *   sempre, anche dentro l'anteprima: non è una pagina, quindi nessuna regola del browser lo blocca.
 * - web: WhatsApp Web, per chi non ha l'applicazione sul computer.
 * Non si usa più wa.me: rimanda ad api.whatsapp.com, che si rifiuta di aprirsi da una pagina
 * con restrizioni (ERR_BLOCKED_BY_RESPONSE) come l'anteprima dentro il riquadro.
 */
export function linkWhatsApp(cifre: string, testo: string, dove: "app" | "web" = "app"): string {
  const coda = `phone=${cifre}&text=${encodeURIComponent(testo)}`;
  return dove === "app" ? `whatsapp://send?${coda}` : `https://web.whatsapp.com/send?${coda}`;
}

/** Dove finisce il PDF: una cartella per anno, col nome del file e l'ora, così non si sovrascrive. */
export function percorsoPdf(nomeFile: string, adesso = new Date()): string {
  const pulito = nomeFile.replace(/[^\w.-]+/g, "_");
  return `${adesso.getFullYear()}/${adesso.getTime()}_${pulito}`;
}

/**
 * Il sito da cui il cliente scarica: il collegamento che riceve è quello dell'azienda.
 * Risponde la pagina `/d/:codice` dell'app (DocumentoPubblico.tsx), che senza login chiede
 * alla funzione gestionale-documento un indirizzo firmato e ci porta il cliente.
 */
export const SITO = "https://flow.tecnofra.it";

/** Un codice che non si indovina, per il collegamento pubblico. */
function codiceCollegamento(): string {
  const b = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Carica il PDF e restituisce il collegamento da mandare al cliente.
 * Il magazzino non è pubblico: il file si raggiunge solo passando per il sito, che chiede alla
 * funzione un indirizzo firmato di pochi minuti. Il collegamento del cliente scade da solo.
 */
export async function caricaPdf(nomeFile: string, pdf: Uint8Array, documentoId?: string | null): Promise<string> {
  const percorso = percorsoPdf(nomeFile);
  const su = await db.storage.from(BUCKET).upload(percorso, pdf, { contentType: "application/pdf", upsert: false });
  if (su.error) throw new Error(`Non riesco a caricare il PDF: ${su.error.message}`);

  const codice = codiceCollegamento();
  const scade = new Date(Date.now() + GIORNI_LINK * 24 * 60 * 60 * 1000).toISOString();
  const riga = await db.from("gest_link_documenti").insert({
    codice, percorso, nome_file: nomeFile, documento_id: documentoId ?? null, scade_il: scade,
  });
  if (riga.error) throw new Error(`Non riesco a creare il collegamento: ${riga.error.message}`);
  return `${SITO}/d/${codice}`;
}

/** Una riga della cronologia WhatsApp di un documento. */
export type InvioWhatsApp = {
  quando: string;
  /** Numero del destinatario, solo cifre col prefisso; null se la chat non è mai stata aperta. */
  numero: string | null;
  /** `aperto`: WhatsApp è stato aperto col messaggio pronto (l'invio lo conferma la persona) oppure il messaggio è partito dal Gestionale (canale `api`). `preparato`: c'è solo il collegamento al PDF. */
  stato: "aperto" | "preparato";
  canale: "app" | "web" | "api" | null;
};

/**
 * Mette insieme le aperture di WhatsApp e i collegamenti preparati: un collegamento che è servito
 * ad aprire una chat non si ripete, uno rimasto senza apertura compare come «preparato». Dal più recente.
 */
export function cronologiaWhatsApp(
  aperture: { creato_il: string; numero: string; canale: "app" | "web" | "api"; link_codice: string | null }[],
  collegamenti: { creato_il: string; codice: string }[],
): InvioWhatsApp[] {
  const usati = new Set(aperture.map((a) => a.link_codice).filter(Boolean));
  return [
    ...aperture.map((a): InvioWhatsApp => ({ quando: a.creato_il, numero: a.numero, stato: "aperto", canale: a.canale })),
    ...collegamenti.filter((c) => !usati.has(c.codice)).map((c): InvioWhatsApp => ({ quando: c.creato_il, numero: null, stato: "preparato", canale: null })),
  ].sort((a, b) => b.quando.localeCompare(a.quando));
}

/** Il codice del collegamento dentro l'indirizzo mandato al cliente (`…/d/<codice>`). */
export const codiceDelCollegamento = (url: string | null): string | null => url?.match(/\/d\/([A-Za-z0-9_-]+)$/)?.[1] ?? null;

/** La cronologia WhatsApp di un documento. Elenco vuoto se non si può leggere. */
export async function invDelDocumentoWhatsApp(documentoId: string): Promise<InvioWhatsApp[]> {
  const [aperture, collegamenti] = await Promise.all([
    db.from("gest_whatsapp_invii").select("creato_il, numero, canale, link_codice").eq("documento_id", documentoId).order("creato_il", { ascending: false }).limit(50),
    db.from("gest_link_documenti").select("creato_il, codice").eq("documento_id", documentoId).order("creato_il", { ascending: false }).limit(50),
  ]);
  return cronologiaWhatsApp(aperture.error ? [] : aperture.data, collegamenti.error ? [] : collegamenti.data);
}

/**
 * Segna che WhatsApp è stato aperto col messaggio pronto per questo numero. Registro di sola aggiunta.
 * Non ferma l'apertura della chat: se non si riesce a scrivere, l'invio prosegue e la riga manca.
 */
export async function registraInvioWhatsApp(v: { documentoId: string; numero: string; canale: "app" | "web"; link: string | null }): Promise<boolean> {
  const { error } = await db.from("gest_whatsapp_invii").insert({
    documento_id: v.documentoId, numero: v.numero, canale: v.canale, link_codice: codiceDelCollegamento(v.link),
  });
  return !error;
}
