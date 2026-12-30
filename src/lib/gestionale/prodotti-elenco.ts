/** Riepilogo di un prodotto per l'elenco del magazzino: le sue varianti sommate in una riga sola. */
import type { Variante } from "./types";

export type Giacenze = Record<string, { giacenza: number; impegnato: number; disponibile: number }>;
export type RiepilogoProdotto = { giacenza: number; impegnato: number; disponibile: number; prezzoMin: number | null; prezzoMax: number | null; elencoMin: number | null; elencoMax: number | null; costoMin: number | null; costoMax: number | null };

const estremi = (numeri: (number | null | undefined)[]): [number | null, number | null] => {
  const validi = numeri.filter((n): n is number => typeof n === "number" && Number.isFinite(n));
  return validi.length === 0 ? [null, null] : [Math.min(...validi), Math.max(...validi)];
};

/** Il prezzo che si legge negli elenchi: quello al taglio se la variante ce l'ha (tessuti), altrimenti l'unico prezzo di vendita. Quello a pezza si vede dentro la scheda. */
export const prezzoInElenco = (v: Pick<Variante, "prezzo_um" | "prezzo_taglio_um">): number | null => v.prezzo_taglio_um ?? v.prezzo_um ?? null;

export function riepilogoProdotto(varianti: Variante[], giacenze: Giacenze): RiepilogoProdotto {
  const somma = (f: (g: Giacenze[string]) => number) => Math.round(varianti.reduce((t, v) => t + (giacenze[v.id] ? f(giacenze[v.id]) : 0), 0) * 1000) / 1000;
  const [prezzoMin, prezzoMax] = estremi(varianti.map((v) => v.prezzo_um));
  const [costoMin, costoMax] = estremi(varianti.map((v) => v.costo_um));
  const [elencoMin, elencoMax] = estremi(varianti.map(prezzoInElenco));
  return { giacenza: somma((g) => g.giacenza), impegnato: somma((g) => g.impegnato), disponibile: somma((g) => g.disponibile), prezzoMin, prezzoMax, elencoMin, elencoMax, costoMin, costoMax };
}

/** Come si scrive un prezzo che può cambiare da variante a variante: uno solo, oppure «da … a …». */
export function intervalloPrezzi(min: number | null, max: number | null, fmt: (n: number) => string): string {
  if (min == null || max == null) return "—";
  return min === max ? fmt(min) : `da ${fmt(min)} a ${fmt(max)}`;
}

/** Il figlio maggiore quando sul prodotto non è scritto niente. */
export const FIGLIO_PREDEFINITO = "colore";
export const FIGLI_FISSI: { chiave: string; nome: string }[] = [{ chiave: "colore", nome: "Colore" }, { chiave: "altezza", nome: "Altezza" }, { chiave: "ignifugo", nome: "Ignifugo" }];

/** Il valore che una variante ha per la caratteristica scelta come figlio maggiore («» se non ce l'ha). */
export function valoreFiglio(v: Variante, chiave: string, etichetta?: (codice: string, valore: string) => string): string {
  if (chiave === "colore") return v.colore?.trim() ?? "";
  if (chiave === "altezza") return v.altezza_cm == null ? "" : `h ${v.altezza_cm} cm`;
  if (chiave === "ignifugo") return v.ignifugo ? "Ignifugo" : "Non ignifugo";
  const val = v.attributi?.[chiave];
  if (val == null || val === "" || val === false) return "";
  return typeof val === "string" ? etichetta?.(chiave, val) ?? val : val === true ? "sì" : String(val).replace(".", ",");
}

const perMisura = (a: Variante, b: Variante) => (a.altezza_cm ?? Infinity) - (b.altezza_cm ?? Infinity) || Number(a.ignifugo) - Number(b.ignifugo) || a.codice.localeCompare(b.codice, "it", { numeric: true });

/** Le varianti in ordine di lettura: altezza crescente, poi non ignifugo prima di ignifugo, poi codice. */
export const variantiInOrdine = (varianti: Variante[]): Variante[] => [...varianti].sort(perMisura);

export type GruppoVarianti = { nome: string; varianti: Variante[] };

/**
 * I «figli» di un prodotto: le varianti raggruppate per il figlio maggiore (di solito il colore), ognuno con sotto i suoi figli.
 * Elenco vuoto quando raggruppare non serve: un solo gruppo, oppure ogni variante farebbe gruppo a sé.
 */
export function gruppiVarianti(varianti: Variante[], chiave: string | null | undefined, etichetta?: (codice: string, valore: string) => string): GruppoVarianti[] {
  const k = chiave || FIGLIO_PREDEFINITO;
  const m = new Map<string, Variante[]>();
  for (const v of varianti) { const n = valoreFiglio(v, k, etichetta); const l = m.get(n); if (l) l.push(v); else m.set(n, [v]); }
  if (m.size <= 1 || m.size === varianti.length) return [];
  return [...m.entries()]
    .sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b, "it", { numeric: true })))
    .map(([nome, vs]) => ({ nome: nome || "Senza indicazione", varianti: vs.sort(perMisura) }));
}
