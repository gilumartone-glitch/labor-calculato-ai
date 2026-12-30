/**
 * Scheda del cliente o del fornitore: si apre da qualunque punto (anche dalla causale di una voce della Contabilità)
 * e raccoglie dati, estratto conto, documenti, solleciti e posta. Qui stanno le regole e le letture; niente scrive.
 */
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
const FUNZIONE = "gestionale-invia-email";

/* ---------- apertura da qualunque punto ---------- */
const EVENTO = "gestionale:scheda-anagrafica";
export const apriSchedaAnagrafica = (anagraficaId: string): void => { window.dispatchEvent(new CustomEvent(EVENTO, { detail: anagraficaId })); };
export const ascoltaSchedaAnagrafica = (fn: (anagraficaId: string) => void): (() => void) => {
  const h = (e: Event) => { const id = (e as CustomEvent<string>).detail; if (id) fn(id); };
  window.addEventListener(EVENTO, h);
  return () => window.removeEventListener(EVENTO, h);
};

/* ---------- a chi appartiene una voce della Contabilità ---------- */
/** Nome ridotto all'osso per il confronto: senza maiuscole, accenti, punteggiatura e spazi doppi. */
export const nomeNudo = (s: string): string =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " e ").replace(/[^a-z0-9]+/g, " ").trim();

export type RiferimentiVoci = { perVoce: Map<string, string>; perNome: Map<string, string> };
export const NESSUN_RIFERIMENTO: RiferimentiVoci = { perVoce: new Map(), perNome: new Map() };

/** Mette insieme i collegamenti: voce → scheda (dalla scadenza collegata) e nome → scheda (solo i nomi che indicano una scheda sola). */
export function componiRiferimenti(
  collegate: { contabilita_movimento_id: string | null; anagrafica_id: string | null }[],
  anagrafiche: { id: string; ragione_sociale: string }[],
): RiferimentiVoci {
  const perVoce = new Map<string, string>();
  for (const c of collegate) if (c.contabilita_movimento_id && c.anagrafica_id) perVoce.set(String(c.contabilita_movimento_id), c.anagrafica_id);
  const perNome = new Map<string, string>();
  const doppi = new Set<string>();
  for (const a of anagrafiche) {
    const n = nomeNudo(a.ragione_sociale);
    if (n.length < 3 || doppi.has(n)) continue;
    if (perNome.has(n) && perNome.get(n) !== a.id) { perNome.delete(n); doppi.add(n); } else perNome.set(n, a.id);
  }
  return { perVoce, perNome };
}

/** La scheda di una voce: prima il collegamento vero con lo scadenzario, poi il nome identico a una scheda. */
export function anagraficaDellaVoce(rif: RiferimentiVoci, voce: { id: string; description: string }): string | null {
  return rif.perVoce.get(voce.id) ?? rif.perNome.get(nomeNudo(voce.description)) ?? null;
}

let cache: RiferimentiVoci | null = null;
let inCorso: Promise<RiferimentiVoci> | null = null;
const ascoltatori = new Set<(r: RiferimentiVoci) => void>();

async function tutte<T>(tabella: string, colonne: string, filtro: (q: any) => any): Promise<T[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const righe: T[] = [];
  for (let da = 0; ; da += 1000) {
    const { data, error } = await filtro(db.from(tabella).select(colonne)).order("id").range(da, da + 999);
    if (error) throw new Error(error.message);
    righe.push(...(data as T[]));
    if (!data || data.length < 1000) break;
  }
  return righe;
}

/** Legge i collegamenti. Chi non entra nel Gestionale non riceve niente e le voci restano com'erano. */
export async function caricaRiferimentiVoci(forza = false): Promise<RiferimentiVoci> {
  if (cache && !forza) return cache;
  if (!inCorso) {
    inCorso = (async () => {
      try {
        const [collegate, anagrafiche] = await Promise.all([
          tutte<{ contabilita_movimento_id: string | null; anagrafica_id: string | null }>("gest_scadenze", "id, contabilita_movimento_id, anagrafica_id", (q) => q.not("contabilita_movimento_id", "is", null).is("annullata_il", null)),
          tutte<{ id: string; ragione_sociale: string }>("gest_anagrafiche", "id, ragione_sociale", (q) => q.is("archiviato_il", null)),
        ]);
        cache = componiRiferimenti(collegate, anagrafiche);
      } catch { cache = NESSUN_RIFERIMENTO; }
      inCorso = null;
      ascoltatori.forEach((f) => f(cache!));
      return cache!;
    })();
  }
  return inCorso;
}

export function useRiferimentiVoci(): RiferimentiVoci {
  const [rif, setRif] = useState<RiferimentiVoci>(cache ?? NESSUN_RIFERIMENTO);
  useEffect(() => {
    ascoltatori.add(setRif);
    void caricaRiferimentiVoci().then(setRif);
    return () => { ascoltatori.delete(setRif); };
  }, []);
  return rif;
}

/* ---------- contenuto della scheda ---------- */
export type DocumentoScheda = { id: string; origine: "gestionale" | "archivio"; tipo: string; numero: string; data: string; totale: number; stato: string };

const NOME_TIPO: Record<string, string> = {
  preventivo: "Preventivo", ordine: "Conferma d'ordine", ddt: "DDT", fattura: "Fattura", nota_credito: "Nota di credito",
  ddt_fornitore: "DDT fornitore", fattura_fornitore: "Fattura fornitore", nota_credito_fornitore: "Nota di credito fornitore", ordine_fornitore: "Ordine a fornitore",
};
export const nomeTipoDocumento = (tipo: string): string => NOME_TIPO[tipo] ?? tipo.replace(/_/g, " ");

/** Tutti i documenti di una scheda: quelli nati nel Gestionale e le fatture dell'archivio (Mexal e portale), dal più recente. */
export async function documentiDellaScheda(anagraficaId: string): Promise<DocumentoScheda[]> {
  const [gest, arch] = await Promise.all([
    db.from("gest_documenti").select("id, tipo, numero, serie, anno, data, totale, stato").eq("anagrafica_id", anagraficaId).order("data", { ascending: false }).limit(500),
    db.from("gest_fatture_storiche").select("id, direzione, nota_credito, numero, data, totale").eq("anagrafica_id", anagraficaId).order("data", { ascending: false }).limit(1000),
  ]);
  const righe: DocumentoScheda[] = [];
  for (const d of (gest.data ?? []) as { id: string; tipo: string; numero: number | null; serie: string | null; anno: number | null; data: string; totale: number; stato: string }[]) {
    if (d.stato === "annullato" && d.numero == null) continue;
    righe.push({ id: d.id, origine: "gestionale", tipo: nomeTipoDocumento(d.tipo), numero: d.numero == null ? "bozza" : `${d.numero}${d.serie ? `/${d.serie}` : ""}/${d.anno ?? ""}`, data: d.data, totale: Number(d.totale) || 0, stato: d.stato });
  }
  for (const f of (arch.data ?? []) as { id: string; direzione: string; nota_credito: boolean; numero: string; data: string; totale: number }[]) {
    righe.push({ id: f.id, origine: "archivio", tipo: `${f.nota_credito ? "Nota di credito" : "Fattura"} ${f.direzione === "ricevuta" ? "ricevuta" : "emessa"}`, numero: f.numero, data: f.data, totale: Number(f.totale) || 0, stato: "archivio" });
  }
  return righe.sort((a, b) => b.data.localeCompare(a.data));
}

export type EmailRegistrata = { id: number; contesto: string; mittente: string; destinatari: string[]; copia: string[]; oggetto: string; testo: string; allegato_nome: string | null; esito: "inviata" | "errore"; errore: string | null; creato_il: string };

/** Le email spedite dal Gestionale a questa scheda. */
export async function emailInviateAllaScheda(anagraficaId: string): Promise<EmailRegistrata[]> {
  const { data, error } = await db.from("gest_email_inviate")
    .select("id, contesto, mittente, destinatari, copia, oggetto, testo, allegato_nome, esito, errore, creato_il")
    .eq("anagrafica_id", anagraficaId).order("creato_il", { ascending: false }).limit(200);
  return error ? [] : (data as EmailRegistrata[]);
}

export type SollecitoScheda = { id: number; numero_avviso: number; totale: number; destinatari: string[]; creato_il: string };
export async function sollecitiDellaScheda(anagraficaId: string): Promise<SollecitoScheda[]> {
  const { data, error } = await db.from("gest_solleciti").select("id, numero_avviso, totale, destinatari, creato_il").eq("anagrafica_id", anagraficaId).order("creato_il", { ascending: false }).limit(200);
  return error ? [] : (data as SollecitoScheda[]).map((s) => ({ ...s, totale: Number(s.totale) }));
}

/* ---------- posta della casella (ricevuta e inviata) ---------- */
export type MessaggioPosta = { casella: string; cartella: string; uid: number; data: string; da: string; a: string[]; oggetto: string; ricevuto: boolean };
export type MessaggioLetto = MessaggioPosta & { testo: string; allegati: string[] };

async function chiama<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(FUNZIONE, { body });
  if (error) {
    let motivo = error.message;
    try { const corpo = await (error as { context?: Response }).context?.json(); if (corpo?.error) motivo = corpo.error; } catch { /* resta il messaggio generico */ }
    throw new Error(motivo);
  }
  if (data?.error) throw new Error(data.error);
  return data as T;
}

/** I messaggi scambiati con gli indirizzi della scheda, letti dalle caselle aziendali. `avvisi`: le caselle che non hanno risposto. */
export const postaDellaScheda = (anagraficaId: string): Promise<{ messaggi: MessaggioPosta[]; indirizzi: string[]; avvisi: string[] }> =>
  chiama({ azione: "posta_elenco", anagrafica_id: anagraficaId });

export const leggiMessaggio = (anagraficaId: string, m: Pick<MessaggioPosta, "casella" | "cartella" | "uid">): Promise<MessaggioLetto> =>
  chiama({ azione: "posta_leggi", anagrafica_id: anagraficaId, casella: m.casella, cartella: m.cartella, uid: m.uid });

/** Un messaggio libero al cliente o al fornitore, dalla casella scelta. Resta nel registro delle email della scheda. */
export async function scriviAllaScheda(m: { anagrafica_id: string; da: string; a: string[]; cc: string[]; oggetto: string; testo: string }): Promise<void> {
  const esito = await chiama<{ inviata?: boolean }>({ azione: "invia", contesto: "messaggio", ...m });
  if (!esito?.inviata) throw new Error("Il server non ha confermato l'invio.");
}

/** Oggetto della risposta: un solo «Re:» davanti. */
export const oggettoRisposta = (oggetto: string): string => `Re: ${oggetto.replace(/^(\s*(re|r|ris)\s*:\s*)+/i, "").trim()}`;

/** Gli indirizzi di una scheda (email e PEC possono contenerne più d'uno, separati da virgole o punti e virgola). */
export function indirizziScheda(a: { email?: string | null; pec?: string | null }): string[] {
  const trovati = `${a.email ?? ""} ${a.pec ?? ""}`.toLowerCase().match(/[^\s<>"',;]+@[^\s<>"',;]+\.[^\s<>"',;]+/g) ?? [];
  return [...new Set(trovati)];
}
