import { describe, expect, it } from "vitest";
import {
  PROFILI_LETTORE, contaColori, controllaLettura, densitaMateriale, entraNelVolume, intervallo, mancaPerLeggere,
  cambiTesta, completaMisure, letturaImpossibile, quotaDa, letturaSuperata, testoRiempimento, scalaMisure, scalaTutte, normalizzaLettura, numeroColori, profiloPer, stimaDaModello, testoColore,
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

  it("senza nessuna misura scritta (modello 3D) le mette tutte e tre", () => {
    expect(completaMisure([0, 0, 0], [450, 450, 30])).toEqual([45, 45, 3]);
    expect(completaMisure([], [123, 87, 204])).toEqual([12.3, 8.7, 20.4]);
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

  it("dal modello 3D: la cornice di prova del laboratorio torna col suo preventivo", () => {
    // cornice 45 × 45 cm, alta 3 cm e spessa 1 cm, LAB-Z in PLA al 10%: «deve uscire intorno ai 13 €»
    // con la formula del progetto: (grammi × 0,0222 + ore × 1,12 × 0,71) × 1,10
    const perimetro = 4 * 440, volume = perimetro * 10 * 30, area = perimetro * 2 * (10 + 30);
    const l = stimaDaModello({ volume, area, ingombro: [450, 450, 30], chiuso: true, sottoSbalzi: 0, areaSbalzi: 0, areaOrizzontale: perimetro * 2 * 10 }, 1, PROFILI_LETTORE.labz, { materiale: "PLA-PROX", colori: 1, riempimentoPct: 10 })!;
    const costo = (l.pesoGrammi * 0.0222 + l.oreSlicer * 1.12 * 0.71) * 1.1;
    expect(costo).toBeGreaterThan(12);
    expect(costo).toBeLessThan(14.5);
    expect(l.dimensioniMm).toEqual([450, 450, 30]);
    expect(l.layer).toBe(40);
    expect(l.daModello).toBe(true);
    // un pezzo così sottile è quasi tutto guscio
    expect(l.voci.pareti).toBeGreaterThan(l.voci.riempimento * 10);
    expect(controllaLettura(l, { misureCm: [45, 45, 3], materiale: "PLA-PROX", colori: 1 }, PROFILI_LETTORE.labz)).toEqual([]);
  });

  it("dal modello 3D: il peso non supera mai il pieno, e la scala conta al cubo", () => {
    // cubetto da 10 mm: più parete che volume, quindi pieno
    const cubo = { volume: 1000, area: 600, ingombro: [10, 10, 10] as [number, number, number], chiuso: true, sottoSbalzi: 0, areaSbalzi: 0, areaOrizzontale: 200 };
    const piccolo = stimaDaModello(cubo, 1, PROFILI_LETTORE.labz, { materiale: "PLA", colori: 1, riempimentoPct: null })!;
    expect(piccolo.pesoGrammi).toBeCloseTo(1.2, 1);
    expect(letturaImpossibile(piccolo, "PLA")).toBe(false);
    // lo stesso modello dieci volte più grande, pieno al 100%: mille volte il peso
    const grande = stimaDaModello(cubo, 10, PROFILI_LETTORE.h3c, { materiale: "PLA", colori: 1, riempimentoPct: 100 })!;
    expect(grande.pesoGrammi).toBeCloseTo(1240, 0);
    expect(grande.dimensioniMm).toEqual([100, 100, 100]);
  });

  it("dal modello 3D: più riempimento e più colori pesano e durano di più; gli sbalzi vengono segnalati", () => {
    const m = { volume: 500000, area: 40000, ingombro: [100, 100, 100] as [number, number, number], chiuso: true, sottoSbalzi: 200000, areaSbalzi: 4000, areaOrizzontale: 12000 };
    const base = stimaDaModello(m, 1, PROFILI_LETTORE.h3c, { materiale: "PLA", colori: 1, riempimentoPct: 15 })!;
    const pieno = stimaDaModello(m, 1, PROFILI_LETTORE.h3c, { materiale: "PLA", colori: 1, riempimentoPct: 60 })!;
    const colori = stimaDaModello(m, 1, PROFILI_LETTORE.h3c, { materiale: "PLA", colori: 3, riempimentoPct: 15 })!;
    expect(pieno.pesoGrammi).toBeGreaterThan(base.pesoGrammi);
    expect(colori.voci.spurgo).toBeGreaterThan(0);
    expect(colori.oreSlicer).toBeGreaterThan(base.oreSlicer);
    expect(colori.cambiColore).toBe(base.layer * 2);
    expect(base.voci.supporti).toBeGreaterThan(0);
    expect(base.note.join(" ")).toMatch(/sbalzo/);
    // sulla LAB-Z niente supporti e niente multicolore: lo dice
    const labz = stimaDaModello(m, 1, PROFILI_LETTORE.labz, { materiale: "PLA", colori: 3, riempimentoPct: null })!;
    expect(labz.voci.supporti).toBe(0);
    expect(labz.voci.spurgo).toBe(0);
    expect(labz.note.join(" ")).toMatch(/non mette supporti/);
  });

  it("dal modello 3D: su forme note il guscio torna con la geometria", () => {
    // sfera di raggio 50 mm con parete da 3 mm: il guscio vero è V − V(r − 3)
    const r = 50, V = (4 / 3) * Math.PI * r ** 3, A = 4 * Math.PI * r ** 2;
    const vero = (V - (4 / 3) * Math.PI * (r - 3) ** 3) * 1.24 / 1000;
    // su una sfera circa il 29% della superficie è entro 45° dall'orizzontale (le due calotte)
    const sfera = stimaDaModello({ volume: V, area: A, ingombro: [100, 100, 100], chiuso: true, sottoSbalzi: 0, areaSbalzi: 0, areaOrizzontale: A * 0.293 }, 1, PROFILI_LETTORE.labz, { materiale: "PLA", colori: 1, riempimentoPct: 0 })!;
    // le calotte hanno le chiusure (1,9 mm) invece della parete piena: il peso sta un po' sotto il guscio da 3 mm, mai sopra
    expect(sfera.pesoGrammi).toBeGreaterThan(vero * 0.75);
    expect(sfera.pesoGrammi).toBeLessThan(vero * 1.02);
    // cilindro pieno alto 100, raggio 20, riempimento 100%: è il peso del pieno, qualunque sia il guscio
    const Vc = Math.PI * 400 * 100;
    const pieno = stimaDaModello({ volume: Vc, area: 2 * Math.PI * 20 * 100 + 2 * Math.PI * 400, ingombro: [40, 40, 100], chiuso: true, sottoSbalzi: 0, areaSbalzi: 0, areaOrizzontale: 2 * Math.PI * 400 }, 1, PROFILI_LETTORE.h3c, { materiale: "PLA", colori: 1, riempimentoPct: 100 })!;
    expect(pieno.pesoGrammi).toBeCloseTo(Vc * 1.24 / 1000, 0);
  });

  it("dal modello 3D: un modello aperto o vuoto non passa per buono", () => {
    const aperto = stimaDaModello({ volume: 1000, area: 600, ingombro: [10, 10, 10], chiuso: false, sottoSbalzi: 0, areaSbalzi: 0, areaOrizzontale: 200 }, 1, PROFILI_LETTORE.h3c, { materiale: "PLA", colori: 1, riempimentoPct: null })!;
    expect(aperto.incertezzaPct).toBe(35);
    expect(aperto.note.join(" ")).toMatch(/non è una superficie chiusa/);
    expect(stimaDaModello({ volume: 0, area: 0, ingombro: [0, 0, 0], chiuso: false, sottoSbalzi: 0, areaSbalzi: 0, areaOrizzontale: 200 }, 1, PROFILI_LETTORE.h3c, { materiale: "PLA", colori: 1, riempimentoPct: null })).toBeNull();
  });

  it("monocolore o multicolore: il numero dei colori viene dalla scelta", () => {
    expect(numeroColori({ multicolore: false, numeroColori: "5", colori: "bianco e nero" })).toBe(1);
    expect(numeroColori({ multicolore: true, numeroColori: "3" })).toBe(3);
    expect(numeroColori({ multicolore: true, numeroColori: "" })).toBe(2);
    expect(numeroColori({ multicolore: true, numeroColori: "1" })).toBe(2);
    expect(numeroColori({ multicolore: true, numeroColori: "40" })).toBe(16);
    // righe di prima della scelta: si legge il testo
    expect(numeroColori({ colori: "blu, rosso" })).toBe(2);
    expect(numeroColori({})).toBe(1);
  });

  it("scrive il colore per il preventivo", () => {
    expect(testoColore({ multicolore: false, colori: " bianco " })).toBe("monocolore bianco");
    expect(testoColore({ multicolore: false })).toBe("monocolore");
    expect(testoColore({ multicolore: true, numeroColori: "3", colori: "bianco, rosso, nero" })).toBe("multicolore (3 colori): bianco, rosso, nero");
    expect(testoColore({ multicolore: true })).toBe("multicolore (2 colori)");
    expect(testoColore({ colori: "verde" })).toBe("colore verde");
    expect(testoColore({})).toBe("");
    // riempimento sul preventivo: quello scritto, altrimenti lo standard della stampante
    expect(testoRiempimento("", PROFILI_LETTORE.h3c)).toBe("riempimento 15%");
    expect(testoRiempimento("40", PROFILI_LETTORE.h3c)).toBe("riempimento 40%");
    expect(testoRiempimento("", PROFILI_LETTORE.labz)).toBe("riempimento 0% (cavo)");
    expect(testoRiempimento("100", PROFILI_LETTORE.labz)).toBe("riempimento 100% (pieno)");
    expect(testoRiempimento("12,5", null)).toBe("riempimento 12,5%");
    expect(testoRiempimento("", null)).toBe("");
    // un lato cambia, gli altri seguono in proporzione
    expect(scalaMisure([45, 45, 3], 0, 90)).toEqual(["", "90", "6"]);
    expect(scalaMisure([45, 45, 3], 2, 1.5)).toEqual(["22,5", "22,5", ""]);
    expect(scalaMisure([26, 9, 20], 2, 30)).toEqual(["39", "13,5", ""]);
    expect(scalaMisure([10, 0, 20], 0, 5)).toEqual(["", "", "10"]);
    expect(scalaMisure([45, 45, 3], 0, 0)).toBeNull();
    expect(scalaMisure([0, 45, 3], 0, 10)).toBeNull();
    // scala in percentuale: tutte e tre insieme
    expect(scalaTutte([45, 45, 3], 150)).toEqual(["67,5", "67,5", "4,5"]);
    expect(scalaTutte([10, 0, 20], 50)).toEqual(["5", "", "10"]);
    expect(scalaTutte([45, 45, 3], 100)).toBeNull();
    expect(scalaTutte([0, 0, 0], 200)).toBeNull();
  });

  it("multicolore costa di più: più materiale e più tempo dallo stesso modello, e la lettura vecchia non vale più", () => {
    const m = { volume: 500000, area: 40000, ingombro: [100, 100, 100] as [number, number, number], chiuso: true, sottoSbalzi: 0, areaSbalzi: 0, areaOrizzontale: 12000 };
    const mono = stimaDaModello(m, 1, PROFILI_LETTORE.h3c, { materiale: "PLA", colori: 1, riempimentoPct: null })!;
    const multi = stimaDaModello(m, 1, PROFILI_LETTORE.h3c, { materiale: "PLA", colori: 3, riempimentoPct: null })!;
    expect(multi.pesoGrammi).toBeCloseTo(mono.pesoGrammi * 1.1, 0); // 10% di spurgo
    // due colori in più: 9 secondi per layer ciascuno
    expect(multi.oreSlicer - mono.oreSlicer).toBeGreaterThan((mono.layer * 2 * 9) / 3600 - 0.02);
    expect(multi.cambiColore).toBe(mono.layer * 2);
    expect(multi.quotaMulticolore).toBe(100);
    expect(mono.colori).toBe(1);
    expect(multi.colori).toBe(3);
    expect(letturaSuperata(mono, 1)).toBe(false);
    expect(letturaSuperata(mono, 3)).toBe(true);
    expect(letturaSuperata(null, 3)).toBe(false);
    // riempimento: una lettura fatta allo standard non vale più se ora chiedo il 40%; le letture vecchie, che non lo ricordano, non danno avvisi
    expect(mono.riempimentoChiesto).toBeNull();
    expect(letturaSuperata(mono, 1, null, 40)).toBe(true);
    expect(letturaSuperata(mono, 1, null, null)).toBe(false);
    expect(letturaSuperata({ ...mono, riempimentoChiesto: 15 }, 1, null, 15)).toBe(false);
    expect(letturaSuperata({ ...mono, riempimentoChiesto: undefined }, 1, null, 40)).toBe(false);
    // le letture di prima, senza il dato, non si danno per superate
    expect(letturaSuperata({ ...mono, colori: undefined }, 3)).toBe(false);
  });

  it("i cambi testa si contano solo nei layer a più colori, e stanno nel tempo", () => {
    expect(cambiTesta(500, 1, 100)).toBe(0);
    expect(cambiTesta(500, 2, 100)).toBe(500);
    expect(cambiTesta(500, 4, 100)).toBe(1500);
    expect(cambiTesta(500, 3, 20)).toBe(200);
    expect(cambiTesta(500, 3, 0)).toBe(0);
    expect(quotaDa("")).toBeNull();
    expect(quotaDa(" 20 % ")).toBe(20);
    expect(quotaDa("250")).toBe(100);
    expect(quotaDa("boh")).toBeNull();

    // una scritta a due colori sul 20% dell'altezza: un quinto dei cambi e dello spurgo di un pezzo tutto a due colori
    const m = { volume: 500000, area: 40000, ingombro: [100, 100, 100] as [number, number, number], chiuso: true, sottoSbalzi: 0, areaSbalzi: 0, areaOrizzontale: 12000 };
    const d = { materiale: "PLA", colori: 2, riempimentoPct: null };
    const mono = stimaDaModello(m, 1, PROFILI_LETTORE.h3c, { ...d, colori: 1 })!;
    const tutto = stimaDaModello(m, 1, PROFILI_LETTORE.h3c, d)!;
    const fascia = stimaDaModello(m, 1, PROFILI_LETTORE.h3c, { ...d, quotaMulticolorePct: 20 })!;
    expect(tutto.cambiColore).toBe(500);
    expect(fascia.cambiColore).toBe(100);
    expect(fascia.voci.spurgo).toBeCloseTo(tutto.voci.spurgo / 5, 0);
    // il tempo in più è quello dei cambi (9 s l'uno) più quello dello spurgo depositato
    const piu = (l: typeof tutto) => (l.oreSlicer - mono.oreSlicer) * 3600;
    expect(piu(tutto)).toBeGreaterThan(500 * 9);
    expect(piu(fascia)).toBeGreaterThan(100 * 9 - 40);
    expect(piu(fascia)).toBeLessThan(piu(tutto) / 4);
    expect(fascia.quotaChiesta).toBe(20);
    expect(tutto.quotaChiesta).toBeNull();
    // cambiare la quota dopo la lettura la rende superata
    expect(letturaSuperata(fascia, 2, 20)).toBe(false);
    expect(letturaSuperata(fascia, 2, 50)).toBe(true);
    expect(letturaSuperata(fascia, 2, null)).toBe(true);
  });

  it("dice che cosa manca prima di leggere", () => {
    expect(mancaPerLeggere({ profilo: PROFILI_LETTORE.h3c, materiale: "PLA", misureCm: [0, 0, 20], haImmagine: true })).toEqual([]);
    const m = mancaPerLeggere({ profilo: null, materiale: " ", misureCm: [0, 0, 0], haImmagine: false });
    expect(m).toHaveLength(4);
  });
});
