import { describe, expect, it } from "vitest";
import { gruppiVarianti, intervalloPrezzi, prezzoInElenco, riepilogoProdotto, valoreFiglio, variantiInOrdine } from "./prodotti-elenco";
import { descriviVariante } from "./types";
import type { Variante } from "./types";

const v = (id: string, prezzo: number | null, costo: number | null = null) => ({ id, prezzo_um: prezzo, costo_um: costo }) as Variante;
const eur = (n: number) => `${n} €`;

describe("riga del prodotto nell'elenco", () => {
  it("somma le giacenze delle varianti e prende il prezzo più basso e più alto", () => {
    const r = riepilogoProdotto([v("a", 10, 4), v("b", 25, 9), v("c", null)], { a: { giacenza: 3, impegnato: 1, disponibile: 2 }, b: { giacenza: 0.5, impegnato: 0, disponibile: 0.5 } });
    expect(r).toEqual({ giacenza: 3.5, impegnato: 1, disponibile: 2.5, prezzoMin: 10, prezzoMax: 25, elencoMin: 10, elencoMax: 25, costoMin: 4, costoMax: 9 });
  });
  it("un prodotto senza varianti o senza prezzi non inventa numeri", () => {
    expect(riepilogoProdotto([], {})).toEqual({ giacenza: 0, impegnato: 0, disponibile: 0, prezzoMin: null, prezzoMax: null, elencoMin: null, elencoMax: null, costoMin: null, costoMax: null });
    expect(intervalloPrezzi(null, null, eur)).toBe("—");
  });
  it("scrive un prezzo solo quando è uguale per tutte le varianti", () => {
    expect(intervalloPrezzi(12, 12, eur)).toBe("12 €");
    expect(intervalloPrezzi(12, 30, eur)).toBe("da 12 € a 30 €");
  });
});

describe("figli dei figli: le varianti raggruppate per il figlio maggiore", () => {
  const t = (codice: string, colore: string | null, altezza: number, ignifugo = false, attributi = {}) => ({ id: codice, codice, colore, altezza_cm: altezza, ignifugo, classe_reazione: ignifugo ? "B1" : null, attributi }) as unknown as Variante;
  const tela = [t("n1000", "Naturale", 1000), t("n320", "Naturale", 320), t("n320ig", "Naturale", 320, true), t("ne320", "Nero", 320, true), t("b420", "Bianco ottico", 420, true), t("b320", "Bianco ottico", 320, true)];

  it("senza indicazione raggruppa per colore, con le altezze in ordine dentro ogni colore", () => {
    const g = gruppiVarianti(tela, null);
    expect(g.map((x) => x.nome)).toEqual(["Bianco ottico", "Naturale", "Nero"]);
    expect(g[1].varianti.map((x) => x.codice)).toEqual(["n320", "n320ig", "n1000"]);
  });
  it("si può scegliere un altro figlio maggiore: altezza, ignifugo o un attributo", () => {
    expect(gruppiVarianti(tela, "altezza").map((x) => x.nome)).toEqual(["h 320 cm", "h 420 cm", "h 1000 cm"]);
    expect(gruppiVarianti(tela, "ignifugo").map((x) => `${x.nome}:${x.varianti.length}`)).toEqual(["Ignifugo:4", "Non ignifugo:2"]);
    const conCiclo = [t("a", null, 1, false, { ciclo: "x1" }), t("b", null, 2, false, { ciclo: "x1" }), t("c", null, 3, false, { ciclo: "x2" })];
    expect(gruppiVarianti(conCiclo, "ciclo", (_k, val) => ({ x1: "Base", x2: "Finitura" })[val] ?? val).map((x) => x.nome)).toEqual(["Base", "Finitura"]);
  });
  it("non raggruppa quando non serve: un solo gruppo, o un gruppo per variante", () => {
    expect(gruppiVarianti([t("a", "Rosso", 1), t("b", "Rosso", 2)], "colore")).toEqual([]);
    expect(gruppiVarianti([t("a", "Rosso", 1), t("b", "Blu", 1)], "colore")).toEqual([]);
  });
  it("chi non ha il valore finisce in fondo, sotto «Senza indicazione»", () => {
    const g = gruppiVarianti([t("a", "Rosso", 1), t("b", "Rosso", 2), t("c", null, 1), t("d", null, 2)], "colore");
    expect(g.map((x) => x.nome)).toEqual(["Rosso", "Senza indicazione"]);
    expect(valoreFiglio(t("c", null, 1), "colore")).toBe("");
  });
  it("l'ordine di lettura è per altezza, non per codice", () => {
    expect(variantiInOrdine(tela).map((x) => x.codice).slice(0, 3)).toEqual(["n320", "b320", "n320ig"]);
  });
  it("negli elenchi la variante non ripete né l'ignifugo (c'è la fiamma) né il figlio maggiore", () => {
    expect(descriviVariante(tela[2])).toBe("Naturale · h 320 cm · ignifugo B1");
    expect(descriviVariante(tela[2], { senzaIgnifugo: true })).toBe("Naturale · h 320 cm");
    expect(descriviVariante(tela[2], { senzaIgnifugo: true, senza: "colore" })).toBe("h 320 cm");
  });
});

describe("prezzo negli elenchi", () => {
  it("per i tessuti con due prezzi esce quello al taglio; quello a pezza si vede solo nella scheda", () => {
    const tessuto = { id: "t", prezzo_um: 4.5, prezzo_taglio_um: 5.4, costo_um: 3.15 } as Variante;
    const vernice = { id: "x", prezzo_um: 78.75, costo_um: 40 } as Variante;
    expect(prezzoInElenco(tessuto)).toBe(5.4);
    expect(prezzoInElenco(vernice)).toBe(78.75);
    const r = riepilogoProdotto([tessuto, { id: "u", prezzo_um: 15, prezzo_taglio_um: 18 } as Variante], {});
    expect([r.elencoMin, r.elencoMax, r.prezzoMin, r.prezzoMax]).toEqual([5.4, 18, 4.5, 15]);
  });
});
