import { describe, expect, it } from "vitest";
import { candidatiCassa, chiudiSaldati, collegaResiduo, origineDi, raggruppaResidui, scartaRiportiNuovi, senzaEtichetta, togliCopie, type ResiduoMovement } from "./residui";

const m = (p: Partial<ResiduoMovement> & { id: string }): ResiduoMovement => ({ date: "2027-01-15", description: "ALOVISI (residuo Dicembre 2026)", type: "uscita", status: "previsto", amount: 100, ...p });

describe("residui riportati", () => {
  it("riconosce la voce d'origine anche quando il suo id contiene trattini", () => {
    expect(origineDi("carry-2027-170-uftb0kz")).toBe("uftb0kz");
    expect(origineDi("carry-2027-3-gest-12ab-34")).toBe("gest-12ab-34");
    expect(origineDi("uftb0kz")).toBeNull();
    expect(senzaEtichetta("2R (residuo Novembre 2026)")).toBe("2R");
  });

  it("unisce le copie e dice se l'origine è stata saldata, pagata in parte, è aperta o non c'è più", () => {
    const correnti = [
      m({ id: "carry-2027-1-a", _u: 1 }), m({ id: "carry-2027-9-a", _u: 5, amount: 80 }),
      m({ id: "carry-2027-2-b" }), m({ id: "carry-2027-3-c" }), m({ id: "carry-2027-4-d" }),
      m({ id: "carry-2027-5-e" }), m({ id: "e", status: "cassa", description: "ALOVISI" }),
      m({ id: "nuova", description: "ALTRO" }),
    ];
    const precedenti = [
      m({ id: "a", status: "cassa", date: "2026-12-10" }),
      m({ id: "b", acconto: 40, date: "2026-12-01" }),
      m({ id: "c", date: "2026-12-01" }),
    ];
    const g = Object.fromEntries(raggruppaResidui(correnti, precedenti).map((x) => [x.origineId, x]));
    expect(Object.keys(g).sort()).toEqual(["a", "b", "c", "d", "e"]);
    expect(g.a).toMatchObject({ stato: "saldato", importo: 80, descrizione: "ALOVISI" });
    expect(g.a.copie).toHaveLength(2);
    expect(g.a.principale.id).toBe("carry-2027-9-a");
    expect(g.b).toMatchObject({ stato: "parziale", restaOrigine: 60 });
    expect(g.c.stato).toBe("aperto");
    expect(g.d.stato).toBe("assente");
    expect(g.e).toMatchObject({ stato: "saldato", origineNellAnnoCorrente: true });
  });

  it("collegando tutto l'importo il residuo esce con le sue copie, senza creare cassa", () => {
    const list = [m({ id: "carry-2027-1-a" }), m({ id: "carry-2027-2-a" }), m({ id: "x", status: "cassa" })];
    const [g] = raggruppaResidui(list, []);
    expect(collegaResiduo(list, g, 100)).toEqual([list[2]]);
  });

  it("collegando una parte resta una sola riga con la differenza", () => {
    const list = [m({ id: "carry-2027-1-a", _u: 2 }), m({ id: "carry-2027-2-a", _u: 1 })];
    const [g] = raggruppaResidui(list, []);
    expect(collegaResiduo(list, g, 30.5)).toEqual([{ ...list[0], amount: 69.5 }]);
    expect(() => collegaResiduo(list, g, 100.01)).toThrow();
    expect(() => collegaResiduo(list, g, 0)).toThrow();
  });

  it("chiude solo i saldati e toglie solo le copie", () => {
    const list = [m({ id: "carry-2027-1-a", _u: 3 }), m({ id: "carry-2027-2-a" }), m({ id: "carry-2027-3-c" }), m({ id: "carry-2027-4-c", _u: 9 })];
    const gruppi = raggruppaResidui(list, [m({ id: "a", status: "cassa" }), m({ id: "c" })]);
    expect(chiudiSaldati(list, gruppi).map((x) => x.id)).toEqual(["carry-2027-3-c", "carry-2027-4-c"]);
    expect(togliCopie(list, gruppi).map((x) => x.id)).toEqual(["carry-2027-1-a", "carry-2027-4-c"]);
  });

  it("propone solo cassa dello stesso verso: prima l'origine, poi il pari importo", () => {
    const cassa = [
      { ...m({ id: "1", status: "cassa", description: "ALOVISI", amount: 50, date: "2027-01-20" }), anno: 2027 },
      { ...m({ id: "2", status: "cassa", description: "ALOVISI", amount: 100, date: "2026-12-20" }), anno: 2026 },
      { ...m({ id: "3", status: "cassa", description: "ALOVISI", type: "entrata" }), anno: 2027 },
      { ...m({ id: "4", status: "previsto", description: "ALOVISI" }), anno: 2027 },
      { ...m({ id: "a", status: "cassa", description: "ALTRO NOME", amount: 7 }), anno: 2026 },
      { ...m({ id: "__sal-cassa-1", status: "cassa", description: "ALOVISI" }), anno: 2026 },
    ];
    expect(candidatiCassa({ tipo: "uscita", importo: 100, origineId: "a" }, cassa, "alov").map((x) => x.id)).toEqual(["a", "2", "1"]);
  });

  it("non aggiunge un riporto rifatto in locale a quello già salvato", () => {
    const locali = [{ id: "carry-2027-7-a" }, { id: "carry-2027-1-a" }, { id: "mia" }];
    expect(scartaRiportiNuovi(locali, [{ id: "carry-2027-1-a" }]).map((x) => x.id)).toEqual(["carry-2027-1-a", "mia"]);
  });
});
