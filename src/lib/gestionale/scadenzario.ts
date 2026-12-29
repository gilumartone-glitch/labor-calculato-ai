import type { ScadenzarioMexal } from "./mexal-export";
import { supabase } from "@/integrations/supabase/client";
import type { TipoDocumento } from "./documenti";

// Accesso tipizzato a mano: vedi nota in ./api.ts
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const esito = <T,>(res: { data: T | null; error: { message: string } | null }): T => {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
};
const num = (v: unknown): number => (v == null ? 0 : Number(v));
const arrotonda2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/* ------------------------------------------------------------------ */
/* Condizioni di pagamento                                             */
/* ------------------------------------------------------------------ */
export type Rata = { giorni: number; percentuale: number };

export type CondizionePagamento = {
  id: string;
  codice: string;
  descrizione: string;
  modalita: string | null;
  rate: Rata[];
  fine_mese: boolean;
};

export type DatiCondizione = Omit<CondizionePagamento, "id">;

/**
 * Da "30/60/90" a tre rate uguali; da "0" a rata unica a vista.
 * L'ultima rata prende il resto, così le percentuali sommano 100.
 */
export function rateDaGiorni(testo: string): Rata[] | null {
  const parti = testo.split(/[/,;\s]+/).map((p) => p.trim()).filter((p) => p !== "");
  if (parti.length === 0) return null;
  const giorni = parti.map((p) => Number(p));
  if (giorni.some((g) => !Number.isInteger(g) || g < 0)) return null;
  const quota = Math.floor(10000 / giorni.length) / 100;
  return giorni.map((g, i) => ({
    giorni: g,
    percentuale: i === giorni.length - 1 ? arrotonda2(100 - quota * (giorni.length - 1)) : quota,
  }));
}

export const giorniDaRate = (rate: Rata[]): string => rate.map((r) => r.giorni).join("/");

const fineMese = (iso: string): string => {
  const [a, m] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
};

const piuGiorni = (iso: string, giorni: number): string => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + giorni);
  return d.toISOString().slice(0, 10);
};

/** Anteprima delle scadenze di un documento, calcolate come le calcola il database alla conferma. */
export function anteprimaScadenze(totale: number, dataBase: string, condizione: Pick<CondizionePagamento, "rate" | "fine_mese"> | null): { data: string; importo: number }[] {
  const rate = condizione?.rate?.length ? condizione.rate : [{ giorni: 0, percentuale: 100 }];
  let assegnato = 0;
  return rate.map((r, i) => {
    const importo = i === rate.length - 1 ? arrotonda2(totale - assegnato) : arrotonda2((totale * r.percentuale) / 100);
    assegnato = arrotonda2(assegnato + importo);
    const data = piuGiorni(dataBase, r.giorni);
    return { data: condizione?.fine_mese ? fineMese(data) : data, importo };
  });
}

export async function elencoCondizioni(): Promise<CondizionePagamento[]> {
  return esito<CondizionePagamento[]>(
    await db.from("gest_condizioni_pagamento").select("id, codice, descrizione, modalita, rate, fine_mese").is("archiviato_il", null).order("descrizione"),
  );
}

export async function salvaCondizione(dati: DatiCondizione, id?: string): Promise<CondizionePagamento> {
  const q = id
    ? db.from("gest_condizioni_pagamento").update(dati).eq("id", id)
    : db.from("gest_condizioni_pagamento").insert(dati);
  return esito<CondizionePagamento>(await q.select("id, codice, descrizione, modalita, rate, fine_mese").single());
}

export async function archiviaCondizione(id: string): Promise<void> {
  esito(await db.from("gest_condizioni_pagamento").update({ archiviato_il: new Date().toISOString() }).eq("id", id));
}

/* ------------------------------------------------------------------ */
/* Scadenze e pagamenti                                                */
/* ------------------------------------------------------------------ */
export type Verso = "incasso" | "pagamento";
export type StatoScadenza = "aperta" | "parziale" | "scaduta" | "saldata";

export type Scadenza = {
  id: string;
  /** null per le rate arrivate da Mexal, che non nascono da un documento del Gestionale */
  documento_id: string | null;
  origine?: "documento" | "mexal";
  anagrafica_id: string | null;
  verso: Verso;
  numero_rata: number;
  data_scadenza: string;
  importo: number;
  modalita: string | null;
  note: string | null;
  documento_tipo: TipoDocumento;
  documento_numero: number | null;
  documento_anno: number | null;
  documento_serie: string;
  documento_data: string;
  riferimento_esterno: string | null;
  ragione_sociale: string | null;
  pagato: number;
  residuo: number;
  ultimo_pagamento: string | null;
  stato: StatoScadenza;
  /** true se la scadenza ha la sua voce «in competenza» nella Contabilità */
  in_contabilita: boolean;
};

export type Pagamento = {
  id: number;
  scadenza_id: string;
  data: string;
  importo: number;
  modalita: string | null;
  conto: string | null;
  origine: "manuale" | "banca";
  nota: string | null;
  storno_di: number | null;
  creato_il: string;
};

export async function elencoScadenze(): Promise<Scadenza[]> {
  const tutte: Scadenza[] = [];
  const PAGINA = 1000;
  for (let da = 0; ; da += PAGINA) {
    const pagina = esito<Scadenza[]>(
      await db.from("gest_scadenzario").select("*").order("data_scadenza").order("id").range(da, da + PAGINA - 1),
    );
    tutte.push(...pagina);
    if (pagina.length < PAGINA) break;
  }
  return tutte.map((s) => ({ ...s, importo: num(s.importo), pagato: num(s.pagato), residuo: num(s.residuo) }));
}

export async function elencoPagamenti(scadenzaId: string): Promise<Pagamento[]> {
  const righe = esito<Pagamento[]>(await db.from("gest_pagamenti").select("*").eq("scadenza_id", scadenzaId).order("id"));
  return righe.map((p) => ({ ...p, importo: num(p.importo) }));
}

/**
 * Registra un incasso o un pagamento e restituisce il residuo della scadenza.
 * Sulle scadenze collegate alla Contabilità da qui passano solo i contanti: i movimenti
 * in banca arrivano dall'associazione fatta in Contabilità → Conti.
 */
export async function registraPagamento(p: { scadenzaId: string; importo: number; data: string; conto: string; modalita?: string | null; nota?: string | null }): Promise<number> {
  return num(esito<number>(await db.rpc("gest_registra_pagamento", {
    _scadenza_id: p.scadenzaId, _importo: p.importo, _data: p.data, _conto: p.conto, _modalita: p.modalita ?? null, _nota: p.nota ?? null,
  })));
}

/** Crea la voce in competenza di una scadenza rimasta fuori dalla Contabilità. false = anno contabile non ancora aperto. */
export async function collegaScadenza(scadenzaId: string): Promise<boolean> {
  return Boolean(esito<boolean>(await db.rpc("gest_collega_scadenza", { _scadenza_id: scadenzaId })));
}

/** Recupera le associazioni bancarie non ancora riportate sulle scadenze. Restituisce quante. */
export async function riallineaBanca(): Promise<number> {
  return num(esito<number>(await db.rpc("gest_riallinea_banca")));
}

export async function stornaPagamento(pagamentoId: number): Promise<void> {
  esito(await db.rpc("gest_storna_pagamento", { _pagamento_id: pagamentoId, _nota: null }));
}

export async function spostaScadenza(id: string, dati: { data_scadenza: string; modalita: string | null; note: string | null }): Promise<void> {
  esito(await db.from("gest_scadenze").update(dati).eq("id", id));
}

/** Totali per il riepilogo in testa allo scadenzario. */
export function riepilogoScadenze(scadenze: Scadenza[]) {
  const t = { daIncassare: 0, incassiScaduti: 0, daPagare: 0, pagamentiScaduti: 0 };
  for (const s of scadenze) {
    if (s.stato === "saldata") continue;
    if (s.verso === "incasso") {
      t.daIncassare += s.residuo;
      if (s.stato === "scaduta") t.incassiScaduti += s.residuo;
    } else {
      t.daPagare += s.residuo;
      if (s.stato === "scaduta") t.pagamentiScaduti += s.residuo;
    }
  }
  return {
    daIncassare: arrotonda2(t.daIncassare), incassiScaduti: arrotonda2(t.incassiScaduti),
    daPagare: arrotonda2(t.daPagare), pagamentiScaduti: arrotonda2(t.pagamentiScaduti),
  };
}

// ---- Rate aperte portate da Mexal ----------------------------------------

/** Trasforma le rate lette dalla stampa di Mexal nelle righe da importare, ognuna con una chiave che ne impedisce il doppione. */
export function rateDaImportare(scadenzario: ScadenzarioMexal) {
  const viste = new Map<string, number>();
  return scadenzario.rate.map((r) => {
    const documento = `${r.tipo_documento}${r.serie ?? ""}/${r.numero}`;
    const base = ["mexal", scadenzario.verso, r.conto, documento, r.data_documento ?? "", r.scadenza, r.importo.toFixed(2)].join("|");
    const k = (viste.get(base) ?? 0) + 1;
    viste.set(base, k);
    return {
      chiave: `${base}|${k}`, verso: scadenzario.verso, conto: r.conto, nome: r.nome, scadenza: r.scadenza, importo: r.importo,
      riferimento: `${r.tipo_documento} ${r.numero}${r.serie && r.serie !== "1" ? `/${r.serie}` : ""}`.trim(), riferimento_data: r.data_documento ?? "", modalita: r.pagamento,
    };
  });
}

/** Porta nello scadenzario le rate aperte di Mexal. Restituisce quante sono entrate: quelle già presenti non si ripetono. */
export async function importaRateMexal(scadenzario: ScadenzarioMexal): Promise<{ importate: number; giaPresenti: number }> {
  const rate = rateDaImportare(scadenzario);
  let importate = 0;
  for (let i = 0; i < rate.length; i += 200) importate += Number(esito(await db.rpc("gest_importa_rate_mexal", { _rate: rate.slice(i, i + 200) })));
  return { importate, giaPresenti: rate.length - importate };
}

export type RataMexalNelGestionale = { id: string; chiave_esterna: string | null; intestatario: string | null; riferimento: string | null; data_scadenza: string; importo: number };

/** Le rate di Mexal ancora vive nello scadenzario (non annullate), per un verso. */
export async function rateMexalNelGestionale(verso: Verso): Promise<RataMexalNelGestionale[]> {
  const tutte: RataMexalNelGestionale[] = [];
  for (let da = 0; ; da += 1000) {
    const righe = (esito(await db.from("gest_scadenze").select("id, chiave_esterna, intestatario, riferimento, data_scadenza, importo")
      .eq("origine", "mexal").eq("verso", verso).is("annullata_il", null).order("data_scadenza").order("id").range(da, da + 999)) ?? []) as RataMexalNelGestionale[];
    tutte.push(...righe.map((r) => ({ ...r, importo: Number(r.importo) })));
    if (righe.length < 1000) break;
  }
  return tutte;
}

/**
 * Le rate di Mexal che il Gestionale tiene aperte ma che nella stampa nuova non ci sono più:
 * in Mexal sono state incassate, pagate o spostate. Vale solo per una stampa completa (senza filtri).
 */
export function rateNonPiuInMexal(scadenzario: ScadenzarioMexal, nelGestionale: RataMexalNelGestionale[]): RataMexalNelGestionale[] {
  const inStampa = new Set(rateDaImportare(scadenzario).map((r) => r.chiave));
  return nelGestionale.filter((r) => r.chiave_esterna && r.chiave_esterna.startsWith(`mexal|${scadenzario.verso}|`) && !inStampa.has(r.chiave_esterna));
}

/** Chiude (annulla, restano in archivio) le rate non più aperte in Mexal. Quelle con incassi o pagamenti nel Gestionale restano dove sono. */
export async function chiudiRateNonPiuInMexal(rate: RataMexalNelGestionale[]): Promise<{ chiuse: number; rimaste: { rata: RataMexalNelGestionale; motivo: string }[] }> {
  let chiuse = 0;
  const rimaste: { rata: RataMexalNelGestionale; motivo: string }[] = [];
  for (const rata of rate) {
    try { await annullaRataMexal(rata.id); chiuse += 1; }
    catch (e) { rimaste.push({ rata, motivo: e instanceof Error ? e.message : String(e) }); }
  }
  return { chiuse, rimaste };
}

/** Annulla una rata di Mexal importata per errore (resta in archivio). Non si può se ha incassi o pagamenti. */
export async function annullaRataMexal(scadenzaId: string): Promise<void> {
  esito(await db.rpc("gest_annulla_rata_mexal", { _scadenza_id: scadenzaId }));
}
