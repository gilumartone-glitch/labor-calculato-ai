import { describe, expect, it } from "vitest";
import { daCreare, leggiArticoliMexal, proponiArticoli } from "./import-articoli-mexal";

const c = (v: string, i?: number) => `<Cell${i ? ` ss:Index="${i}"` : ""}><Data>${v}</Data></Cell>`;
const riga = (...x: string[]) => `<Row>${x.join("")}</Row>`;
const art = (cod: string, descr: string, um: string, costo?: string) => riga(c("A"), c(cod, 3), c(descr), c(um, 6), c("22", 9), ...(costo ? [c(costo, 13)] : []));
const xml = `<Workbook><Worksheet><Table>${[
  riga(c("Anagrafica Articoli", 4)),
  riga(c("T"), c("St"), c("Codice"), c("Descrizione"), c("Cod. Alternativo"), c("Um1"), c("Um2"), c("Koefficente"), c("A.Iva"), c("Val."), c("Cst.Standard"), c("Val."), c("Cst.Ultimo")),
  riga(c("T"), c("(LXH)", 3), c("(Lxh)")),
  art("0251", "ELEA POLYANE-251_TEATRO", "MQ", "1.85"), art("0258", "ELEA POLYANE-258_ABISSO", "mq", "1.80"),
  art("VEN0819_270", "VENUS-270_NERO", "MQ"),
  art("00025", "VELLUTO  COL.TURCHESE NO FIRE 9176", "MT", "11.63"),
  art("FOR010", "FOREX 10 mm", "NR"), art("CT50", "MagTape Ultra", "RT", "4.5"),
  riga(c("L"), c("LAV1", 3), c("LAVORAZIONE"), c("NR", 6)),
].join("")}</Table></Worksheet></Workbook>`;

describe("articoli di Mexal", () => {
  it("legge solo gli articoli veri, con unità e costo", () => {
    const a = leggiArticoliMexal(xml);
    expect(a.map((x) => x.codice)).toEqual(["0251", "0258", "VEN0819_270", "00025", "FOR010", "CT50"]);
    expect(a[1]).toEqual({ codice: "0258", descrizione: "ELEA POLYANE-258_ABISSO", um: "MQ", costo: 1.8, iva: "22" });
    expect(a[3].descrizione).toBe("VELLUTO COL.TURCHESE NO FIRE 9176");
    expect(() => leggiArticoliMexal("<Workbook><Row><Cell><Data>x</Data></Cell></Row></Workbook>")).toThrow(/Anagrafica/);
  });
  it("raggruppa i colori dello stesso materiale e lascia il resto com'è", () => {
    const p = proponiArticoli(leggiArticoliMexal(xml));
    const elea = p.find((x) => x.nome === "ELEA POLYANE")!;
    expect(elea).toMatchObject({ codice: "ELEA-POLYANE", um: "m2", categoria: "altro" });
    expect(elea.varianti.map((v) => [v.codice, v.colore, v.costo_um])).toEqual([["0251", "TEATRO (251)", 1.85], ["0258", "ABISSO (258)", 1.8]]);
    // un solo colore: resta un articolo normale con il codice di Mexal
    expect(p.find((x) => x.nome === "VENUS")).toMatchObject({ codice: "VEN0819_270", note: null });
    expect(p.find((x) => x.codice === "00025")).toMatchObject({ categoria: "tessuto", um: "m" });
    expect(p.find((x) => x.codice === "FOR010")).toMatchObject({ categoria: "pannello", um: "pz" });
    expect(p.find((x) => x.codice === "CT50")!.varianti[0].note).toContain("unità in Mexal: RT");
    expect(proponiArticoli(leggiArticoliMexal(xml), new Set(["FOR010"])).map((x) => x.codice)).toEqual(["FOR010"]);
  });
  it("salta quello che c'è già", () => {
    const p = proponiArticoli(leggiArticoliMexal(xml));
    const d = daCreare(p, ["elea-polyane"], ["0251", "for010"]);
    expect(d.articoli.find((a) => a.codice === "ELEA-POLYANE")).toMatchObject({ esiste: true });
    expect(d.articoli.find((a) => a.codice === "ELEA-POLYANE")!.varianti.map((v) => v.codice)).toEqual(["0258"]);
    expect(d.articoli.some((a) => a.codice === "FOR010")).toBe(false);
    expect([d.nuoviArticoli, d.nuoveVarianti]).toEqual([3, 4]);
  });
});
