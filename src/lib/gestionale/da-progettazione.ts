import { num } from "@/lib/format";
import { CODICE_TRASPORTO, REPARTO_SPEDIZIONE, eTrasporto } from "./trasporto";
import type { Catalog, DepartmentState, DepartmentTotals, PieceLine, SubProject } from "@/components/calculator/types";
import { pieceTotal } from "@/lib/piece";
import { laboratoryMinimumByPiece } from "@/lib/laboratory-minimum";
import type { CustomerType } from "@/lib/pricing";
import { getProductWorks } from "@/components/calculator/types";
import type { AliquotaIva, RigaBozza } from "./documenti";
import { chiavePezzo, dettagliScheda, misureScheda, schedaDaPezzo, type SchedaTecnica } from "./scheda-tecnica";
import { supabase } from "@/integrations/supabase/client";
import type { VoceReparto } from "@/lib/falegnameria-preventivo";
import { confermaDocumento, creaDocumento, importoRiga, modificaConfermato, numeroDocumento, salvaBozza, trasformaDocumento, type Anagrafica, type Documento, type Testata } from "./documenti";
import { pctSconto, scontoRiga, type Sconti } from "@/lib/sconti";

/**
 * Riepilogo di una scheda di Progettazione, così come lo mostra il «Riepilogo generale»:
 * stessi dati che alimentano la stampa del preventivo cliente.
 */
/** Un prodotto venduto a magazzino: nome, caratteristiche (variante), unità di misura, quantità e prezzo all'unità. */
export type VoceVendita = { nome: string; variante: string | null; um: string | null; quantita: number; prezzo: number; /** immagine del prodotto (stampa 3D): va sul documento sotto la riga */ schede?: SchedaTecnica[] };

export type RiepilogoProgetto = {
  jobName: string;
  quantity: number;
  margin: number;
  vat: number;
  applyVat: boolean;
  /** `catalog`: il listino del reparto, per i nomi e i colori delle lavorazioni nel disegno */
  departments: { key: string; label: string; totals: DepartmentTotals; state?: DepartmentState; catalog?: Catalog; /** listino applicato al reparto: rivenditore o cliente finale */ customer?: CustomerType; /** reparto Vendite: i prodotti venduti, con il prezzo all'unità di misura (prima del margine) */ vendite?: VoceVendita[]; /** reparti che preparano da sé le righe del preventivo (Falegnameria): prezzo = totale della riga, margine compreso */ voci?: VoceReparto[] }[];
  subProjects?: SubProject[];
  deptMargins?: Record<string, number>;
  /** Sconti scelti nel Riepilogo: uno per reparto e uno finale su tutto. Sul documento si leggono riga per riga. */
  sconti?: Sconti;
};

export type PreventivoDaProgetto = {
  oggetto: string | null;
  righe: RigaBozza[];
  /** Imponibile atteso: coincide al centesimo con il «netto» del Riepilogo generale. */
  netto: number;
  /** Aliquota non trovata tra quelle del Gestionale: le righe restano senza IVA e va scelta a mano. */
  aliquotaMancante: number | null;
  /** aliquota applicata alle righe e IVA che ne risulta (0 se l'aliquota manca nel Gestionale) */
  percentualeIva: number;
  iva: number;
};

const arrotonda2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const arrotonda4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;

/** Peso del pezzo per ripartire il totale pezzi del reparto: il suo prezzo di listino; se non si riesce a calcolare, le copie. */
function pesoPezzo(pezzo: PieceLine, listino: Catalog | undefined, cliente: CustomerType | undefined): number {
  try {
    const v = listino ? pieceTotal(pezzo, listino, cliente) : 0;
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch { return 0; }
}

type Voce = { descrizione: string; dettagli: string | null; um: string | null; quantita: number; costo: number; tipo: "lavorazione" | "libera"; schede?: SchedaTecnica[]; codice?: string };

/** La stessa ripartizione dei pezzi nel riepilogo interno e nel preventivo. */
export function costiPezziReparto(d: RiepilogoProgetto["departments"][number]): number[] {
  const pezzi = d.state?.pieces ?? [];
  const totale = Number(d.totals.pieces) || 0;
  if (!pezzi.length || totale <= 0) return pezzi.map(() => 0);
  const minimo = d.key === "stampa" && d.catalog ? laboratoryMinimumByPiece(pezzi, d.catalog, d.customer) : new Map<string, number>();
  let pesi = pezzi.map(p => pesoPezzo(p, d.catalog, d.customer) + (minimo.get(p.id) ?? 0));
  if (pesi.some(x => x <= 0)) pesi = pezzi.map(p => Number(p.quantity) > 0 ? Number(p.quantity) : 1);
  const somma = pesi.reduce((a, x) => a + x, 0);
  return pesi.map(peso => totale * peso / somma);
}

/**
 * Le voci di un reparto, una per una: ogni pezzo (i pezzi identici si sommano), ogni materiale,
 * ogni lavorazione, ogni trasporto. I costi dei pezzi sono la ripartizione del totale pezzi del reparto
 * in proporzione al prezzo di ciascuno, così la somma resta quella di Progettazione.
 */
function vociReparto(d: RiepilogoProgetto["departments"][number]): Voce[] {
  const st = d.state;
  const voci: Voce[] = [];
  // Vendite: una riga per prodotto, con le sue caratteristiche e il prezzo all'unità di misura
  for (const v of d.vendite ?? []) {
    if (!(v.quantita > 0)) continue;
    voci.push({ descrizione: v.nome.trim() || "Vendita", dettagli: v.variante?.trim() || null, um: v.um?.trim() || null, quantita: v.quantita, costo: v.quantita * (Number(v.prezzo) || 0), tipo: "libera", ...(v.schede?.length ? { schede: v.schede } : {}), ...(d.key === REPARTO_SPEDIZIONE ? { codice: CODICE_TRASPORTO } : {}) });
  }
  for (const v of d.voci ?? []) {
    if (!(v.quantita > 0) || !(v.prezzo > 0)) continue;
    voci.push({ descrizione: v.descrizione, dettagli: v.dettagli, um: v.um, quantita: v.quantita, costo: v.prezzo, tipo: "libera" });
  }
  if (!st) return voci;

  const pezzi = st.pieces ?? [];
  const totalePezzi = Number(d.totals.pieces) || 0;
  if (pezzi.length > 0 && totalePezzi > 0) {
    const costi = costiPezziReparto(d);
    const uniti = new Map<string, Voce>();
    pezzi.forEach((p, i) => {
      const scheda = schedaDaPezzo(p, d.label, d.catalog);
      const chiave = chiavePezzo(scheda);
      const costo = costi[i];
      const gia = uniti.get(chiave);
      if (gia) {
        // stesso pezzo: una riga sola, con le copie sommate
        gia.quantita += scheda.quantita; gia.costo += costo;
        gia.schede = [{ ...gia.schede![0], quantita: gia.quantita }];
      } else {
        uniti.set(chiave, {
          descrizione: `${scheda.titolo} — ${misureScheda(scheda)}`, dettagli: dettagliScheda(scheda).join("\n") || null,
          um: "pz", quantita: scheda.quantita, costo, tipo: "lavorazione", schede: [scheda],
        });
      }
    });
    voci.push(...uniti.values());
  }
  for (const m of st.materials ?? []) {
    const costo = m.quantity * m.unitCost;
    if (costo <= 0) continue;
    const specifiche = [m.color ? `Colore ${m.color}` : "", m.fireproof ? `Ignifugo ${m.fireproof}` : ""].filter(Boolean).join(" · ");
    voci.push({ descrizione: m.name || "Materiale", dettagli: specifiche || null, um: m.unit || null, quantita: m.quantity, costo, tipo: "libera" });
  }
  for (const op of st.operations ?? []) {
    const costo = op.quantity * op.rate;
    if (costo <= 0) continue;
    voci.push({ descrizione: op.name || "Lavorazione", dettagli: null, um: op.unit || (op.mode === "ora" ? "h" : null), quantita: op.quantity, costo, tipo: "lavorazione" });
  }
  const perimetrali = Number(d.totals.perimeters) || 0;
  if (perimetrali > 0) voci.push({ descrizione: "Lavorazioni perimetrali", dettagli: null, um: null, quantita: 1, costo: perimetrali, tipo: "lavorazione" });
  for (const t of st.transports ?? []) {
    const costo = t.quantity * t.unitCost;
    if (costo <= 0) continue;
    voci.push({ descrizione: t.description || "Trasporto", dettagli: null, um: null, quantita: t.quantity, costo, tipo: "libera" });
  }
  return voci;
}

/**
 * Trasforma il riepilogo di Progettazione nelle righe di un preventivo del Gestionale, voce per voce:
 * una riga per ogni pezzo (i pezzi identici si sommano), per ogni materiale, lavorazione e trasporto,
 * senza aggiungere margine ai prezzi già calcolati dal reparto. Ogni pezzo porta la sua scheda tecnica (disegno e lavorazioni).
 * La somma delle righe coincide al centesimo con il netto mostrato in Progettazione.
 */
export function preventivoDaProgettazione(input: RiepilogoProgetto, aliquote: AliquotaIva[]): PreventivoDaProgetto {
  // Un preventivo indica sempre l'IVA: quella del progetto, o il 22% se nel progetto non è impostata.
  // (L'interruttore «applica IVA» di Progettazione vale solo per il totale mostrato lì.)
  const percentualeIva = input.vat > 0 ? input.vat : 22;
  const aliquota = aliquote.find((a) => a.percentuale === percentualeIva && !a.natura) ?? null;
  const aliquotaId = aliquota?.id ?? null;

  const righe: RigaBozza[] = [];
  let nettoEsatto = 0;

  /** `prezzo` è il totale della riga; con più unità diventa prezzo cadauno. */
  const scontoFinale = pctSconto(input.sconti?.finale);
  /** Lo sconto delle righe di un reparto: il suo e quello finale insieme. Senza reparto vale solo quello finale. */
  const scontoDi = (reparto?: string) => scontoRiga(reparto ? input.sconti?.reparti?.[reparto] : 0, scontoFinale);
  const aggiungi = (v: { descrizione: string; dettagli: string | null; prezzo: number; sconto?: number; quantita?: number; um?: string | null; tipo?: "lavorazione" | "libera"; schede?: SchedaTecnica[]; codice?: string }) => {
    const sconto = v.sconto ?? 0;
    nettoEsatto += v.prezzo * (1 - sconto / 100);
    const quantita = v.quantita && v.quantita > 0 ? v.quantita : 1;
    righe.push({
      tipo_riga: v.tipo ?? "lavorazione", variante_id: null, codice: v.codice ?? null, descrizione: v.descrizione, dettagli: v.dettagli, um: v.um ?? null,
      quantita, prezzo_unitario: quantita === 1 ? arrotonda2(v.prezzo) : arrotonda4(v.prezzo / quantita), sconto_pct: sconto, aliquota_id: aliquotaId,
      ...(v.schede && v.schede.length > 0 ? { schede_tecniche: v.schede } : {}),
    });
  };
  const nota = (descrizione: string) => righe.push({
    tipo_riga: "nota", variante_id: null, codice: null, descrizione, dettagli: null, um: null, quantita: 0, prezzo_unitario: 0, sconto_pct: 0, aliquota_id: null,
  });

  // il trasporto va per ultimo e senza intestazione di reparto: sul documento ha la sua sezione sotto le righe
  const conTotale = input.departments.filter((d) => d.totals.total > 0);
  const lavori = conTotale.filter((d) => d.key !== REPARTO_SPEDIZIONE);
  const reparti = [...lavori, ...conTotale.filter((d) => d.key === REPARTO_SPEDIZIONE)];
  const coda: (() => void)[] = [];
  for (const d of reparti) {
    if (d.key === REPARTO_SPEDIZIONE) {
      const sconto = scontoDi(d.key);
      coda.push(() => { for (const v of vociReparto(d)) aggiungi({ descrizione: v.descrizione, dettagli: v.dettagli, prezzo: v.costo, sconto, quantita: v.quantita, um: v.um, tipo: v.tipo, codice: CODICE_TRASPORTO }); });
      continue;
    }
    // I prezzi del reparto comprendono già il margine.
    const prezzoReparto = d.totals.total;
    const voci = vociReparto(d);
    const sconto = scontoDi(d.key);
    if (lavori.length > 1 && voci.length > 0) nota(d.label.toUpperCase());
    let assegnato = 0;
    for (const v of voci) {
      const prezzo = v.costo;
      assegnato += prezzo;
      aggiungi({ descrizione: v.descrizione, dettagli: v.dettagli, prezzo, sconto, quantita: v.quantita, um: v.um, tipo: v.tipo, schede: v.schede, codice: v.codice });
    }
    // quello che il reparto conteggia e che non è una voce elencabile (o tutto il reparto, se non c'è il dettaglio)
    const resto = prezzoReparto - assegnato;
    if (Math.abs(resto) >= 0.005) aggiungi({ descrizione: voci.length === 0 ? d.label : `${d.label} — ${resto > 0 ? "altre voci" : "conguaglio"}`, dettagli: null, prezzo: resto, sconto });
  }

  for (const sp of input.subProjects ?? []) {
    for (const w of getProductWorks(sp)) {
      const ore = Number(w.hours) || 0;
      const costo = ore * (Number(w.hourlyCost) || 0);
      if (costo <= 0) continue;
      aggiungi({ descrizione: `${sp.name} — ${w.name || "Lavorazione"}`, dettagli: `${num(ore, 1)} h`, prezzo: costo, sconto: scontoDi() });
    }
  }

  coda.forEach((f) => f());

  // Gli arrotondamenti riga per riga possono spostare il totale di qualche centesimo:
  // la differenza va su una riga a quantità 1 (o, se non ce n'è, su una riga di arrotondamento),
  // così l'imponibile è quello di Progettazione.
  const netto = arrotonda2(nettoEsatto);
  const scarto = arrotonda2(netto - righe.reduce((s, r) => s + importoRiga(r), 0));
  if (scarto !== 0) {
    // il prezzo che, con lo sconto della riga, dà l'importo corretto di `scarto`
    const corretto = (r: RigaBozza) => arrotonda2((importoRiga(r) + scarto) / (1 - r.sconto_pct / 100));
    const singola = [...righe].reverse().find((r) => r.tipo_riga !== "nota" && !eTrasporto(r) && r.quantita === 1 && r.sconto_pct < 100
      && corretto(r) > 0 && importoRiga({ ...r, prezzo_unitario: corretto(r) }) === arrotonda2(importoRiga(r) + scarto));
    if (singola) singola.prezzo_unitario = corretto(singola);
    else righe.push({ tipo_riga: "libera", variante_id: null, codice: null, descrizione: "Arrotondamento", dettagli: null, um: null, quantita: 1, prezzo_unitario: scarto, sconto_pct: 0, aliquota_id: aliquotaId });
  }

  if (input.quantity > 1 && righe.length > 0) {
    nota(`Quantità: ${input.quantity} pz — prezzo cadauno ${num(netto / input.quantity, 2)} € + IVA`);
  }

  return {
    oggetto: input.jobName.trim() || null,
    righe,
    netto,
    percentualeIva,
    iva: aliquota ? arrotonda2(netto * percentualeIva / 100) : 0,
    aliquotaMancante: aliquota ? null : percentualeIva,
  };
}

/* ------------------------------------------------------------------ */
/* Dalla scheda al preventivo numerato                                  */
/* ------------------------------------------------------------------ */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

/** Quello che il cliente porta sul documento, come quando lo si sceglie nell'editor del Gestionale. */
export function testataDaCliente(a: Pick<Anagrafica, "id" | "pagamento" | "esigibilita_iva" | "ordine_cliente_tipo"> & { condizione_pagamento_id?: string | null }): Partial<Testata> {
  return {
    anagrafica_id: a.id, pagamento: a.pagamento ?? null, condizione_pagamento_id: a.condizione_pagamento_id ?? null,
    esigibilita_iva: a.esigibilita_iva ?? "I", ordine_cliente_tipo: a.ordine_cliente_tipo ?? null,
  };
}

export type PreventivoScheda = Pick<Documento, "id" | "numero" | "anno" | "serie" | "data" | "stato" | "imponibile" | "anagrafica_id"> & { ragione_sociale: string | null };
/** Preventivo o conferma d'ordine nati da una scheda di Progettazione. */
export type DocumentoScheda = PreventivoScheda & { tipo: "preventivo" | "ordine" };

/** Preventivi e conferme d'ordine della scheda (non gli annullati), dal più recente. */
export async function documentiDellaScheda(draftId: string | null): Promise<DocumentoScheda[]> {
  if (!draftId) return [];
  const { data, error } = await db.from("gest_documenti")
    .select("id, tipo, numero, anno, serie, data, stato, imponibile, anagrafica_id, anagrafica:gest_anagrafiche(ragione_sociale)")
    .eq("design_draft_id", draftId).in("tipo", ["preventivo", "ordine"]).neq("stato", "annullato").order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data as Array<Omit<DocumentoScheda, "ragione_sociale"> & { anagrafica: { ragione_sociale: string } | null }>)
    .map(({ anagrafica, ...d }) => ({ ...d, imponibile: Number(d.imponibile) || 0, ragione_sociale: anagrafica?.ragione_sociale ?? null }));
}

/** Quello che conta per la scheda: l'ultimo preventivo e l'ultima conferma d'ordine, preferendo quelli che hanno già il numero. */
export function documentiCorrenti(docs: DocumentoScheda[]): { preventivo: DocumentoScheda | null; ordine: DocumentoScheda | null } {
  const ultimo = (tipo: DocumentoScheda["tipo"]) => {
    const suoi = docs.filter((d) => d.tipo === tipo);
    return suoi.find((d) => d.stato === "confermato") ?? suoi[0] ?? null;
  };
  return { preventivo: ultimo("preventivo"), ordine: ultimo("ordine") };
}

/** «12/2026 del 23/12/2026»: numero e data insieme, come vanno scritti dappertutto. */
export const numeroConData = (d: Pick<DocumentoScheda, "numero" | "anno" | "serie" | "data">): string =>
  d.numero == null ? "" : `${numeroDocumento(d)} del ${d.data.slice(0, 10).split("-").reverse().join("/")}`;

/** Dal preventivo confermato alla conferma d'ordine, che prende subito il numero corrente degli ordini. */
export async function ordineDaPreventivo(preventivoId: string): Promise<Documento> {
  const id = await trasformaDocumento(preventivoId, "ordine");
  try { return await confermaDocumento(id); }
  catch (e) { throw new Error(`La conferma d'ordine è stata creata in bozza ma non ha preso il numero: ${e instanceof Error ? e.message : String(e)}`); }
}

/** I preventivi già nati da questa scheda (non quelli annullati), dal più recente. */
export async function preventiviDellaScheda(draftId: string | null): Promise<PreventivoScheda[]> {
  if (!draftId) return [];
  const { data, error } = await db.from("gest_documenti")
    .select("id, numero, anno, serie, data, stato, imponibile, anagrafica_id, anagrafica:gest_anagrafiche(ragione_sociale)")
    .eq("design_draft_id", draftId).eq("tipo", "preventivo").neq("stato", "annullato").order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data as Array<Omit<PreventivoScheda, "ragione_sociale"> & { anagrafica: { ragione_sociale: string } | null }>)
    .map(({ anagrafica, ...d }) => ({ ...d, imponibile: Number(d.imponibile) || 0, ragione_sociale: anagrafica?.ragione_sociale ?? null }));
}

export type RichiestaPreventivo = {
  preventivo: PreventivoDaProgetto; draftId: string | null;
  cliente: (Pick<Anagrafica, "id" | "pagamento" | "esigibilita_iva" | "ordine_cliente_tipo"> & { condizione_pagamento_id?: string | null }) | null;
  produzione: string; validitaGiorni: number | null;
};

const testataRichiesta = (r: RichiestaPreventivo): Partial<Testata> => ({
  ...(r.cliente ? testataDaCliente(r.cliente) : {}),
  oggetto: r.preventivo.oggetto, produzione: r.produzione.trim() || null, validita_giorni: r.validitaGiorni,
});

/**
 * Crea il preventivo nel Gestionale dalla scheda. Con `conferma` gli dà subito il numero corrente
 * (serve il cliente): da lì è un preventivo ufficiale e si può inviare.
 * Se la conferma non riesce il preventivo resta in bozza e l'errore lo dice.
 */
export async function creaPreventivoDaScheda(r: RichiestaPreventivo, conferma: boolean, tipo: "preventivo" | "ordine" = "preventivo"): Promise<{ id: string; numero: number | null; anno: number | null; serie: string; data?: string }> {
  if (r.preventivo.righe.length === 0) throw new Error("La scheda non ha ancora costi.");
  if (conferma && !r.cliente) throw new Error("Per dare il numero scegli il cliente.");
  // «ordine»: la conferma d'ordine nasce direttamente dalla scheda, senza passare dal preventivo
  const id = await creaDocumento(tipo, { oggetto: r.preventivo.oggetto, design_draft_id: r.draftId });
  await salvaBozza(id, testataRichiesta(r), r.preventivo.righe, []);
  if (!conferma) return { id, numero: null, anno: null, serie: "" };
  try {
    const d = await confermaDocumento(id);
    return { id, numero: d.numero, anno: d.anno, serie: d.serie, data: d.data };
  } catch (e) {
    throw new Error(`Il documento è stato creato in bozza ma non confermato: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * Riporta sul documento già creato i valori di adesso della scheda (righe e, se scelto, cliente).
 * Vale per la bozza e anche per il preventivo o la conferma d'ordine che hanno già il numero: resta lo stesso documento.
 */
export async function aggiornaBozzaDaScheda(documentoId: string, r: RichiestaPreventivo): Promise<void> {
  if (r.preventivo.righe.length === 0) throw new Error("La scheda non ha ancora costi.");
  const { data: doc, error } = await db.from("gest_documenti").select("stato").eq("id", documentoId).single();
  if (error) throw new Error(error.message);
  if (doc.stato === "confermato") {
    // dalla scheda arrivano le righe e l'oggetto; cliente, pagamento, note e il resto restano quelli scritti sul documento
    // (si cambiano dal Gestionale, con «Modifica»)
    await modificaConfermato(documentoId, { oggetto: r.preventivo.oggetto, ...(r.produzione.trim() ? { produzione: r.produzione.trim() } : {}) }, r.preventivo.righe);
    return;
  }
  if (doc.stato !== "bozza") throw new Error("Questo documento è annullato: non si riscrive.");
  const { data: righe, error: e2 } = await db.from("gest_documenti_righe").select("id").eq("documento_id", documentoId);
  if (e2) throw new Error(e2.message);
  await salvaBozza(documentoId, testataRichiesta(r), r.preventivo.righe, (righe as { id: string }[]).map((x) => x.id));
}

/** La scheda di Progettazione da cui è nato il documento esiste ancora ed è apribile? Restituisce il suo nome. */
export async function schedaProgettazione(draftId: string): Promise<{ nome: string } | null> {
  const { data, error } = await db.from("design_drafts").select("id, name, archived_at").eq("id", draftId).maybeSingle();
  if (error || !data || data.archived_at) return null;
  return { nome: (data.name as string | null)?.trim() || "Scheda senza nome" };
}
