import { describe, expect, it } from "vitest";
import { PARAMETRI_3D_DEFAULT as P, calcolaLavoro3d, idrataParametri3d, materialiPer, scontoQuantitaPct } from "./stampa3d";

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
});
