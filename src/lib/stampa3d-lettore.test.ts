import { describe, expect, it } from "vitest";
import {
  PROFILI_LETTORE, contaColori, controllaLettura, densitaMateriale, entraNelVolume, intervallo, mancaPerLeggere,
  completaMisure, letturaImpossibile, normalizzaLettura, profiloPer,
} from "./stampa3d-lettore";

const grezza = (extra: Record<string, unknown> = {}) => ({
  tipo_immagine: "foto", da_slicer: false, dimensioni_mm: { x: 120, y: 90, z: 200 }, misure_stimate: ["profondità"],
  peso: { pareti_g: 140, base_chiusura_g: 12.34, riempimento_g: 60, supporti_g: 8, spurgo_g: 0, totale_g: 999 },
  ore_slicer: 9.5, layer: 1000, cambi_colore: 0, incertezza_pct: 25, ipotesi: ["riempimento 15%"], note: [], ...extra,
});

describe("lettore stampa 3D", () => {
  it("riconosce il profilo dalla stampante del listino", () => {
    expect(profiloPer({ id: "bambu", nome: "Bambu Lab 30×30×30" })?.id).toBe("h3c");
    expect(profiloPer({ id: "grande", nome: "Grande formato 100×100×100" })?.id).toBe("labz");
    expect(profiloPer({ id: "x1", nome: "3DPRN LAB-Z" })?.id).toBe("labz");
    expect(profiloPer({ id: "x2", nome: "Resina" })).toBeNull();
    expect(profiloPer(null)).toBeNull();
  });

  it("il pezzo entra se entra girato in qualche modo; le misure non date non contano", () => {
    const v = PROFILI_LETTORE.h3c.volumeMm;
    expect(entraNelVolume([325, 330, 320], v)).toBe(true);
    expect(entraNelVolume([331, 100, 100], v)).toBe(false);
    expect(entraNelVolume([0, 0, 300], v)).toBe(true);
    expect(entraNelVolume([900, 800, 950], PROFILI_LETTORE.labz.volumeMm)).toBe(true);
  });

  it("conta i colori dal testo", () => {
    expect(contaColori("")).toBe(1);
    expect(contaColori("bianco")).toBe(1);
    expect(contaColori("nero e rosso")).toBe(2);
    expect(contaColori("blu, rosso, bianco")).toBe(3);
    expect(contaColori("4")).toBe(4);
    expect(contaColori("verde")).toBe(1); // la «e» dentro una parola non divide
  });

  it("il peso è la somma delle voci, non quello che dichiara il modello", () => {
    const l = normalizzaLettura(grezza())!;
    expect(l.pesoGrammi).toBe(220.3);
    expect(l.oreSlicer).toBe(9.5);
    expect(l.dimensioniMm).toEqual([120, 90, 200]);
    expect(l.misureStimate).toEqual(["profondità"]);
  });

  it("dallo slicer può arrivare solo il totale", () => {
    const l = normalizzaLettura(grezza({ tipo_immagine: "slicer", da_slicer: true, peso: { totale_g: 312.4 }, incertezza_pct: 0 }))!;
    expect(l.pesoGrammi).toBe(312.4);
    expect(l.daSlicer).toBe(true);
    expect(l.incertezzaPct).toBe(5);
  });

  it("senza peso o senza tempo non c'è lettura", () => {
    expect(normalizzaLettura(grezza({ ore_slicer: 0 }))).toBeNull();
    expect(normalizzaLettura(grezza({ peso: {} }))).toBeNull();
    expect(normalizzaLettura(null)).toBeNull();
    expect(normalizzaLettura("boh")).toBeNull();
  });

  it("l'incertezza di una stima da foto non scende sotto il 10% e non supera il 60%", () => {
    expect(normalizzaLettura(grezza({ incertezza_pct: 1 }))!.incertezzaPct).toBe(10);
    expect(normalizzaLettura(grezza({ incertezza_pct: 95 }))!.incertezzaPct).toBe(60);
    expect(normalizzaLettura(grezza({ incertezza_pct: "x" }))!.incertezzaPct).toBe(25);
  });

  it("una lettura sensata non dà avvisi", () => {
    const l = normalizzaLettura(grezza())!;
    expect(controllaLettura(l, { misureCm: [12, 9, 20], materiale: "PLA", colori: 1 }, PROFILI_LETTORE.h3c)).toEqual([]);
  });

  it("avvisa se il pezzo non entra, se pesa più del pieno, se peso e tempo non tornano", () => {
    const grande = normalizzaLettura(grezza({ dimensioni_mm: { x: 500, y: 90, z: 200 } }))!;
    expect(controllaLettura(grande, { misureCm: [50, 9, 20], materiale: "PLA", colori: 1 }, PROFILI_LETTORE.h3c).join(" ")).toMatch(/non entra/);
    // 20 × 20 × 20 mm pieni di PLA pesano circa 10 g
    const pesante = normalizzaLettura(grezza({ dimensioni_mm: { x: 20, y: 20, z: 20 }, ore_slicer: 6 }))!;
    expect(controllaLettura(pesante, { misureCm: [2, 2, 2], materiale: "PLA", colori: 1 }, PROFILI_LETTORE.h3c).join(" ")).toMatch(/blocco pieno/);
    expect(letturaImpossibile(pesante, "PLA")).toBe(true);
    expect(letturaImpossibile(grande, "PLA")).toBe(false);
    const lento = normalizzaLettura(grezza({ ore_slicer: 200 }))!;
    expect(controllaLettura(lento, { misureCm: [12, 9, 20], materiale: "PLA", colori: 1 }, PROFILI_LETTORE.h3c).join(" ")).toMatch(/non vanno d'accordo/);
  });

  it("avvisa se le misure usate non sono quelle scritte, e se servono più colori sulla macchina a un colore", () => {
    const l = normalizzaLettura(grezza())!;
    expect(controllaLettura(l, { misureCm: [30, 9, 20], materiale: "PLA", colori: 1 }, PROFILI_LETTORE.h3c).join(" ")).toMatch(/non coincidono/);
    // una misura sola scritta: non c'è niente da confrontare
    expect(controllaLettura(l, { misureCm: [0, 0, 20], materiale: "PLA", colori: 1 }, PROFILI_LETTORE.h3c)).toEqual([]);
    expect(controllaLettura(l, { misureCm: [12, 9, 20], materiale: "PLA", colori: 3 }, PROFILI_LETTORE.labz).join(" ")).toMatch(/un colore solo/);
  });

  it("dà l'intervallo attorno alla stima e la densità per materiale", () => {
    const i = intervallo(normalizzaLettura(grezza({ peso: { pareti_g: 200 }, ore_slicer: 10, incertezza_pct: 20 }))!);
    expect(i).toEqual({ pesoMin: 160, pesoMax: 240, oreMin: 8, oreMax: 12 });
    expect(densitaMateriale("PETG HF")).toBe(1.27);
    expect(densitaMateriale("PLA-PROX")).toBe(1.24);
    expect(densitaMateriale("ABS / ASA")).toBe(1.07);
  });

  it("riempie le misure lasciate vuote e non tocca quelle scritte", () => {
    // solo l'altezza scritta: larghezza e profondità arrivano dalla lettura
    expect(completaMisure([0, 0, 20], [120, 90, 200])).toEqual([12, 9, 20]);
    // la misura scritta resta quella, anche se la lettura la arrotonda diversa
    expect(completaMisure([0, 0, 20], [118, 87, 203])).toEqual([11.8, 8.7, 20]);
    expect(completaMisure([30, 0, 0], [300, 155, 421])).toEqual([30, 15.5, 42.1]);
    // tutte e tre scritte: niente da fare
    expect(completaMisure([12, 9, 20], [120, 90, 200])).toBeNull();
  });

  it("se il modello ha girato il pezzo, abbina la misura scritta all'asse che le somiglia", () => {
    // altezza 20 scritta, ma la lettura la mette sull'asse x
    expect(completaMisure([0, 0, 20], [200, 90, 120])).toEqual([9, 12, 20]);
    // due scritte e una vuota
    expect(completaMisure([12, 0, 20], [200, 120, 90])).toEqual([12, 9, 20]);
  });

  it("senza misure lette non inventa niente", () => {
    expect(completaMisure([0, 0, 20], [0, 0, 0])).toBeNull();
    expect(completaMisure([0, 0, 20], [0, 0, 200])).toBeNull();
    expect(completaMisure([0, 0, 20], [120, 0, 200])).toEqual([12, 0, 20]);
  });

  it("dice che cosa manca prima di leggere", () => {
    expect(mancaPerLeggere({ profilo: PROFILI_LETTORE.h3c, materiale: "PLA", misureCm: [0, 0, 20], haImmagine: true })).toEqual([]);
    const m = mancaPerLeggere({ profilo: null, materiale: " ", misureCm: [0, 0, 0], haImmagine: false });
    expect(m).toHaveLength(4);
  });
});
