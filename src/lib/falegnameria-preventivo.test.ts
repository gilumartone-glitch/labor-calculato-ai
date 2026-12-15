import { describe, expect, it } from "vitest";
import { dettaglioFalegnameria } from "./falegnameria-preventivo";
import { preventivoDaProgettazione } from "./gestionale/da-progettazione";

const base = {
  righe: [
    { settore: "legno" as const, nome: "MDF 19 mm", unita: "pz", quantita: 2, prezzo: 50 },
    { settore: "plastica" as const, nome: "Plexiglass", unita: "m²", quantita: 1, prezzo: 40 },
    { settore: "accessori" as const, nome: "Cerniere", unita: "pz", quantita: 4, prezzo: 5 },
    { settore: "libera" as const, nome: "Vernice", unita: "pz", quantita: 2, prezzo: 15 },
  ],
  manodopera: 200, ore: 8, montaggio: 60,
  trasporti: [{ descrizione: "Consegna", quantita: 1, prezzo: 100 }],
  marginePct: 30,
};

describe("Falegnameria nel riepilogo e nel preventivo", () => {
  it("divide i materiali per settore con i subtotali", () => {
    const d = dettaglioFalegnameria(base);
    expect(d.settori.map((s) => [s.key, s.subtotale])).toEqual([["legno", 100], ["plastica", 40], ["accessori", 20], ["libera", 30]]);
    expect(d.materiali).toBe(190);
  });

  it("il costo costruzione è il totale di tutte le voci con il margine di Falegnameria; il trasporto è a parte e a costo", () => {
    const d = dettaglioFalegnameria(base);
    expect(d.costoCostruzione).toBe(450);
    expect(d.prezzoCostruzione).toBeCloseTo(585, 6);
    expect(d.voci.map((v) => v.descrizione)).toEqual(["Costo costruzione", "Trasporto — Consegna"]);
    expect(d.voci[0].prezzo).toBeCloseTo(585, 6);
    expect(d.voci[1].prezzo).toBe(100);
    expect(d.totale).toBeCloseTo(585 + 100, 6);
  });

  it("in dettaglio elenca le voci una per una e il totale non cambia", () => {
    const insieme = dettaglioFalegnameria(base);
    const d = dettaglioFalegnameria({ ...base, modo: "dettaglio" });
    expect(d.voci.map((v) => v.descrizione)).toEqual(["MDF 19 mm", "Plexiglass", "Cerniere", "Vernice", "Manodopera", "Montaggio in cantiere", "Trasporto — Consegna"]);
    expect(d.voci[0].prezzo).toBeCloseTo(130, 6);
    expect(d.voci.reduce((s, v) => s + v.prezzo, 0)).toBeCloseTo(insieme.totale, 6);
  });

  it("una voce tolta dal preventivo non si legge ma resta nel totale", () => {
    const righe = base.righe.map((r, i) => ({ ...r, id: `r${i}` }));
    const tutto = dettaglioFalegnameria({ ...base, righe, modo: "dettaglio" });
    const d = dettaglioFalegnameria({ ...base, righe, modo: "dettaglio", nascoste: ["r2", "manodopera"] });
    expect(d.voci.map((v) => v.descrizione)).toEqual(["Costo costruzione", "MDF 19 mm", "Plexiglass", "Vernice", "Montaggio in cantiere", "Trasporto — Consegna"]);
    expect(d.voci[0].prezzo).toBeCloseTo((20 + 200) * 1.3, 6);
    expect(d.totale).toBeCloseTo(tutto.totale, 6);
    expect(d.voci.reduce((s, v) => s + v.prezzo, 0)).toBeCloseTo(tutto.totale, 6);
  });

  it("nel preventivo del Gestionale arrivano costo costruzione e trasporto, senza altro margine", () => {
    const d = dettaglioFalegnameria(base);
    const p = preventivoDaProgettazione({
      jobName: "Prova", quantity: 1, margin: 0, vat: 22, applyVat: true,
      departments: [{ key: "falegnameria", label: "Falegnameria", totals: { materials: 0, operations: 0, perimeters: 0, pieces: 0, transports: 0, total: d.totale } as never, voci: d.voci }],
    }, [{ id: "iva22", percentuale: 22, natura: null } as never]);
    const righe = p.righe.filter((r) => r.tipo_riga !== "nota");
    expect(righe.map((r) => [r.descrizione, r.quantita, r.prezzo_unitario])).toEqual([["Costo costruzione", 1, 585], ["Trasporto — Consegna", 1, 100]]);
    expect(p.netto).toBe(685);
  });
});
