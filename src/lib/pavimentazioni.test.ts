import { describe, expect, it } from "vitest";
import {
  accessoriPer, areaTotale, calcolaPavimentazione, perimetroTotale, pezzeIntere,
  cosaManca, daMagazzino, daVoceListino, etichettaMagazzino, posaMigliore, posaPannelli, posaRotolo, poseDi,
  type ArticoloPavimento,
} from "./pavimentazioni";

const rotolo = (p: Partial<Extract<ArticoloPavimento, { tipo: "rotolo" }>> = {}): Extract<ArticoloPavimento, { tipo: "rotolo" }> => ({
  id: "r", nome: "PVC scenico", tipo: "rotolo", larghezza: 2, lunghezzaPezza: 25, prezzoMq: 10, ...p,
});
const pannello = (p: Partial<Extract<ArticoloPavimento, { tipo: "pannello" }>> = {}): Extract<ArticoloPavimento, { tipo: "pannello" }> => ({
  id: "p", nome: "Pannello truciolare", tipo: "pannello", larghezza: 1, lunghezza: 2, prezzoPannello: 30, ...p,
});
const area = (larghezza: number, lunghezza: number) => ({ id: "a", larghezza, lunghezza });

describe("posaRotolo", () => {
  it("conta le strisce intere e le arrotonda per eccesso", () => {
    // 5 m da coprire con pezze da 2 m: 3 strisce (l'ultima si taglia)
    const p = posaRotolo(area(5, 8), rotolo(), "lunghezza");
    expect(p.strisce).toBe(3);
    expect(p.lunghezzaStriscia).toBe(8);
    expect(p.metriLineari).toBe(24);
    expect(p.mqComprati).toBe(48);
    expect(p.mqUtili).toBe(40);
    expect(p.sfridoMq).toBe(8);
    expect(p.prezzo).toBe(480);
  });

  it("gira le strisce nell'altro verso e cambia il conto", () => {
    const p = posaRotolo(area(5, 8), rotolo(), "larghezza");
    expect(p.strisce).toBe(4); // 8 m / 2 m
    expect(p.lunghezzaStriscia).toBe(5);
    expect(p.mqComprati).toBe(40); // esatto, nessuno sfrido
    expect(p.sfridoMq).toBe(0);
  });

  it("conta una giunzione in meno delle strisce", () => {
    expect(posaRotolo(area(5, 8), rotolo(), "lunghezza").metriGiunzioni).toBe(16); // 2 giunzioni da 8 m
    expect(posaRotolo(area(2, 8), rotolo(), "lunghezza").metriGiunzioni).toBe(0); // una striscia sola
  });

  it("non inventa niente con misure mancanti", () => {
    expect(posaRotolo(area(0, 8), rotolo(), "lunghezza").mqComprati).toBe(0);
    expect(posaRotolo(area(5, 8), rotolo({ larghezza: 0 }), "lunghezza").prezzo).toBe(0);
  });

  it("non aggiunge una striscia per un errore di decimali", () => {
    // 6 / 1.5 fa 4 esatte, ma in virgola mobile può venire 4.000000000000001
    expect(posaRotolo(area(6, 3), rotolo({ larghezza: 1.5 }), "lunghezza").strisce).toBe(4);
  });
});

describe("posaPannelli", () => {
  it("conta i pannelli nei due versi", () => {
    // area 4x6 con pannelli 1x2: dritti 4 x 3 = 12
    const p = posaPannelli(area(4, 6), pannello(), "lunghezza");
    expect([p.perLarghezza, p.perLunghezza, p.pannelli]).toEqual([4, 3, 12]);
    expect(p.mqComprati).toBe(24);
    expect(p.sfridoMq).toBe(0);
    expect(p.prezzo).toBe(360);
  });

  it("girati conta diversamente e può costare di più", () => {
    // 2x2 con pannelli 1x2: dritti 2x1 = 2; girati 1x2 = 2
    expect(posaPannelli(area(2, 2), pannello(), "lunghezza").pannelli).toBe(2);
    // 3x2: dritti 3x1 = 3 pannelli; girati 2x1 = 2 pannelli (ma avanza)
    expect(posaPannelli(area(3, 2), pannello(), "lunghezza").pannelli).toBe(3);
    expect(posaPannelli(area(3, 2), pannello(), "larghezza").pannelli).toBe(4);
  });

  it("conta le giunzioni fra le file nei due versi", () => {
    const p = posaPannelli(area(4, 6), pannello(), "lunghezza");
    expect(p.metriGiunzioni).toBe(3 * 6 + 2 * 4); // 3 giunzioni verticali, 2 orizzontali
  });
});

describe("poseDi e posaMigliore", () => {
  it("mette davanti la posa che costa meno", () => {
    const pose = poseDi(area(5, 8), rotolo());
    expect(pose[0].mqComprati).toBe(40);
    expect(pose[0].verso).toBe("larghezza");
    expect(pose).toHaveLength(2);
  });

  it("a parità di prezzo tiene quella che butta meno", () => {
    const m = posaMigliore(area(4, 4), rotolo());
    expect(m?.sfridoMq).toBe(0);
  });

  it("torna null quando non c'è niente da calcolare", () => {
    expect(posaMigliore(area(0, 0), rotolo())).toBeNull();
  });
});

describe("pezzeIntere", () => {
  it("sceglie la lunghezza che fa avanzare meno", () => {
    const r = rotolo({ lunghezzaPezza: 25, altreLunghezze: [20, 15] });
    expect(pezzeIntere(40, r)).toEqual({ lunghezza: 20, pezze: 2, metriAvanzo: 0 });
    expect(pezzeIntere(30, r)).toEqual({ lunghezza: 15, pezze: 2, metriAvanzo: 0 });
  });

  it("arrotonda per eccesso quando non torna esatto", () => {
    expect(pezzeIntere(26, rotolo())).toEqual({ lunghezza: 25, pezze: 2, metriAvanzo: 24 });
  });

  it("torna null se l'articolo si taglia al metro", () => {
    expect(pezzeIntere(40, rotolo({ lunghezzaPezza: 0 }))).toBeNull();
    expect(pezzeIntere(0, rotolo())).toBeNull();
  });
});

describe("accessori", () => {
  const base = { metriGiunzioni: 16, perimetro: 26, mqUtili: 40 };

  it("il nastro somma giunzioni e perimetro solo se richiesti", () => {
    expect(accessoriPer(base, { nastro: { giunzioni: true, perimetro: false } }).nastroMetri).toBe(16);
    expect(accessoriPer(base, { nastro: { giunzioni: true, perimetro: true } }).nastroMetri).toBe(42);
    expect(accessoriPer(base, {}).nastroMetri).toBe(0);
  });

  it("conta i rotoli di nastro per eccesso", () => {
    const a = accessoriPer(base, { nastro: { giunzioni: true, perimetro: true, metriPerRotolo: 33 } });
    expect(a.nastroRotoli).toBe(2); // 42 m su pezze da 33
  });

  it("il collante va a consumo sui metri quadri utili", () => {
    const a = accessoriPer(base, { collante: { consumoPerMq: 0.3, perConfezione: 5, unita: "kg" } });
    expect(a.collanteQuantita).toBe(12);
    expect(a.collanteConfezioni).toBe(3);
    expect(a.collanteUnita).toBe("kg");
  });

  it("i profili vanno sul perimetro, a barre intere", () => {
    const a = accessoriPer(base, { profili: { lunghezzaBarra: 3 } });
    expect(a.profiliMetri).toBe(26);
    expect(a.profiliBarre).toBe(9);
  });

  it("senza misura della confezione non inventa i pezzi", () => {
    const a = accessoriPer(base, { nastro: { giunzioni: true, perimetro: true }, collante: { consumoPerMq: 0.3 }, profili: { lunghezzaBarra: 0 } });
    expect(a.nastroRotoli).toBeNull();
    expect(a.collanteConfezioni).toBeNull();
    expect(a.profiliBarre).toBeNull();
  });
});

describe("calcolaPavimentazione", () => {
  const aree = [{ id: "1", larghezza: 5, lunghezza: 8 }, { id: "2", larghezza: 2, lunghezza: 3 }];

  it("somma più aree e sceglie per ognuna la posa migliore", () => {
    const c = calcolaPavimentazione(aree, rotolo());
    expect(c.mqUtili).toBe(46); // 40 + 6
    expect(c.mqComprati).toBe(46); // entrambe senza sfrido, girando le strisce
    expect(c.sfridoMq).toBe(0);
    expect(c.prezzoMateriale).toBe(460);
    expect(c.pose).toHaveLength(2);
  });

  it("conta le pezze intere per i rotoli e i pannelli per i pannelli", () => {
    expect(calcolaPavimentazione(aree, rotolo()).pezze).toEqual({ lunghezza: 25, pezze: 1, metriAvanzo: 2 });
    const p = calcolaPavimentazione(aree, pannello());
    expect(p.pezze).toBeNull();
    expect(p.pannelli).toBeGreaterThan(0);
  });

  it("porta dentro gli accessori con il perimetro di tutte le aree", () => {
    const c = calcolaPavimentazione(aree, rotolo(), { profili: { lunghezzaBarra: 3 }, collante: { consumoPerMq: 0.25 } });
    expect(c.perimetro).toBe(perimetroTotale(aree));
    expect(c.perimetro).toBe(36); // 26 + 10
    expect(c.accessori.profiliBarre).toBe(12);
    expect(c.accessori.collanteQuantita).toBe(11.5);
  });

  it("scarta le aree senza misure e regge il caso vuoto", () => {
    const c = calcolaPavimentazione([{ id: "x", larghezza: 0, lunghezza: 5 }], rotolo());
    expect(c.pose).toHaveLength(0);
    expect(c.prezzoMateriale).toBe(0);
    expect(c.sfridoPct).toBe(0);
    expect(areaTotale([])).toBe(0);
  });
});

describe("daMagazzino", () => {
  const art = { nome: "PVC scenico", codice: "PVC01", um: "m2" as const };

  it("fa un rotolo dall'altezza della variante, col prezzo al m²", () => {
    const a = daMagazzino(art, { codice: "V1", colore: "Nero", altezza_cm: 200, spessore_mm: 2, prezzo_um: 12 }, "x");
    expect(a.tipo).toBe("rotolo");
    expect(a.larghezza).toBe(2);
    expect(a).toMatchObject({ nome: "PVC scenico · Nero", spessoreMm: 2, colori: ["Nero"] });
    if (a.tipo === "rotolo") expect(a.prezzoMq).toBe(12);
    expect(a.nota).toBe("Magazzino PVC01/V1");
  });

  it("dal prezzo al metro lineare ricava quello al m² usando l'altezza", () => {
    const a = daMagazzino({ ...art, um: "m" }, { codice: "V2", altezza_cm: 160, prezzo_um: 8 }, "x");
    if (a.tipo === "rotolo") expect(a.prezzoMq).toBe(5); // 8 € al metro su 1,60 m di altezza
  });

  it("fa un pannello quando la variante ha un formato", () => {
    const a = daMagazzino({ ...art, um: "pz" }, { codice: "V3", formato_larghezza_mm: 1000, formato_altezza_mm: 2000, prezzo_um: 30 }, "x");
    expect(a.tipo).toBe("pannello");
    if (a.tipo === "pannello") expect([a.larghezza, a.lunghezza, a.prezzoPannello]).toEqual([1, 2, 30]);
  });

  it("non inventa il prezzo quando l'unità di misura non torna", () => {
    const a = daMagazzino({ ...art, um: "pz" }, { codice: "V4", altezza_cm: 200, prezzo_um: 50 }, "x");
    if (a.tipo === "rotolo") expect(a.prezzoMq).toBe(0);
    const b = daMagazzino({ ...art, um: "m2" }, { codice: "V5", formato_larghezza_mm: 1000, formato_altezza_mm: 2000, prezzo_um: 9 }, "x");
    if (b.tipo === "pannello") expect(b.prezzoPannello).toBe(0);
  });

  it("regge una variante senza misure e senza prezzo", () => {
    const a = daMagazzino(art, { codice: "V6" }, "x");
    expect(a.tipo).toBe("rotolo");
    expect(a.nome).toBe("PVC scenico");
    if (a.tipo === "rotolo") expect([a.larghezza, a.prezzoMq]).toEqual([0, 0]);
  });

  it("l'etichetta dice codice, colore, misura e prezzo", () => {
    expect(etichettaMagazzino(art, { codice: "V1", colore: "Nero", altezza_cm: 200, prezzo_um: 12 })).toBe("V1 · Nero · h 2 m · € 12.00/m²");
    expect(etichettaMagazzino({ ...art, um: "pz" }, { codice: "V3", formato_larghezza_mm: 1000, formato_altezza_mm: 2000 })).toBe("V3 · 1 × 2 m");
  });
});

describe("daVoceListino", () => {
  const voce = { id: "v1", nome: "PVC · Nero", um: "m2" as const, spessoreMm: 2, altezzaCm: 200, formatoMm: null, prezzoUm: 12, colore: "Nero" };

  it("legge un rotolo dall'altezza e tiene i dati di reparto", () => {
    const a = daVoceListino(voce, { lunghezzaPezza: 25, altreLunghezze: [20, 0] });
    expect(a.tipo).toBe("rotolo");
    if (a.tipo === "rotolo") expect([a.larghezza, a.prezzoMq, a.lunghezzaPezza, a.altreLunghezze]).toEqual([2, 12, 25, [20]]);
  });

  it("converte il prezzo dal metro lineare con l'altezza", () => {
    const a = daVoceListino({ ...voce, um: "m", prezzoUm: 8, altezzaCm: 160 });
    if (a.tipo === "rotolo") expect(a.prezzoMq).toBe(5);
  });

  it("col formato diventa un pannello", () => {
    const a = daVoceListino({ ...voce, um: "pz", formatoMm: { larghezza: 1000, altezza: 2000 }, prezzoUm: 30 });
    expect(a.tipo).toBe("pannello");
    if (a.tipo === "pannello") expect([a.larghezza, a.lunghezza, a.prezzoPannello]).toEqual([1, 2, 30]);
  });

  it("senza dati di reparto il rotolo non ha lunghezza pezza", () => {
    const a = daVoceListino(voce);
    if (a.tipo === "rotolo") expect(a.lunghezzaPezza).toBe(0);
  });

  it("il calcolo funziona lo stesso senza lunghezza pezza, solo senza contare le pezze", () => {
    const c = calcolaPavimentazione([{ id: "a", larghezza: 5, lunghezza: 8 }], daVoceListino(voce));
    expect(c.mqComprati).toBe(40);
    expect(c.pezze).toBeNull();
  });
});

describe("cosaManca", () => {
  it("elenca quello che impedisce il calcolo", () => {
    const vuoto = daVoceListino({ id: "v", nome: "X", um: "pz", spessoreMm: null, altezzaCm: null, formatoMm: null, prezzoUm: null, colore: null });
    expect(cosaManca(vuoto)).toHaveLength(3);
  });

  it("su un rotolo completo resta solo la lunghezza pezza se manca", () => {
    const a = daVoceListino({ id: "v", nome: "X", um: "m2", spessoreMm: null, altezzaCm: 200, formatoMm: null, prezzoUm: 10, colore: null });
    expect(cosaManca(a)).toEqual(["la lunghezza della pezza (serve solo per contare le pezze intere)"]);
  });

  it("un pannello completo non manca di niente", () => {
    const a = daVoceListino({ id: "v", nome: "X", um: "pz", spessoreMm: null, altezzaCm: null, formatoMm: { larghezza: 1000, altezza: 2000 }, prezzoUm: 30, colore: null });
    expect(cosaManca(a)).toEqual([]);
  });
});
