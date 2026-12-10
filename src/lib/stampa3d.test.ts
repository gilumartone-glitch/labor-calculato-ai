import { describe, expect, it } from "vitest";
import { PARAMETRI_3D_DEFAULT as P, calcolaLavoro3d, costoOreMacchina, idrataParametri3d, scontoQuantitaPct } from "./stampa3d";

const base = { id: "x", descrizione: "", costoProgramma: 0, oreStampa: 0, quantita: 1, orePreparazione: 0, oreFinitura: 0 };

describe("stampa 3D", () => {
  it("pezzo piccolo Bambu: sotto il minimo sale a 30 €", () => {
    const c = calcolaLavoro3d({ ...base, stampanteId: "bambu", costoProgramma: 3, oreStampa: 4, orePreparazione: 0.25 }, P);
    expect(c.totaleCalcolato).toBeCloseTo(25.25, 2);
    expect(c.alMinimo).toBe(true);
    expect(c.prezzo).toBe(30);
  });

  it("pezzo grande: fasce orarie e riserva rischio", () => {
    const c = calcolaLavoro3d({ ...base, stampanteId: "grande", costoProgramma: 120, oreStampa: 40, orePreparazione: 1 }, P);
    expect(c.oreMacchina).toBeCloseTo(408, 2);
    expect(c.riserva).toBeCloseTo(70.56, 2);
    expect(c.prezzo).toBeCloseTo(693.56, 2);
  });

  it("oltre la seconda soglia applica lo sconto maggiore", () => {
    expect(costoOreMacchina(60, 10, P)).toBeCloseTo(100 + 400 * 0.8 + 100 * 0.65, 6);
  });

  it("sconto quantità per fasce", () => {
    expect(scontoQuantitaPct(9, P)).toBe(0);
    expect(scontoQuantitaPct(10, P)).toBe(15);
    expect(scontoQuantitaPct(50, P)).toBe(30);
  });

  it("prezzo totale = prezzo a pezzo × quantità", () => {
    const c = calcolaLavoro3d({ ...base, stampanteId: "bambu", costoProgramma: 1.13, oreStampa: 2.7, quantita: 12, orePreparazione: 0.5 }, P);
    expect(c.prezzo).toBeCloseTo(c.prezzoPezzo * 12, 6);
  });

  it("parametri salvati incompleti prendono i valori di partenza", () => {
    const p = idrataParametri3d({ manodoperaOra: "40" });
    expect(p.manodoperaOra).toBe(40);
    expect(p.stampanti).toHaveLength(2);
    expect(p.moltiplicatoreMateriali).toBe(1.5);
  });
});
