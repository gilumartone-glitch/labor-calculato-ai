/**
 * Prodotti collegati: aggiungendo una variante a un documento di vendita entrano anche le sue collegate.
 *   assoluto — stanno sempre insieme (i componenti A, B, C di un bicomponente): non se ne toglie una sola, le quantità restano legate;
 *   relativo — l'una porta l'altra (la base porta la finitura), ma la riga aggiunta si può togliere o cambiare.
 * Qui le regole (pure, con i test) e le letture/scritture della tabella gest_varianti_collegate.
 */
import { supabase } from "@/integrations/supabase/client";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export type TipoCollegamento = "assoluto" | "relativo";
export type Collegamento = { id: string; variante_id: string; collegata_id: string; tipo: TipoCollegamento; quantita: number };
export const TIPO_COLLEGAMENTO: Record<TipoCollegamento, string> = { assoluto: "Assoluto", relativo: "Relativo" };
export const SPIEGA_COLLEGAMENTO: Record<TipoCollegamento, string> = {
  assoluto: "stanno sempre insieme: non se ne può togliere uno solo",
  relativo: "entra da solo, ma poi la riga si può togliere",
};

const arrotonda = (n: number) => Math.round(n * 10000) / 10000;

/** Le compagne «assolute» di una variante, con quante ne servono per ogni sua unità. Il legame vale nei due versi. */
export function compagneAssolute(varianteId: string, collegamenti: Collegamento[]): Map<string, number> {
  const trovate = new Map<string, number>([[varianteId, 1]]);
  const coda = [varianteId];
  while (coda.length > 0) {
    const da = coda.shift()!;
    const base = trovate.get(da)!;
    for (const c of collegamenti) {
      if (c.tipo !== "assoluto") continue;
      const altra = c.variante_id === da ? c.collegata_id : c.collegata_id === da ? c.variante_id : null;
      if (!altra || trovate.has(altra)) continue;
      trovate.set(altra, arrotonda(c.variante_id === da ? base * c.quantita : base / c.quantita));
      coda.push(altra);
    }
  }
  trovate.delete(varianteId);
  return trovate;
}

export type RigaCollegata = { variante_id: string; quantita: number; tipo: TipoCollegamento; /** la variante che l'ha portata */ origine: string };

/**
 * Che cosa entra insieme a una variante: le sue compagne assolute, le collegate relative (solo nel verso
 * variante → collegata) e le compagne assolute di queste. `presenti`: le varianti già nel documento, che non si ripetono.
 */
export function daAggiungereCon(varianteId: string, quantita: number, collegamenti: Collegamento[], presenti: Iterable<string> = []): RigaCollegata[] {
  const gia = new Set<string>([varianteId, ...presenti]);
  const righe: RigaCollegata[] = [];
  const metti = (id: string, q: number, tipo: TipoCollegamento, origine: string) => {
    if (gia.has(id)) return false;
    gia.add(id);
    righe.push({ variante_id: id, quantita: arrotonda(q), tipo, origine });
    return true;
  };
  const gruppo = [...compagneAssolute(varianteId, collegamenti)];
  for (const [id, q] of gruppo) metti(id, quantita * q, "assoluto", varianteId);
  // la finitura la porta la base, in qualunque suo componente
  for (const [da, qDa] of [[varianteId, 1] as [string, number], ...gruppo]) {
    for (const c of collegamenti) {
      if (c.tipo !== "relativo" || c.variante_id !== da) continue;
      const q = quantita * qDa * c.quantita;
      if (!metti(c.collegata_id, q, "relativo", da)) continue;
      for (const [id, r] of compagneAssolute(c.collegata_id, collegamenti)) metti(id, q * r, "assoluto", c.collegata_id);
    }
  }
  return righe;
}

type RigaConVariante = { variante_id: string | null; quantita: number };

/** Gli indici delle righe che se ne vanno insieme alla riga `i`: lei e le sue compagne assolute attaccate (sopra o sotto, di fila). */
export function righeDaTogliereCon<R extends RigaConVariante>(righe: R[], i: number, collegamenti: Collegamento[]): number[] {
  const v = righe[i]?.variante_id;
  if (!v) return [i];
  const gruppo = compagneAssolute(v, collegamenti);
  if (gruppo.size === 0) return [i];
  // I blocchi si leggono dall'alto: così due cicli uguali, uno dopo l'altro, restano distinti.
  for (let da = 0; da < righe.length; ) {
    const w = righe[da].variante_id;
    const g = w ? compagneAssolute(w, collegamenti) : null;
    let a = da + 1;
    if (w && g && g.size > 0) {
      const visti = new Set<string>([w]);
      while (a < righe.length) {
        const x = righe[a].variante_id;
        if (!x || !g.has(x) || visti.has(x)) break;
        visti.add(x); a += 1;
      }
    }
    if (i >= da && i < a) return Array.from({ length: a - da }, (_, k) => da + k);
    da = a;
  }
  return [i];
}

/** Cambiata la quantità della riga `i`, le compagne assolute attaccate la seguono nella loro proporzione. */
export function quantitaAllineate<R extends RigaConVariante>(righe: R[], i: number, quantita: number, collegamenti: Collegamento[]): Map<number, number> {
  const esito = new Map<number, number>();
  const v = righe[i]?.variante_id;
  if (!v) return esito;
  const gruppo = compagneAssolute(v, collegamenti);
  for (const j of righeDaTogliereCon(righe, i, collegamenti)) {
    if (j === i) continue;
    const r = gruppo.get(righe[j].variante_id as string);
    if (r != null) esito.set(j, arrotonda(quantita * r));
  }
  return esito;
}

/** Le compagne assolute che mancano nel documento: con una sola latta di un bicomponente il documento non si salva. */
export function assolutiMancanti<R extends RigaConVariante>(righe: R[], collegamenti: Collegamento[]): { riga: number; variante_id: string; manca: string }[] {
  const presenti = new Set(righe.map((r) => r.variante_id).filter(Boolean) as string[]);
  const mancanti: { riga: number; variante_id: string; manca: string }[] = [];
  righe.forEach((r, i) => {
    if (!r.variante_id) return;
    for (const id of compagneAssolute(r.variante_id, collegamenti).keys()) if (!presenti.has(id)) mancanti.push({ riga: i, variante_id: r.variante_id, manca: id });
  });
  return mancanti;
}

/* ---------- tabella ---------- */
/** Tutti i collegamenti attivi. Vuoto finché la tabella non è nel database. */
export async function elencoCollegamenti(): Promise<{ disponibile: boolean; collegamenti: Collegamento[] }> {
  const { data, error } = await db.from("gest_varianti_collegate").select("id, variante_id, collegata_id, tipo, quantita").is("archiviato_il", null).limit(10000);
  if (error) return { disponibile: false, collegamenti: [] };
  return { disponibile: true, collegamenti: (data as Collegamento[]).map((c) => ({ ...c, quantita: Number(c.quantita) || 1 })) };
}
export async function creaCollegamento(c: Omit<Collegamento, "id">): Promise<void> {
  const { error } = await db.from("gest_varianti_collegate").insert({ variante_id: c.variante_id, collegata_id: c.collegata_id, tipo: c.tipo, quantita: c.quantita });
  if (error) throw new Error(/gest_varianti_collegate_unica/.test(error.message) ? "Questi due prodotti sono già collegati." : error.message);
}
/** Toglie un collegamento: resta in archivio. */
export async function archiviaCollegamento(id: string): Promise<void> {
  const { error } = await db.from("gest_varianti_collegate").update({ archiviato_il: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error(error.message);
}
