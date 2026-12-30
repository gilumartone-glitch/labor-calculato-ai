/** Riepilogo di un prodotto per l'elenco del magazzino: le sue varianti sommate in una riga sola. */
import type { Variante } from "./types";

export type Giacenze = Record<string, { giacenza: number; impegnato: number; disponibile: number }>;
export type RiepilogoProdotto = { giacenza: number; impegnato: number; disponibile: number; prezzoMin: number | null; prezzoMax: number | null; costoMin: number | null; costoMax: number | null };

const estremi = (numeri: (number | null | undefined)[]): [number | null, number | null] => {
  const validi = numeri.filter((n): n is number => typeof n === "number" && Number.isFinite(n));
  return validi.length === 0 ? [null, null] : [Math.min(...validi), Math.max(...validi)];
};

export function riepilogoProdotto(varianti: Variante[], giacenze: Giacenze): RiepilogoProdotto {
  const somma = (f: (g: Giacenze[string]) => number) => Math.round(varianti.reduce((t, v) => t + (giacenze[v.id] ? f(giacenze[v.id]) : 0), 0) * 1000) / 1000;
  const [prezzoMin, prezzoMax] = estremi(varianti.map((v) => v.prezzo_um));
  const [costoMin, costoMax] = estremi(varianti.map((v) => v.costo_um));
  return { giacenza: somma((g) => g.giacenza), impegnato: somma((g) => g.impegnato), disponibile: somma((g) => g.disponibile), prezzoMin, prezzoMax, costoMin, costoMax };
}

/** Come si scrive un prezzo che può cambiare da variante a variante: uno solo, oppure «da … a …». */
export function intervalloPrezzi(min: number | null, max: number | null, fmt: (n: number) => string): string {
  if (min == null || max == null) return "—";
  return min === max ? fmt(min) : `da ${fmt(min)} a ${fmt(max)}`;
}
