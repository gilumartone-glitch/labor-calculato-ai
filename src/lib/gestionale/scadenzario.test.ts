import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { anteprimaScadenze, giorniDaRate, rateDaGiorni, rateDaImportare, rateNonPiuInMexal, riepilogoScadenze, type Scadenza } from "./scadenzario";
import type { ScadenzarioMexal } from "./mexal-export";

describe("scadenzario del Gestionale", () => {
  it("trasforma «30/60/90» in rate che sommano 100", () => {
    expect(rateDaGiorni("30/60/90")).toEqual([
      { giorni: 30, percentuale: 33.33 }, { giorni: 60, percentuale: 33.33 }, { giorni: 90, percentuale: 33.34 },
    ]);
    expect(rateDaGiorni("0")).toEqual([{ giorni: 0, percentuale: 100 }]);
    expect(rateDaGiorni("30, 60")).toEqual([{ giorni: 30, percentuale: 50 }, { giorni: 60, percentuale: 50 }]);
    for (const t of ["30/60/90", "30/60/90/120/150/180/210", "10 20 30"]) {
      const somma = rateDaGiorni(t)!.reduce((s, r) => s + r.percentuale, 0);
      expect(Math.round(somma * 100)).toBe(10000);
    }
    expect(giorniDaRate(rateDaGiorni("30/60")!)).toBe("30/60");
  });

  it("rifiuta giorni non validi", () => {
    expect(rateDaGiorni("")).toBeNull();
    expect(rateDaGiorni("trenta")).toBeNull();
    expect(rateDaGiorni("-30")).toBeNull();
    expect(rateDaGiorni("30.5")).toBeNull();
  });

  // Stessi numeri verificati sul database: 1.000,01 € a 30/60/90 fine mese dal 15/01/2026.
  it("calcola le scadenze come il database", () => {
    const rate = rateDaGiorni("30/60/90")!;
    expect(anteprimaScadenze(1000.01, "2026-01-15", { rate, fine_mese: true })).toEqual([
      { data: "2026-02-28", importo: 333.3 }, { data: "2026-03-31", importo: 333.3 }, { data: "2026-04-30", importo: 333.41 },
    ]);
    expect(anteprimaScadenze(244, "2026-03-10", { rate: rateDaGiorni("30")!, fine_mese: false })).toEqual([{ data: "2026-04-09", importo: 244 }]);
    expect(anteprimaScadenze(122, "2026-11-19", null)).toEqual([{ data: "2026-11-19", importo: 122 }]);
  });

  it("gestisce fine mese a cavallo d'anno e febbraio bisestile", () => {
    expect(anteprimaScadenze(100, "2026-12-05", { rate: rateDaGiorni("30")!, fine_mese: true })[0].data).toBe("2027-01-31");
    expect(anteprimaScadenze(100, "2028-01-31", { rate: rateDaGiorni("30")!, fine_mese: true })[0].data).toBe("2028-03-31");
    expect(anteprimaScadenze(100, "2028-01-20", { rate: rateDaGiorni("30")!, fine_mese: true })[0].data).toBe("2028-02-29");
  });

  it("riepiloga residui e scaduti per verso, ignorando le saldate", () => {
    const s = (p: Partial<Scadenza>) => ({ verso: "incasso", stato: "aperta", residuo: 0, ...p }) as Scadenza;
    expect(riepilogoScadenze([
      s({ residuo: 100.1 }), s({ residuo: 50.2, stato: "scaduta" }), s({ residuo: 0, stato: "saldata" }),
      s({ verso: "pagamento", residuo: 300, stato: "parziale" }), s({ verso: "pagamento", residuo: 20, stato: "scaduta" }),
      s({ residuo: -30, stato: "aperta" }),
    ])).toEqual({ daIncassare: 120.3, incassiScaduti: 50.2, daPagare: 320, pagamentiScaduti: 20 });
  });
});

describe("rate non più aperte in Mexal", () => {
  const rata = (numero: string, scadenza: string, importo: number) => ({ scadenza, pagamento: "BONIFICO", tipo_documento: "FE", serie: "1", numero, data_documento: "2026-10-01", protocollo: null, conto: "501.00001", nome: "CLIENTE", importo });
  const stampa = (rate: ReturnType<typeof rata>[]): ScadenzarioMexal => ({ verso: "incasso", data_stampa: "2026-12-29", rate, totale_stampa: 0, totale: 0, quadra: true });
  const prima = stampa([rata("10", "2026-10-31", 100), rata("11", "2026-11-30", 200), rata("12", "2026-12-15", 300)]);
  const nelGestionale = rateDaImportare(prima).map((r, i) => ({ id: `s${i}`, chiave_esterna: r.chiave, intestatario: r.nome, riferimento: r.riferimento, data_scadenza: r.scadenza, importo: r.importo }));

  it("trova quelle sparite dalla stampa nuova e lascia stare le altre", () => {
    const dopo = stampa([rata("11", "2026-11-30", 200), rata("13", "2026-12-20", 50)]);
    expect(rateNonPiuInMexal(dopo, nelGestionale).map((r) => r.id)).toEqual(["s0", "s2"]);
  });
  it("una rata spostata di data in Mexal risulta chiusa: quella nuova entra con l'importazione", () => {
    const dopo = stampa([rata("10", "2026-12-31", 100), rata("11", "2026-11-30", 200), rata("12", "2026-12-15", 300)]);
    expect(rateNonPiuInMexal(dopo, nelGestionale).map((r) => r.id)).toEqual(["s0"]);
  });
  it("non tocca le rate dell'altro verso né quelle senza chiave", () => {
    const fornitori: ScadenzarioMexal = { ...stampa([]), verso: "pagamento" };
    expect(rateNonPiuInMexal(fornitori, [...nelGestionale, { ...nelGestionale[0], id: "x", chiave_esterna: null }])).toEqual([]);
  });
});
