import { describe, expect, it } from "vitest";
import { PARAMETRI_3D_DEFAULT as P, calcolaLavoro3d, calcolaLavori3d, idrataParametri3d, materialiPer, scontoQuantitaPct } from "./stampa3d";

const base = { id: "x", descrizione: "", costoProgramma: 0, oreStampa: 0, quantita: 1, orePreparazione: 0, oreFinitura: 0 };

// il materiale del foglio di laboratorio: 22 €/kg, nessuna maggiorazione
const conMateriale22 = { ...P, materiali: [...P.materiali, { id: "f22", nome: "Foglio 22", stampanti: ["grande"], euroKg: 22, maggiorazioneTempoPct: 0, fallimentiExtraPct: 0 }] };

describe("stampa 3D", () => {
  it("riproduce il foglio di laboratorio (tiny tower: 6000 g, 61 h)", () => {
    const c = calcolaLavoro3d({ ...base, stampanteId: "grande", materialeId: "f22", pesoGrammi: 6000, oreStampa: 61 }, conMateriale22);
    expect(c.costoStampa).toBeCloseTo(210.7564, 3);
    expect(c.stampa).toBeCloseTo(273.9834, 3);
    expect(c.prezzo).toBe(273.98);
  });

  it("manodopera e minimo d'ordine", () => {
    const c = calcolaLavoro3d({ ...base, stampanteId: "bambu", materialeId: "pla", pesoGrammi: 50, oreStampa: 3, orePreparazione: 0.25 }, P);
    expect(c.preparazione).toBeCloseTo(8.75, 6);
    expect(c.totaleCalcolato).toBeLessThan(20);
    expect(c.alMinimo).toBe(true);
    expect(c.prezzo).toBe(20);
  });

  it("materiale: tempo e fallimenti in più", () => {
    const c = calcolaLavoro3d({ ...base, stampanteId: "bambu", materialeId: "abs-asa", pesoGrammi: 100, oreStampa: 10 }, P);
    expect(c.oreReali).toBeCloseTo(10 * 1.05 * 1.2, 6);
    expect(c.fallimentiPct).toBe(10);
  });

  it("quantità: attrezzaggio una volta, sconto sulla stampa", () => {
    const uno = calcolaLavoro3d({ ...base, stampanteId: "bambu", materialeId: "pla", pesoGrammi: 200, oreStampa: 5 }, P);
    const dieci = calcolaLavoro3d({ ...base, stampanteId: "bambu", materialeId: "pla", pesoGrammi: 200, oreStampa: 5, quantita: 10 }, P);
    expect(dieci.attrezzaggio).toBe(uno.attrezzaggio);
    expect(dieci.scontoQtaPct).toBe(10);
    expect(dieci.prezzo).toBeCloseTo(dieci.prezzoPezzo * 10, 6);
  });

  it("sconto quantità per fasce", () => {
    expect(scontoQuantitaPct(9, P)).toBe(0);
    expect(scontoQuantitaPct(10, P)).toBe(10);
    expect(scontoQuantitaPct(50, P)).toBe(25);
  });

  it("progettazione: voce a parte, anche senza stampa", () => {
    const c = calcolaLavoro3d({ ...base, stampanteId: "bambu", oreProgettazione: 2 }, P);
    expect(c.prezzo).toBe(0);
    expect(c.progettazione).toBe(80);
    expect(c.totaleLavoro).toBe(80);
  });

  it("righe vecchie senza peso usano il costo scritto a mano", () => {
    const c = calcolaLavoro3d({ ...base, stampanteId: "bambu", materialeId: "pla", costoProgramma: 3, oreStampa: 1 }, P);
    expect(c.materialeDaCosto).toBe(true);
    expect(c.materialeCosto).toBe(3);
  });

  it("listino filtrato per stampante", () => {
    expect(materialiPer("grande", P).every((m) => m.nome.includes("pellet"))).toBe(true);
    expect(materialiPer("bambu", P).some((m) => m.id === "pla")).toBe(true);
  });

  it("parametri delle versioni precedenti: si tengono materiali, prezzi e manodopera", () => {
    const p = idrataParametri3d({
      versione: 3,
      stampanti: [{ id: "grande", nome: "Grande mio", tariffaOra: 9, minimo: 140, riservaPct: 10 }],
      materiali: [{ id: "pla-pellet", nome: "PLA pellet", stampanti: ["grande"], euroKg: 7.5, moltiplicatore: 1.25, maggiorazioneOraPct: 5, rischioExtraPct: 2 }],
      manodoperaOra: 30,
      rilevati: [{ id: "r1", fonte: "x", prezzoPezzo: 10 }],
    });
    const g = p.stampanti[0];
    expect(g.nome).toBe("Grande mio");
    expect(g.correttoreTempo).toBe(1.12);
    expect(g.marginePct).toBe(30);
    expect(g.minimo).toBe(100);
    expect(p.materiali[0].euroKg).toBe(7.5);
    expect(p.materiali[0].maggiorazioneTempoPct).toBe(5);
    expect(p.materiali[0].fallimentiExtraPct).toBe(2);
    expect(p.manodoperaOra).toBe(30);
    expect(p.rilevati).toHaveLength(1);
    // dalla versione 4 il minimo salvato resta
    expect(idrataParametri3d({ ...p, stampanti: [{ ...g, minimo: 140 }] }).stampanti[0].minimo).toBe(140);
  });

  it("il minimo d'ordine vale per tutti i pezzi insieme, non riga per riga", () => {
    const piccolo = { ...base, stampanteId: "bambu", materialeId: "pla", pesoGrammi: 20, oreStampa: 1 };
    const da = (c: { prezzo: number }[]) => Math.round(c.reduce((s, x) => s + x.prezzo, 0) * 100) / 100;
    const solo = calcolaLavoro3d(piccolo, P);
    expect(solo.alMinimo).toBe(true);
    expect(solo.prezzo).toBe(20);
    // due righe piccole sulla stessa stampante: 20 € in tutto, non 20 + 20
    const due = calcolaLavori3d([piccolo, piccolo], P);
    expect(da(due)).toBe(20);
    expect(due.every((c) => c.alMinimo)).toBe(true);
    // tre pezzi in una riga: il totale non scende sotto il minimo per l'arrotondamento
    const tre = calcolaLavori3d([{ ...piccolo, quantita: 3, pesoGrammi: 5, oreStampa: 0.2 }], P);
    expect(tre[0].prezzo).toBeGreaterThanOrEqual(20);
    expect(tre[0].prezzo).toBeLessThan(20.03);
    // insieme superano il minimo: ogni riga resta al suo prezzo calcolato
    const grande = { ...base, stampanteId: "bambu", materialeId: "pla", pesoGrammi: 2000, oreStampa: 40 };
    const misti = calcolaLavori3d([piccolo, grande], P);
    expect(misti.some((c) => c.alMinimo)).toBe(false);
    expect(misti[0].prezzo).toBeLessThan(20);
    expect(misti[1].prezzo).toBe(calcolaLavoro3d(grande, P).prezzo);
    // stampanti diverse: ognuna ha il suo minimo
    const altra = calcolaLavori3d([piccolo, { ...piccolo, stampanteId: "grande" }], P);
    expect(altra[0].prezzo).toBe(20);
    expect(altra[1].prezzo).toBe(100);
    // la sola progettazione non prende minimo
    expect(calcolaLavori3d([{ ...base, stampanteId: "bambu", oreProgettazione: 2 }], P)[0].prezzo).toBe(0);
  });
});
