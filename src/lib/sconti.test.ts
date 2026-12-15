import { describe, expect, it } from "vitest";
import { scontoRiga, totaliScontati } from "./sconti";
import { preventivoDaProgettazione } from "./gestionale/da-progettazione";
import { importoRiga } from "./gestionale/documenti";

const totali = (total: number) => ({ materials: 0, operations: 0, perimeters: 0, pieces: 0, transports: 0, total }) as never;

describe("sconti del preventivo", () => {
  it("unisce lo sconto del reparto e quello finale in una percentuale sola", () => {
    expect(scontoRiga(10, 5)).toBe(14.5);
    expect(scontoRiga(0, 5)).toBe(5);
    expect(scontoRiga(10, 0)).toBe(10);
  });

  it("applica lo sconto per reparto e poi quello finale", () => {
    const t = totaliScontati([{ key: "tappezzeria", totale: 1000 }, { key: "falegnameria", totale: 500 }], 0, { reparti: { tappezzeria: 10 }, finale: 5 });
    expect(t.pieno).toBe(1500);
    expect(t.subtotale).toBe(1400);
    expect(t.scontoReparti).toBe(100);
    expect(t.scontoFinale).toBeCloseTo(70, 6);
    expect(t.netto).toBeCloseTo(1330, 6);
  });

  it("senza sconti non cambia nulla", () => {
    const t = totaliScontati([{ key: "a", totale: 123.45 }], 10, undefined);
    expect(t.netto).toBeCloseTo(133.45, 6);
    expect(t.scontoFinale).toBe(0);
  });

  it("nel preventivo lo sconto si legge riga per riga e l'imponibile è quello del Riepilogo", () => {
    const p = preventivoDaProgettazione({
      jobName: "Prova", quantity: 1, margin: 0, vat: 22, applyVat: true,
      departments: [
        { key: "tappezzeria", label: "Tappezzeria", totals: totali(1000) },
        { key: "falegnameria", label: "Costruzione", totals: totali(500) },
      ],
      sconti: { reparti: { tappezzeria: 10 }, finale: 5 },
    }, [{ id: "iva22", percentuale: 22, natura: null } as never]);
    const righe = p.righe.filter((r) => r.tipo_riga !== "nota");
    expect(righe.map((r) => [r.descrizione, r.prezzo_unitario, r.sconto_pct])).toEqual([["Tappezzeria", 1000, 14.5], ["Costruzione", 500, 5]]);
    expect(p.netto).toBe(1330);
    expect(righe.reduce((s, r) => s + importoRiga(r), 0)).toBe(1330);
  });

  it("con prezzi non tondi le righe scontate sommano comunque all'imponibile", () => {
    const p = preventivoDaProgettazione({
      jobName: "Prova", quantity: 1, margin: 0, vat: 22, applyVat: true,
      departments: [
        { key: "a", label: "A", totals: totali(333.33) },
        { key: "b", label: "B", totals: totali(77.77) },
        { key: "c", label: "C", totals: totali(19.99) },
      ],
      sconti: { reparti: { a: 7.5, b: 3 }, finale: 12.5 },
    }, [{ id: "iva22", percentuale: 22, natura: null } as never]);
    const somma = Math.round(p.righe.reduce((s, r) => s + importoRiga(r), 0) * 100) / 100;
    expect(somma).toBe(p.netto);
  });
});
