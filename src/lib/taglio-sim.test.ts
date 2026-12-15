import { describe, expect, it } from "vitest";
import {
  PARAMETRI_TAGLIO_DEFAULT, componiContorni, durata, idrataParametriTaglio, leggiDxf, leggiSvg,
  misura, stimaTaglio, tipoFile, trattiDaPath, velocitaLaser,
} from "./taglio-sim";

const dxf = (...righe: (string | number)[]) => ["0", "SECTION", "2", "ENTITIES", ...righe.map(String), "0", "ENDSEC", "0", "EOF"].join("\n");
const linea = (x1: number, y1: number, x2: number, y2: number) => ["0", "LINE", "8", "0", "10", x1, "20", y1, "11", x2, "21", y2];
const mat = (id: string) => PARAMETRI_TAGLIO_DEFAULT.materiali.find((m) => m.id === id)!;

describe("lettura DXF", () => {
  it("un rettangolo fatto di quattro linee è un contorno solo, chiuso", () => {
    const d = leggiDxf(dxf(...linea(0, 0, 100, 0), ...linea(100, 0, 100, 50), ...linea(100, 50, 0, 50), ...linea(0, 50, 0, 0)));
    const c = componiContorni(d.tratti);
    expect(c).toHaveLength(1);
    expect(c[0].chiuso).toBe(true);
    expect(c[0].lunghezza).toBeCloseTo(300, 6);
    expect(c[0].angoli).toBe(4);
  });

  it("le linee si uniscono anche se disegnate in ordine e verso sparsi", () => {
    const d = leggiDxf(dxf(...linea(100, 50, 0, 50), ...linea(0, 0, 100, 0), ...linea(0, 0, 0, 50), ...linea(100, 50, 100, 0)));
    const c = componiContorni(d.tratti);
    expect(c).toHaveLength(1);
    expect(c[0].chiuso).toBe(true);
  });

  it("il cerchio misura la circonferenza e non ha angoli", () => {
    const d = leggiDxf(dxf("0", "CIRCLE", "10", 0, "20", 0, "40", 50));
    const c = componiContorni(d.tratti);
    expect(c[0].chiuso).toBe(true);
    expect(c[0].lunghezza).toBeGreaterThan(2 * Math.PI * 50 * 0.998);
    expect(c[0].lunghezza).toBeLessThanOrEqual(2 * Math.PI * 50);
    expect(c[0].angoli).toBe(0);
  });

  it("l'arco di 90 gradi misura un quarto di circonferenza", () => {
    const d = leggiDxf(dxf("0", "ARC", "10", 0, "20", 0, "40", 100, "50", 0, "51", 90));
    expect(componiContorni(d.tratti)[0].lunghezza).toBeCloseTo((Math.PI * 100) / 2, 0);
  });

  it("la polilinea chiusa conta anche il lato di chiusura", () => {
    const d = leggiDxf(dxf("0", "LWPOLYLINE", "90", 3, "70", 1, "10", 0, "20", 0, "10", 30, "20", 0, "10", 30, "20", 40));
    const c = componiContorni(d.tratti);
    expect(c[0].lunghezza).toBeCloseTo(30 + 40 + 50, 6);
  });

  it("il bulge 1 è un semicerchio", () => {
    const d = leggiDxf(dxf("0", "LWPOLYLINE", "90", 2, "70", 0, "10", 0, "20", 0, "42", 1, "10", 100, "20", 0));
    expect(componiContorni(d.tratti)[0].lunghezza).toBeCloseTo(Math.PI * 50, 0);
  });

  it("la vecchia POLYLINE con i VERTEX si legge", () => {
    const d = leggiDxf(dxf("0", "POLYLINE", "70", 0, "0", "VERTEX", "10", 0, "20", 0, "0", "VERTEX", "10", 10, "20", 0, "0", "SEQEND"));
    expect(componiContorni(d.tratti)[0].lunghezza).toBeCloseTo(10, 6);
  });

  it("legge l'unità dichiarata e avvisa di blocchi e testi non letti", () => {
    const testo = ["0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", "5", "0", "ENDSEC",
      "0", "SECTION", "2", "ENTITIES", ...linea(0, 0, 1, 0).map(String), "0", "INSERT", "2", "PEZZO", "0", "TEXT", "1", "ciao", "0", "DIMENSION", "0", "ENDSEC", "0", "EOF"].join("\r\n");
    const d = leggiDxf(testo);
    expect(d.unita).toBe("cm");
    expect(d.avvisi.join(" ")).toMatch(/blocchi/);
    expect(d.avvisi.join(" ")).toMatch(/testi/);
    expect(d.avvisi.join(" ")).not.toMatch(/quote/);
  });

  it("le definizioni dei blocchi non finiscono nel disegno", () => {
    const testo = ["0", "SECTION", "2", "BLOCKS", ...linea(0, 0, 999, 0).map(String), "0", "ENDSEC",
      "0", "SECTION", "2", "ENTITIES", ...linea(0, 0, 10, 0).map(String), "0", "ENDSEC", "0", "EOF"].join("\n");
    expect(misura(componiContorni(leggiDxf(testo).tratti)).lunghezza).toBeCloseTo(10, 6);
  });

  it("un file vuoto lo dice", () => {
    expect(leggiDxf(dxf()).avvisi.join(" ")).toMatch(/non ho trovato/);
  });
});

describe("lettura SVG", () => {
  it("usa la larghezza dichiarata per andare in millimetri", () => {
    const d = leggiSvg('<svg xmlns="http://www.w3.org/2000/svg" width="200mm" height="100mm" viewBox="0 0 2000 1000"><rect x="0" y="0" width="1000" height="500"/></svg>');
    const c = componiContorni(d.tratti);
    expect(c[0].lunghezza).toBeCloseTo(2 * (100 + 50), 4);
  });

  it("applica le trasformazioni dei gruppi", () => {
    const d = leggiSvg('<svg xmlns="http://www.w3.org/2000/svg" width="100mm" viewBox="0 0 100 100"><g transform="scale(2)"><line x1="0" y1="0" x2="10" y2="0"/></g></svg>');
    expect(componiContorni(d.tratti)[0].lunghezza).toBeCloseTo(20, 6);
  });

  it("i tracciati: linee, relative, chiusura e più sottotracciati", () => {
    const t = trattiDaPath("M0 0 h10 v10 h-10 z m20 0 l5 0");
    expect(t).toHaveLength(2);
    expect(t[0].chiuso).toBe(true);
    expect(t[0].punti).toHaveLength(4);
    expect(t[1].punti[0]).toEqual({ x: 20, y: 0 });
  });

  it("un cerchio fatto di due archi misura la circonferenza", () => {
    const t = trattiDaPath("M 50 0 A 50 50 0 1 1 -50 0 A 50 50 0 1 1 50 0 Z");
    const c = componiContorni(t);
    expect(c[0].lunghezza).toBeGreaterThan(2 * Math.PI * 50 * 0.995);
    expect(c[0].lunghezza).toBeLessThanOrEqual(2 * Math.PI * 50 + 1e-6);
  });

  it("non legge quello che sta in defs e segnala i testi", () => {
    const d = leggiSvg('<svg xmlns="http://www.w3.org/2000/svg" width="10mm" viewBox="0 0 10 10"><defs><rect width="5" height="5"/></defs><text>ciao</text><line x1="0" y1="0" x2="10" y2="0"/></svg>');
    expect(d.tratti).toHaveLength(1);
    expect(d.avvisi.join(" ")).toMatch(/testi/);
  });
});

describe("misure e stima", () => {
  const quadrato = (lato: number, dx = 0) => ({ chiuso: true, punti: [{ x: dx, y: 0 }, { x: dx + lato, y: 0 }, { x: dx + lato, y: lato }, { x: dx, y: lato }] });

  it("la scala porta in millimetri", () => {
    expect(misura(componiContorni([quadrato(10)], 10)).lunghezza).toBeCloseTo(400, 6);
  });

  it("gli spostamenti a vuoto vanno al contorno più vicino", () => {
    const m = misura(componiContorni([quadrato(10, 100), quadrato(10)]));
    expect(m.contorni).toBe(2);
    expect(m.vuoto).toBeCloseTo(100, 6);
    expect(m.larghezza).toBeCloseTo(110, 6);
  });

  it("CNC: le passate seguono lo spessore", () => {
    const m = misura(componiContorni([quadrato(1000)]));
    const s6 = stimaTaglio(m, mat("mdf"), 6, 1, PARAMETRI_TAGLIO_DEFAULT).cnc;
    const s18 = stimaTaglio(m, mat("mdf"), 18, 1, PARAMETRI_TAGLIO_DEFAULT).cnc;
    expect(s6.passate).toBe(1);
    expect(s18.passate).toBe(3);
    expect(s18.taglio).toBeCloseTo(s6.taglio * 3, 6);
    // 4000 mm a 3500 mm/min
    expect(s6.taglio).toBeCloseTo((4000 / 3500) * 60, 6);
  });

  it("i pezzi moltiplicano il lavoro, non l'attrezzaggio", () => {
    const m = misura(componiContorni([quadrato(500)]));
    const uno = stimaTaglio(m, mat("mdf"), 6, 1, PARAMETRI_TAGLIO_DEFAULT).cnc;
    const dieci = stimaTaglio(m, mat("mdf"), 6, 10, PARAMETRI_TAGLIO_DEFAULT).cnc;
    expect(dieci.totale - dieci.attrezzaggio).toBeCloseTo((uno.totale - uno.attrezzaggio) * 10, 6);
    expect(dieci.attrezzaggio).toBe(uno.attrezzaggio);
  });

  it("il totale è la somma delle parti", () => {
    const m = misura(componiContorni([quadrato(300), quadrato(50, 400)]));
    const s = stimaTaglio(m, mat("plexiglass"), 5, 3, PARAMETRI_TAGLIO_DEFAULT).laser;
    expect(s.perPezzo).toBeCloseTo(s.taglio + s.ingressi + s.angoli + s.vuoto + s.prudenza, 9);
    expect(s.totale).toBeCloseTo(s.attrezzaggio + s.perPezzo * 3, 9);
    expect(s.velocita).toBe(500);
  });

  it("dice perché una macchina non va bene", () => {
    const m = misura(componiContorni([quadrato(100)]));
    const pvc = stimaTaglio(m, mat("pvc-espanso"), 5, 1, PARAMETRI_TAGLIO_DEFAULT);
    expect(pvc.laser.fattibile).toBe(false);
    expect(pvc.laser.motivo).toMatch(/cloro/);
    expect(pvc.cnc.fattibile).toBe(true);
    const spesso = stimaTaglio(m, mat("plexiglass"), 20, 1, PARAMETRI_TAGLIO_DEFAULT);
    expect(spesso.laser.motivo).toMatch(/15 mm/);
    expect(stimaTaglio(m, mat("cartone"), 2, 1, PARAMETRI_TAGLIO_DEFAULT).cnc.fattibile).toBe(false);
    expect(stimaTaglio(m, mat("mdf"), 60, 1, PARAMETRI_TAGLIO_DEFAULT).cnc.motivo).toMatch(/40 mm/);
  });

  it("senza disegno o spessore non stima", () => {
    const vuoto = misura([]);
    expect(stimaTaglio(vuoto, mat("mdf"), 6, 1, PARAMETRI_TAGLIO_DEFAULT).cnc.fattibile).toBe(false);
    const m = misura(componiContorni([quadrato(100)]));
    expect(stimaTaglio(m, mat("mdf"), 0, 1, PARAMETRI_TAGLIO_DEFAULT).laser.fattibile).toBe(false);
  });
});

describe("velocità del laser", () => {
  const p = [{ spessore: 3, velocita: 1000 }, { spessore: 6, velocita: 250 }];
  it("sui punti della tabella dà il valore scritto", () => {
    expect(velocitaLaser(p, 3)).toBe(1000);
    expect(velocitaLaser(p, 6)).toBeCloseTo(250, 6);
  });
  it("sotto il primo punto tiene il primo, oltre l'ultimo non taglia", () => {
    expect(velocitaLaser(p, 1)).toBe(1000);
    expect(velocitaLaser(p, 7)).toBeNull();
  });
  it("in mezzo sta fra i due e più vicino al più lento", () => {
    const v = velocitaLaser(p, 4.5)!;
    expect(v).toBeGreaterThan(250);
    expect(v).toBeLessThan(625);
  });
});

describe("parametri e servizio", () => {
  it("parametri rovinati tornano a quelli di partenza", () => {
    expect(idrataParametriTaglio(null)).toBe(PARAMETRI_TAGLIO_DEFAULT);
    const p = idrataParametriTaglio({ prudenza: "x", cnc: { rapido: 0 }, materiali: [] });
    expect(p.prudenza).toBe(15);
    expect(p.cnc.rapido).toBe(15000);
    expect(p.materiali.length).toBeGreaterThan(5);
  });

  it("tiene i materiali salvati e scarta i punti laser senza senso", () => {
    const p = idrataParametriTaglio({ materiali: [{ id: "x", nome: "Prova", cnc: null, laser: { punti: [{ spessore: 5, velocita: 100 }, { spessore: 0, velocita: 9 }, { spessore: 2, velocita: 400 }], sfondamento: 1 } }] });
    expect(p.materiali).toHaveLength(1);
    expect(p.materiali[0].laser!.punti.map((x) => x.spessore)).toEqual([2, 5]);
  });

  it("scrive le durate in modo leggibile", () => {
    expect(durata(45)).toBe("45 s");
    expect(durata(510)).toBe("8 min 30 s");
    expect(durata(600)).toBe("10 min");
    expect(durata(4320)).toBe("1 h 12 min");
  });

  it("riconosce il tipo di file", () => {
    expect(tipoFile("pezzo.DXF", "")).toBe("dxf");
    expect(tipoFile("senza-estensione", '<?xml version="1.0"?><svg xmlns="x">')).toBe("svg");
    expect(tipoFile("foto.pdf", "%PDF")).toBeNull();
  });
});

import { assottiglia, binarizza, bordi, eImmagine, lineeDaScheletro, modoProbabile, semplifica, sogliaAutomatica, tracciaImmagine, type Immagine } from "./taglio-sim";

/** Immagine bianca con dentro quello che disegna `nero(x, y)`. */
const immagine = (w: number, h: number, nero: (x: number, y: number) => boolean): Immagine => {
  const dati = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = nero(x, y) ? 0 : 255, i = (y * w + x) * 4;
    dati[i] = dati[i + 1] = dati[i + 2] = v; dati[i + 3] = 255;
  }
  return { w, h, dati };
};
const lung = (t: { punti: { x: number; y: number }[]; chiuso: boolean }[]) => misura(componiContorni(t)).lunghezza;

describe("dall'immagine ai contorni", () => {
  it("un rettangolo pieno dà il suo perimetro, con quattro angoli", () => {
    const im = immagine(200, 120, (x, y) => x >= 20 && x < 180 && y >= 10 && y < 110);
    const d = tracciaImmagine(im, { soglia: 128, modo: "pieno" });
    const c = componiContorni(d.tratti);
    expect(c).toHaveLength(1);
    expect(c[0].lunghezza).toBeCloseTo(2 * (160 + 100), 0);
    expect(c[0].angoli).toBe(4);
    expect(d.larghezzaPunti).toBeCloseTo(160, 0);
  });

  it("un cerchio pieno dà la circonferenza, non la scaletta dei punti", () => {
    const im = immagine(300, 300, (x, y) => Math.hypot(x + 0.5 - 150, y + 0.5 - 150) <= 100);
    const l = lung(tracciaImmagine(im, { soglia: 128, modo: "pieno" }).tratti);
    // la scaletta varrebbe 800; la circonferenza 628
    expect(l).toBeGreaterThan(2 * Math.PI * 100 * 0.96);
    expect(l).toBeLessThan(2 * Math.PI * 100 * 1.04);
  });

  it("un foro dentro la sagoma è un secondo contorno", () => {
    const im = immagine(200, 200, (x, y) => x >= 20 && x < 180 && y >= 20 && y < 180 && !(x >= 80 && x < 120 && y >= 80 && y < 120));
    const c = componiContorni(tracciaImmagine(im, { soglia: 128, modo: "pieno" }).tratti);
    expect(c).toHaveLength(2);
    expect(c.map((x) => Math.round(x.lunghezza)).sort((a, b) => a - b)).toEqual([160, 640]);
  });

  it("a linee: un tratto spesso si taglia una volta sola, lungo la linea", () => {
    // linea orizzontale spessa 7 punti, lunga 200
    const im = immagine(260, 60, (x, y) => x >= 30 && x < 230 && y >= 27 && y < 34);
    const pieno = lung(tracciaImmagine(im, { soglia: 128, modo: "pieno" }).tratti);
    const linee = tracciaImmagine(im, { soglia: 128, modo: "linee" });
    expect(pieno).toBeCloseTo(2 * (200 + 7), 0);
    expect(componiContorni(linee.tratti)).toHaveLength(1);
    expect(lung(linee.tratti)).toBeGreaterThan(185);
    expect(lung(linee.tratti)).toBeLessThan(202);
  });

  it("a linee: il contorno disegnato di un quadrato è un anello solo, non due", () => {
    const dentro = (x: number, y: number, a: number, b: number) => x >= a && x < b && y >= a && y < b;
    const im = immagine(200, 200, (x, y) => dentro(x, y, 40, 160) && !dentro(x, y, 45, 155));
    const c = componiContorni(tracciaImmagine(im, { soglia: 128, modo: "linee" }).tratti, 1, 1.5);
    expect(c).toHaveLength(1);
    expect(c[0].lunghezza).toBeGreaterThan(4 * 115 * 0.95);
    expect(c[0].lunghezza).toBeLessThan(4 * 115 * 1.05);
  });

  it("riconosce da solo sagoma piena e disegno a linee", () => {
    const dentro = (x: number, y: number, a: number, b: number) => x >= a && x < b && y >= a && y < b;
    expect(modoProbabile(immagine(200, 200, (x, y) => dentro(x, y, 40, 160)), 128)).toBe("pieno");
    expect(modoProbabile(immagine(200, 200, (x, y) => dentro(x, y, 40, 160) && !dentro(x, y, 43, 157)), 128)).toBe("linee");
  });

  it("la grana non diventa contorni e un'immagine vuota lo dice", () => {
    const im = immagine(300, 300, (x, y) => (x === 50 && y === 50) || (x >= 100 && x < 200 && y >= 100 && y < 200));
    expect(componiContorni(tracciaImmagine(im, { soglia: 128, modo: "pieno" }).tratti)).toHaveLength(1);
    expect(tracciaImmagine(immagine(50, 50, () => false), { soglia: 128, modo: "pieno" }).avvisi.join(" ")).toMatch(/non ho trovato/);
  });

  it("chiaro su scuro: invertendo si ritrova la sagoma, e senza invertire avvisa", () => {
    const im = immagine(100, 100, (x, y) => !(x >= 30 && x < 70 && y >= 30 && y < 70));
    expect(tracciaImmagine(im, { soglia: 128, modo: "pieno" }).avvisi.join(" ")).toMatch(/invertito/);
    const c = componiContorni(tracciaImmagine(im, { soglia: 128, inverti: true, modo: "pieno" }).tratti);
    expect(c).toHaveLength(1);
    expect(c[0].lunghezza).toBeCloseTo(160, 0);
  });

  it("la soglia automatica sta fra il chiaro e lo scuro; il trasparente vale bianco", () => {
    const dati = new Uint8ClampedArray(4 * 4 * 4);
    for (let p = 0; p < 16; p++) { const v = p < 8 ? 40 : 210; dati[p * 4] = dati[p * 4 + 1] = dati[p * 4 + 2] = v; dati[p * 4 + 3] = 255; }
    const s = sogliaAutomatica({ w: 4, h: 4, dati });
    expect(s).toBeGreaterThanOrEqual(40);
    expect(s).toBeLessThan(210);
    const trasparente = new Uint8ClampedArray(4); // nero ma del tutto trasparente
    expect(binarizza({ w: 1, h: 1, dati: trasparente }, 128)[0]).toBe(0);
  });

  it("i pezzi di base: bordo di un punto, assottigliamento, semplificazione", () => {
    expect(bordi(Uint8Array.from([1]), 1, 1)[0].punti).toHaveLength(4);
    const b = binarizza(immagine(40, 20, (x, y) => x >= 5 && x < 35 && y >= 8 && y < 13), 128);
    const s = assottiglia(b, 40, 20);
    let n = 0; for (const v of s) n += v;
    expect(n).toBeLessThan(35);
    expect(lineeDaScheletro(s, 40, 20)).toHaveLength(1);
    const scaletta = Array.from({ length: 21 }, (_, i) => ({ x: Math.ceil(i / 2), y: Math.floor(i / 2) }));
    expect(semplifica(scaletta, 1.2)).toHaveLength(2);
  });

  it("riconosce le immagini dal nome o dal tipo", () => {
    expect(eImmagine("logo.JPG")).toBe(true);
    expect(eImmagine("x", "image/png")).toBe(true);
    expect(eImmagine("disegno.svg", "image/svg+xml")).toBe(false);
    expect(eImmagine("pezzo.dxf")).toBe(false);
  });
});

import { fileTaglioValidi, lineeLeggere, tracciatoSvg } from "./taglio-sim";
import { schedaDaPezzo } from "./gestionale/scheda-tecnica";
import type { PieceLine } from "@/components/calculator/types";

describe("il file di taglio salvato sul pezzo", () => {
  const rettangolo = componiContorni([{ chiuso: true, punti: [{ x: 10, y: 20 }, { x: 110, y: 20 }, { x: 110, y: 70 }, { x: 10, y: 70 }] }]);

  it("parte dall'angolo, tiene l'ingombro e i punti che servono", () => {
    const l = lineeLeggere(rettangolo, false);
    expect(l.larghezzaMm).toBe(100);
    expect(l.altezzaMm).toBe(50);
    expect(l.linee).toEqual([{ z: 1, p: [0, 0, 100, 0, 100, 50, 0, 50] }]);
    expect(tracciatoSvg(l.linee)).toBe("M0 0L100 0L100 50L0 50Z");
  });

  it("il DXF si capovolge: salvato com'è visto", () => {
    const tri = componiContorni([{ chiuso: true, punti: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }] }]);
    expect(lineeLeggere(tri, true).linee[0].p).toEqual([0, 10, 10, 10, 0, 0]);
  });

  it("un disegno pesante viene alleggerito sotto il tetto di punti", () => {
    const cerchi = Array.from({ length: 60 }, (_, k) => ({
      chiuso: true,
      punti: Array.from({ length: 360 }, (_, i) => ({ x: k * 30 + 10 * Math.cos((i * Math.PI) / 180), y: 10 * Math.sin((i * Math.PI) / 180) })),
    }));
    const l = lineeLeggere(componiContorni(cerchi), false);
    expect(l.linee).toHaveLength(60);
    expect(l.linee.reduce((s, x) => s + x.p.length / 2, 0)).toBeLessThanOrEqual(1200);
  });

  it("scarta i file rovinati e non accetta zero pezzi", () => {
    const buono = { id: "a", nome: "a.dxf", pezzi: 0, linee: [{ p: [0, 0, 1, 1], z: 0 }] };
    expect(fileTaglioValidi([buono, null, { nome: "x", linee: [] }, "boh"])).toHaveLength(1);
    expect(fileTaglioValidi([buono])[0].pezzi).toBe(1);
    expect(fileTaglioValidi(undefined)).toEqual([]);
  });

  it("arriva sulla scheda del preventivo senza tempi, e solo se c'è", () => {
    const base = { id: "p", productName: "Sagoma", width: 100, height: 50, quantity: 1, perimeters: [] } as unknown as PieceLine;
    expect("tagli" in schedaDaPezzo(base, "Stampa")).toBe(false);
    const l = lineeLeggere(rettangolo, false);
    const conFile = { ...base, cutFiles: [{ id: "t", nome: "sagoma.dxf", pezzi: 12, ...l, lunghezzaM: 0.3, materiale: "MDF", spessoreMm: 10, tempoCncSec: 900, tempoLaserSec: null }] } as PieceLine;
    const s = schedaDaPezzo(conFile, "Stampa");
    expect(s.tagli).toHaveLength(1);
    expect(s.tagli![0]).toEqual({ nome: "sagoma.dxf", pezzi: 12, larghezzaMm: 100, altezzaMm: 50, linee: l.linee });
    expect(JSON.stringify(s)).not.toMatch(/tempo/i);
  });
});

import { ingombro, ritaglia } from "./taglio-sim";

describe("ritaglio del disegno", () => {
  const q = (x: number, y: number, lato: number) => ({ chiuso: true, punti: [{ x, y }, { x: x + lato, y }, { x: x + lato, y: y + lato }, { x, y: y + lato }] });

  it("quello tutto dentro resta com'era, quello fuori sparisce", () => {
    const r = ritaglia([q(0, 0, 10), q(100, 0, 10)], { x0: -5, y0: -5, x1: 50, y1: 50 });
    expect(r).toHaveLength(1);
    expect(r[0].chiuso).toBe(true);
    expect(misura(componiContorni(r)).lunghezza).toBeCloseTo(40, 9);
  });

  it("quello a cavallo viene tagliato sul bordo e diventa aperto", () => {
    // quadrato 0–100 tagliato a metà in verticale: resta una C lunga 50 + 100 + 50
    const c = componiContorni(ritaglia([q(0, 0, 100)], { x0: -10, y0: -10, x1: 50, y1: 110 }));
    expect(c).toHaveLength(1);
    expect(c[0].chiuso).toBe(false);
    expect(c[0].lunghezza).toBeCloseTo(200, 9);
  });

  it("un segmento che attraversa il riquadro senza punti dentro si tiene per la parte dentro", () => {
    const r = ritaglia([{ chiuso: false, punti: [{ x: -50, y: 5 }, { x: 150, y: 5 }] }], { x0: 0, y0: 0, x1: 100, y1: 10 });
    expect(misura(componiContorni(r)).lunghezza).toBeCloseTo(100, 9);
  });

  it("il riquadro si può disegnare in qualunque verso; l'ingombro di niente è nullo", () => {
    const r = ritaglia([q(0, 0, 10)], { x0: 50, y0: 50, x1: -5, y1: -5 });
    expect(r).toHaveLength(1);
    expect(ingombro([])).toBeNull();
    expect(ingombro([q(2, 3, 10)])).toEqual({ x0: 2, y0: 3, x1: 12, y1: 13 });
  });
});
