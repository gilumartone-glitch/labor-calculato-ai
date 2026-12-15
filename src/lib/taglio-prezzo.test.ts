import { describe, expect, it } from "vitest";
import type { Catalog, PieceLine } from "@/components/calculator/types";
import { piecePerimetersTotal } from "./piece";
import { dalSimulatore, lavorazioneTaglio, minutiFile, minutiMacchina, sincronizzaTaglio } from "./taglio-prezzo";
import type { FileTaglio } from "./taglio-sim";

const listino = { perimeterOps: [
  { id: "orlo", name: "Orlo", pricePerMeter: 2, category: "perimetrale" },
  { id: "cnc", name: "Taglio CNC", pricePerMeter: 0, priceUnit: "m", category: "taglio", subcategory: "cnc" },
  { id: "laser", name: "Taglio Laser", pricePerMeter: 0, priceUnit: "m", category: "taglio", subcategory: "laser" },
  { id: "vecchia", name: "Taglio senza scheda", pricePerMeter: 0, category: "taglio", machine: "cnc" },
] } as unknown as Catalog;
const pezzo = (extra: Partial<PieceLine> = {}) => ({ id: "p", width: 100, height: 50, quantity: 1, perimeters: [], ...extra }) as unknown as PieceLine;
const file = (id: string, macchina: "cnc" | "laser" | null, pezzi: number, secPerPezzo = 120, secAttrezzaggio = 600): FileTaglio => ({
  id, nome: `${id}.dxf`, pezzi, larghezzaMm: 100, altezzaMm: 50, lunghezzaM: 0.3, materiale: "MDF", spessoreMm: 10,
  tempoCncSec: null, tempoLaserSec: null, linee: [{ p: [0, 0, 1, 1], z: 0 }], macchina, secPerPezzo, secAttrezzaggio, tariffaOra: 80,
});
let n = 0;
const opz = (crea: boolean) => ({ crea, nuovoId: () => `nuovo-${++n}` });

describe("dal simulatore al prezzo del pezzo", () => {
  it("i minuti: attrezzaggio una volta, più ogni pezzo", () => {
    expect(minutiFile(file("a", "cnc", 5))).toBeCloseTo(10 + 2 * 5, 9);
    expect(minutiFile(file("a", null, 5))).toBe(0);
    expect(minutiMacchina([file("a", "cnc", 5), file("b", "cnc", 1), file("c", "laser", 3)], "cnc")).toBe(32);
  });

  it("trova la lavorazione di taglio dalla sottocategoria, quella che la scheda Taglio fa vedere", () => {
    expect(lavorazioneTaglio({ perimeterOps: listino.perimeterOps.filter((o) => o.id === "vecchia") }, "cnc")).toBeNull();
    expect(lavorazioneTaglio(listino, "cnc")).toBe("cnc");
    expect(lavorazioneTaglio(listino, "laser")).toBe("laser");
    expect(lavorazioneTaglio({ perimeterOps: [] }, "cnc")).toBeNull();
  });

  it("aggiungere un file crea la lavorazione a tempo, e il costo è minuti × tariffa", () => {
    const p = sincronizzaTaglio(pezzo(), [file("a", "cnc", 5)], listino, opz(true));
    expect(p.cutFiles).toHaveLength(1);
    expect(p.perimeters).toHaveLength(1);
    expect(p.perimeters[0]).toMatchObject({ opId: "cnc", timeMode: true, timeScope: "total", timeMinutes: 20, timeRate: 80, simMacchina: "cnc" });
    expect(piecePerimetersTotal(p, listino)).toBeCloseTo((20 / 60) * 80, 6);
  });

  it("con più copie del pezzo il costo totale non cambia: i minuti sono per tutto il lavoro", () => {
    const p = sincronizzaTaglio(pezzo({ quantity: 4 }), [file("a", "cnc", 5)], listino, opz(true));
    expect(piecePerimetersTotal(p, listino) * 4).toBeCloseTo((20 / 60) * 80, 6);
  });

  it("cambiare i pezzi aggiorna i minuti; un secondo file sulla stessa macchina si somma", () => {
    let p = sincronizzaTaglio(pezzo(), [file("a", "cnc", 5)], listino, opz(true));
    p = sincronizzaTaglio(p, [file("a", "cnc", 10)], listino, opz(false));
    expect(p.perimeters[0].timeMinutes).toBe(30);
    p = sincronizzaTaglio(p, [file("a", "cnc", 10), file("b", "cnc", 1)], listino, opz(true));
    expect(p.perimeters).toHaveLength(1);
    expect(p.perimeters[0].timeMinutes).toBe(42);
  });

  it("due macchine, due lavorazioni", () => {
    const p = sincronizzaTaglio(pezzo(), [file("a", "cnc", 1), file("b", "laser", 1)], listino, opz(true));
    expect(p.perimeters.map((x) => x.opId).sort()).toEqual(["cnc", "laser"]);
  });

  it("se scrivo i minuti a mano la lavorazione è mia: i file non la toccano più", () => {
    let p = sincronizzaTaglio(pezzo(), [file("a", "cnc", 5)], listino, opz(true));
    p = { ...p, perimeters: p.perimeters.map((x) => ({ ...x, timeMinutes: 45 })) };
    expect(dalSimulatore(p.perimeters[0])).toBe(false);
    p = sincronizzaTaglio(p, [file("a", "cnc", 50)], listino, opz(false));
    expect(p.perimeters[0].timeMinutes).toBe(45);
    p = sincronizzaTaglio(p, [], listino, opz(false));
    expect(p.perimeters).toHaveLength(1); // togliere il file non cancella una lavorazione scritta a mano
  });

  it("se tolgo la lavorazione il taglio non è nel prezzo, e cambiare i pezzi non la fa tornare", () => {
    let p = sincronizzaTaglio(pezzo(), [file("a", "cnc", 5)], listino, opz(true));
    p = { ...p, perimeters: [] };
    p = sincronizzaTaglio(p, [file("a", "cnc", 9)], listino, opz(false));
    expect(p.perimeters).toHaveLength(0);
    expect(p.cutFiles).toHaveLength(1); // il disegno resta nel preventivo
  });

  it("togliere l'ultimo file toglie anche il suo costo, e lascia stare le altre lavorazioni", () => {
    const orlo = { id: "o", opId: "orlo", sides: ["top"] } as PieceLine["perimeters"][number];
    let p = sincronizzaTaglio(pezzo({ perimeters: [orlo] }), [file("a", "cnc", 5)], listino, opz(true));
    expect(p.perimeters).toHaveLength(2);
    p = sincronizzaTaglio(p, [], listino, opz(false));
    expect(p.perimeters).toEqual([orlo]);
  });

  it("solo il disegno, o listino senza la lavorazione: il file si aggiunge, il costo no", () => {
    expect(sincronizzaTaglio(pezzo(), [file("a", null, 5)], listino, opz(true)).perimeters).toHaveLength(0);
    const p = sincronizzaTaglio(pezzo(), [file("a", "cnc", 5)], { perimeterOps: [] }, opz(true));
    expect(p.perimeters).toHaveLength(0);
    expect(p.cutFiles).toHaveLength(1);
  });
});
