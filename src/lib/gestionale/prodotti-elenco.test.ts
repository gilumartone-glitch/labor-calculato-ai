import { describe, expect, it } from "vitest";
import { intervalloPrezzi, riepilogoProdotto } from "./prodotti-elenco";
import type { Variante } from "./types";

const v = (id: string, prezzo: number | null, costo: number | null = null) => ({ id, prezzo_um: prezzo, costo_um: costo }) as Variante;
const eur = (n: number) => `${n} €`;

describe("riga del prodotto nell'elenco", () => {
  it("somma le giacenze delle varianti e prende il prezzo più basso e più alto", () => {
    const r = riepilogoProdotto([v("a", 10, 4), v("b", 25, 9), v("c", null)], { a: { giacenza: 3, impegnato: 1, disponibile: 2 }, b: { giacenza: 0.5, impegnato: 0, disponibile: 0.5 } });
    expect(r).toEqual({ giacenza: 3.5, impegnato: 1, disponibile: 2.5, prezzoMin: 10, prezzoMax: 25, costoMin: 4, costoMax: 9 });
  });
  it("un prodotto senza varianti o senza prezzi non inventa numeri", () => {
    expect(riepilogoProdotto([], {})).toEqual({ giacenza: 0, impegnato: 0, disponibile: 0, prezzoMin: null, prezzoMax: null, costoMin: null, costoMax: null });
    expect(intervalloPrezzi(null, null, eur)).toBe("—");
  });
  it("scrive un prezzo solo quando è uguale per tutte le varianti", () => {
    expect(intervalloPrezzi(12, 12, eur)).toBe("12 €");
    expect(intervalloPrezzi(12, 30, eur)).toBe("da 12 € a 30 €");
  });
});
