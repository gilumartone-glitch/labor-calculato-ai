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
