import { describe, expect, it } from "vitest";
import { isSalesOnlyChange, withSalesCart, withoutSalesLine } from "./sales-cart";
import { preventivoDaProgettazione } from "./gestionale/da-progettazione";
import type { PieceLine } from "@/components/calculator/types";

describe("rimozione vendite dal preventivo", () => {
  it("il preventivo cliente antepone la confezione al materiale senza cambiare il prezzo", () => {
    const quote = preventivoDaProgettazione({ jobName: "Prova", quantity: 1, margin: 0, vat: 22, applyVat: true, departments: [{ key: "tappezzeria", label: "Tappezzeria", totals: { total: 100, materials: 0, operations: 0, perimeters: 0, pieces: 100, transports: 0 }, state: { materials: [], operations: [], perimeters: [], transports: [], pieces: [{ id: "p", productName: "Velluto", confectionType: "Fondale", width: 10, height: 10, dimUnit: "cm", quantity: 1, perimeters: [] } as PieceLine] } }] }, []);
    expect(quote.righe[0].descrizione).toBe("Fondale Velluto — 10 × 10 cm");
    expect(quote.righe[0].schede_tecniche[0].titolo).toBe("Fondale Velluto");
    expect(quote.netto).toBe(100);
  });
  const snapshot = { jobName: "Prova", salesCarts: { tessuti: [{ id: "a", name: "Velluto", qty: 2, priceSell: 30 }, { id: "b", name: "Tela", qty: 1, priceSell: 20 }], danza: [{ id: "c" }] } };
  it("rimuove solo la riga scelta senza alterare gli altri reparti", () => {
    const updated = withoutSalesLine(snapshot, "tessuti", 0);
    expect(updated.salesCarts.tessuti.map(l => l.id)).toEqual(["b"]);
    expect(updated.salesCarts.danza).toEqual(snapshot.salesCarts.danza);
    expect(snapshot.salesCarts.tessuti).toHaveLength(2);
  });
  it("mantiene il carrello esplicitamente vuoto dopo l'ultima cancellazione", () => {
    const remote = { salesCarts: { tessuti: [snapshot.salesCarts.tessuti[0]] } };
    const empty = withoutSalesLine(remote, "tessuti", 0);
    expect(empty.salesCarts.tessuti).toEqual([]);
    expect(isSalesOnlyChange(empty, remote)).toBe(true);
    expect(isSalesOnlyChange({}, remote)).toBe(false);
    expect(isSalesOnlyChange({ ...empty, jobName: "" }, { ...remote, jobName: "Prova" })).toBe(false);
  });
  it("non esporta il prodotto tolto e ricalcola il totale del preventivo", () => {
    const updated = withoutSalesLine(snapshot, "tessuti", 0);
    const vendite = updated.salesCarts.tessuti.map(l => ({ nome: l.name, variante: null, um: "m", quantita: l.qty, prezzo: l.priceSell }));
    const quote = preventivoDaProgettazione({ jobName: "Prova", quantity: 1, margin: 0, vat: 22, applyVat: true, departments: [{ key: "magazzino", label: "Vendite", totals: { total: 20, materials: 20, operations: 0, perimeters: 0, pieces: 0, transports: 0 }, vendite }] }, []);
    expect(quote.righe.map(l => l.descrizione)).toEqual(["Tela"]);
    expect(quote.netto).toBe(20);
    expect(withSalesCart(updated, "tessuti", []).salesCarts.tessuti).toEqual([]);
  });
});
it('togliere la progettazione 3D dal riepilogo non la rigenera riaprendo il lavoro', () => {
  const snapshot = { salesCarts: { stampa3d: [{ id: 'job', name: 'Stampa 3D', lavoro3d: { id: 'job', oreProgettazione: '2', oreStampa: '3' } }, { id: 'job-prog', name: 'Progettazione 3D' }] } };
  const next = withoutSalesLine(snapshot, 'stampa3d', 1);
  expect(next.salesCarts.stampa3d).toHaveLength(1);
  expect(next.salesCarts.stampa3d[0].lavoro3d.oreProgettazione).toBe('0');
  expect(next.salesCarts.stampa3d[0].lavoro3d.oreStampa).toBe('3');
});
it('togliere la stampa 3D conserva la sola progettazione senza rigenerare la stampa', () => {
  const snapshot = { salesCarts: { stampa3d: [{ id: 'job', name: 'Stampa 3D', lavoro3d: { id: 'job', oreProgettazione: '2', oreStampa: '3', pesoGrammi: '100', costoProgramma: '10' } }, { id: 'job-prog', name: 'Progettazione 3D' }] } };
  const next = withoutSalesLine(snapshot, 'stampa3d', 0);
  expect(next.salesCarts.stampa3d[0].id).toBe('job-prog');
  expect(next.salesCarts.stampa3d[0].lavoro3d).toMatchObject({ oreProgettazione: '2', oreStampa: '0', pesoGrammi: '0', costoProgramma: '0' });
  expect(withoutSalesLine(next, 'stampa3d', 0).salesCarts.stampa3d).toEqual([]);
});
