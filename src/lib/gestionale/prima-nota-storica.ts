// Prima nota degli anni precedenti, importata dalle stampe di Mexal: si consulta, non si modifica.
import { supabase } from "@/integrations/supabase/client";
import type { PrimaNotaMexal, RegistrazioneMexal } from "./mexal-export";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
const esito = <T,>(res: { data: T | null; error: { message: string } | null }): T => {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
};
const manca = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message ?? ""));

export type RegistrazioneStorica = RegistrazioneMexal & { id: string };

/** Le righe da salvare, ognuna con la chiave che ne impedisce il doppione e il testo per la ricerca. */
export function registrazioniDaSalvare(prima: PrimaNotaMexal) {
  const viste = new Map<string, number>();
  return prima.registrazioni.map((r) => {
    const base = [r.data, r.causale, r.numero_documento ?? "", r.protocollo ?? "", r.dare.toFixed(2), r.avere.toFixed(2), r.righe[0]?.conto ?? ""].join("|");
    const k = (viste.get(base) ?? 0) + 1;
    viste.set(base, k);
    const testo = [r.causale_descrizione, r.numero_documento, r.protocollo, r.descrizione, ...r.righe.flatMap((x) => [x.conto, x.descrizione])].filter(Boolean).join(" ").toLowerCase();
    return {
      chiave: `${base}|${k}`, data: r.data, causale: r.causale, causale_descrizione: r.causale_descrizione, numero_documento: r.numero_documento,
      data_documento: r.data_documento, descrizione: r.descrizione, protocollo: r.protocollo, dare: r.dare, avere: r.avere, righe: r.righe, iva: r.iva, testo,
    };
  });
}

export async function importaPrimaNotaStorica(prima: PrimaNotaMexal, progresso?: (fatte: number, totale: number) => void): Promise<{ importate: number; giaPresenti: number }> {
  const righe = registrazioniDaSalvare(prima);
  let importate = 0;
  for (let i = 0; i < righe.length; i += 300) {
    const fatte = esito<{ id: string }[]>(await db.from("gest_registrazioni_storiche").upsert(righe.slice(i, i + 300), { onConflict: "chiave", ignoreDuplicates: true }).select("id"));
    importate += fatte.length;
    progresso?.(Math.min(i + 300, righe.length), righe.length);
  }
  return { importate, giaPresenti: righe.length - importate };
}

export type AnnoStorico = { anno: number; registrazioni: number; dare: number; avere: number; sbilanciate: number };
/** null se la tabella non è ancora attiva sul server. */
export async function anniPrimaNotaStorica(): Promise<AnnoStorico[] | null> {
  const res = await db.from("gest_registrazioni_storiche_anni").select("*").order("anno", { ascending: false });
  if (manca(res.error)) return null;
  return esito<AnnoStorico[]>(res).map((a) => ({ ...a, dare: Number(a.dare), avere: Number(a.avere) }));
}

export type FiltroStorico = { anno: number | null; causale: string; cerca: string; soloSbilanciate?: boolean };
export async function elencoPrimaNotaStorica(f: FiltroStorico, limite = 300): Promise<{ voci: RegistrazioneStorica[]; totale: number }> {
  let q = db.from("gest_registrazioni_storiche").select("id, data, causale, causale_descrizione, numero_documento, data_documento, descrizione, protocollo, dare, avere, righe, iva", { count: "exact" });
  if (f.anno) q = q.gte("data", `${f.anno}-01-01`).lte("data", `${f.anno}-12-31`);
  if (f.causale) q = q.eq("causale", f.causale);
  for (const parola of f.cerca.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 5)) q = q.ilike("testo", `%${parola.replace(/[%_\\]/g, "\\$&")}%`);
  const res = await q.order("data", { ascending: false }).order("id").limit(limite);
  if (manca(res.error)) return { voci: [], totale: 0 };
  const voci = esito<RegistrazioneStorica[]>(res).map((v) => ({ ...v, dare: Number(v.dare), avere: Number(v.avere) }));
  return { voci: f.soloSbilanciate ? voci.filter((v) => v.dare !== v.avere) : voci, totale: res.count ?? voci.length };
}

export const CAUSALI_MEXAL: Record<string, string> = {
  FE: "Fattura emessa", FR: "Fattura ricevuta", NE: "Nota di credito emessa", NR: "Nota di credito ricevuta", PG: "Incasso / pagamento", AP: "Apertura", AB: "Chiusura", BA: "Saldo d'apertura",
};

// ---- Fatture degli anni passati, ricavate dalla prima nota di Mexal --------

export type TipoFatturaStorica = "fattura" | "nota_credito" | "fattura_fornitore";
/** Causali di Mexal che corrispondono a ciascun elenco di Documenti. */
export const CAUSALI_DEL_TIPO: Record<TipoFatturaStorica, string[]> = { fattura: ["FE"], nota_credito: ["NE"], fattura_fornitore: ["FR", "NR"] };

export type FatturaDaMexal = {
  id: string;
  data: string;
  numero: string;
  protocollo: string | null;
  controparte: string;
  conto: string | null;
  imponibile: number;
  imposta: number;
  totale: number;
  /** true per le note di credito (anche quelle ricevute, che stanno tra le fatture fornitori) */
  nota_credito: boolean;
  registrazione: RegistrazioneStorica;
};

const centesimi = (n: number) => Math.round(n * 100) / 100;

/** Testata di una fattura a partire dalla sua registrazione: controparte dal conto cliente (501) o fornitore (601), importi dal castelletto IVA. */
export function fatturaDaRegistrazione(r: RegistrazioneStorica): FatturaDaMexal {
  const riga = r.righe.find((x) => /^(501|601)\./.test(x.conto));
  // nelle note di credito Mexal scrive imponibile e imposta col segno meno: qui si mostrano positivi, come il totale
  const segno = r.causale === "NE" || r.causale === "NR" ? -1 : 1;
  const imponibile = centesimi(segno * r.iva.reduce((s, i) => s + i.imponibile, 0));
  const imposta = centesimi(segno * r.iva.reduce((s, i) => s + i.imposta, 0));
  const totaleConto = riga ? Math.max(riga.dare, riga.avere) : 0;
  return {
    id: r.id, data: r.data_documento ?? r.data, numero: r.numero_documento ?? "", protocollo: r.protocollo, controparte: riga?.descrizione ?? "", conto: riga?.conto ?? null,
    imponibile: r.iva.length > 0 ? imponibile : totaleConto, imposta, totale: totaleConto || centesimi(imponibile + imposta),
    nota_credito: r.causale === "NE" || r.causale === "NR", registrazione: r,
  };
}

/** Tutte le fatture di Mexal di un elenco (emesse, note di credito, fornitori). Vuoto se la prima nota non è stata importata. */
export async function fattureDaMexal(tipo: TipoFatturaStorica): Promise<FatturaDaMexal[]> {
  const tutte: FatturaDaMexal[] = [];
  const PAGINA = 1000;
  for (let da = 0; ; da += PAGINA) {
    const res = await db.from("gest_registrazioni_storiche")
      .select("id, data, causale, causale_descrizione, numero_documento, data_documento, descrizione, protocollo, dare, avere, righe, iva")
      .in("causale", CAUSALI_DEL_TIPO[tipo]).order("data", { ascending: false }).order("id").range(da, da + PAGINA - 1);
    if (manca(res.error)) return [];
    const pagina = esito<RegistrazioneStorica[]>(res);
    tutte.push(...pagina.map((r) => fatturaDaRegistrazione({ ...r, dare: Number(r.dare), avere: Number(r.avere) })));
    if (pagina.length < PAGINA) break;
  }
  return tutte;
}

export type Periodo = { anno: number | null; mese: number | null };
/** true se la data (aaaa-mm-gg) cade nell'anno e nel mese scelti. */
export const nelPeriodo = (data: string | null | undefined, p: Periodo): boolean => {
  if (!p.anno) return true;
  if (!data || Number(data.slice(0, 4)) !== p.anno) return false;
  return p.mese === null || Number(data.slice(5, 7)) === p.mese + 1;
};

