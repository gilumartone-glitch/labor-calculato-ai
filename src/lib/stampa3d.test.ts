import { describe, expect, it } from "vitest";
import { PARAMETRI_3D_DEFAULT, calcolaLavoro3d, costoOreMacchina, idrataParametri3d, materialiPer, scontoQuantitaPct } from "./stampa3d";

// i casi storici usano i valori della prima versione
const P = idrataParametri3d({
  ...PARAMETRI_3D_DEFAULT,
  stampanti: [
    { id: "bambu", nome: "Bambu", tariffaOra: 3, minimo: 30, riservaPct: 0 },
    { id: "grande", nome: "Grande", tariffaOra: 12, minimo: 100, riservaPct: 12 },
  ],
  scontoQta1Pct: 15,
  scontoQta2Pct: 30,
  moltiplicatoreMateriali: 1.5,
});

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

  it("materiale: maggiorazione oraria, moltiplicatore e rischio extra", () => {
    // ABS/ASA su Bambu: ore +20%, ×1,4, rischio 0+5%
    const c = calcolaLavoro3d({ ...base, stampanteId: "bambu", materialeId: "abs-asa", costoProgramma: 10, oreStampa: 5 }, P);
    expect(c.tariffaOra).toBeCloseTo(3.6, 6);
    expect(c.materiali).toBeCloseTo(14, 6);
    expect(c.oreMacchina).toBeCloseTo(18, 6);
    expect(c.riserva).toBeCloseTo((14 + 18) * 0.05, 6);
  });

  it("senza costo dal programma usa peso × €/kg", () => {
    const c = calcolaLavoro3d({ ...base, stampanteId: "bambu", materialeId: "pla", pesoGrammi: 200, oreStampa: 1 }, P);
    expect(c.costoDaPeso).toBe(true);
    expect(c.costoBase).toBeCloseTo(4, 6);
  });

  it("listino filtrato per stampante", () => {
    expect(materialiPer("grande", P).every((m) => m.nome.includes("pellet"))).toBe(true);
    expect(materialiPer("bambu", P).some((m) => m.id === "pla")).toBe(true);
  });

  it("parametri della prima versione: si aggiornano solo i valori mai toccati", () => {
    const p = idrataParametri3d({
      stampanti: [
        { id: "bambu", nome: "Bambu", tariffaOra: 3, minimo: 40, riservaPct: 0 },
        { id: "grande", nome: "Grande", tariffaOra: 12, minimo: 100, riservaPct: 12 },
      ],
      scontoQta1Pct: 15, scontoQta2Pct: 30, moltiplicatoreMateriali: 1.5,
    });
    const bambu = p.stampanti.find((s) => s.id === "bambu")!;
    expect(bambu.tariffaOra).toBe(2.5);
    expect(bambu.minimo).toBe(40);
    expect(bambu.riservaPct).toBe(5);
    expect(p.stampanti.find((s) => s.id === "grande")!.tariffaOra).toBe(9);
    expect(p.scontoQta1Pct).toBe(10);
    expect(p.moltiplicatoreMateriali).toBe(1.3);
    expect(p.materiali.find((m) => m.id === "pla")!.moltiplicatore).toBe(1.3);
    // una volta salvati come versione attuale non si toccano più
    expect(idrataParametri3d({ ...p, scontoQta1Pct: 15 }).scontoQta1Pct).toBe(15);
  });

  it("parametri della versione 2: margini abbassati, modifiche a mano conservate", () => {
    const p = idrataParametri3d({
      versione: 2,
      stampanti: [
        { id: "bambu", nome: "Bambu", tariffaOra: 4, minimo: 25, riservaPct: 5 },
        { id: "grande", nome: "Grande", tariffaOra: 13, minimo: 120, riservaPct: 15 },
      ],
      materiali: [
        { id: "pla", nome: "PLA", stampanti: ["bambu"], euroKg: 18, moltiplicatore: 1.5, maggiorazioneOraPct: 0, rischioExtraPct: 0 },
        { id: "petg", nome: "PETG", stampanti: ["bambu"], euroKg: 22, moltiplicatore: 1.7, maggiorazioneOraPct: 10, rischioExtraPct: 3 },
      ],
      scontoQta1Pct: 10, scontoQta2Pct: 25, moltiplicatoreMateriali: 1.5,
    });
    const g = p.stampanti.find((s) => s.id === "grande")!;
    expect(p.stampanti.find((s) => s.id === "bambu")!.tariffaOra).toBe(2.5);
    expect(g.tariffaOra).toBe(13);
    expect(g.minimo).toBe(100);
    expect(g.riservaPct).toBe(10);
    expect(p.materiali.find((m) => m.id === "pla")!.moltiplicatore).toBe(1.3);
    expect(p.materiali.find((m) => m.id === "pla")!.euroKg).toBe(18);
    expect(p.materiali.find((m) => m.id === "petg")!.moltiplicatore).toBe(1.7);
  });

  it("esempi con i valori attuali: circa ×2 sul costo reale", () => {
    const D = PARAMETRI_3D_DEFAULT;
    const piccolo = calcolaLavoro3d({ ...base, stampanteId: "bambu", materialeId: "pla", costoProgramma: 3, oreStampa: 4, orePreparazione: 0.25 }, D);
    expect(piccolo.prezzo).toBe(23.35);
    const grande = calcolaLavoro3d({ ...base, stampanteId: "grande", materialeId: "pla-pellet", costoProgramma: 120, oreStampa: 40, orePreparazione: 1 }, D);
    expect(grande.prezzo).toBeCloseTo(536.6, 1);
  });

  it("progettazione: voce a parte, fuori da minimo e sconti", () => {
    const c = calcolaLavoro3d({ ...base, stampanteId: "bambu", costoProgramma: 3, oreStampa: 4, orePreparazione: 0.25, oreProgettazione: 2 }, P);
    expect(c.prezzo).toBe(30);
    expect(c.progettazione).toBe(80);
    expect(c.totaleLavoro).toBe(110);
  });

  it("parametri salvati incompleti prendono i valori di partenza", () => {
    const p = idrataParametri3d({ manodoperaOra: "40" });
    expect(p.manodoperaOra).toBe(40);
    expect(p.stampanti).toHaveLength(2);
    expect(p.moltiplicatoreMateriali).toBe(1.3);
  });
});
