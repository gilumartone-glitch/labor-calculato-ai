import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { candidati, cercaVoci, paroleUtili, type ScadenzaDaAssociare, type VoceCompetenza } from "./associa-competenze";

const voce = (id: string, description: string, amount: number, altro: Partial<VoceCompetenza> = {}): VoceCompetenza => ({
  id, chiave: "main", anno: 2026, date: "2026-12-10", description, category: "FATTURE", type: "entrata", amount, acconto: 0, invoiceNumber: null, ...altro,
});
const s: ScadenzaDaAssociare = { id: "s1", verso: "incasso", ragione_sociale: "FRATELLI GIUSTINIANI S.R.L. UNIPERSONALE", data_scadenza: "2026-12-23", importo: 1915.4, residuo: 1915.4, numero: "1/853" };

describe("associare le scadenze alle voci in competenza", () => {
  it("del nome contano le parole vere, non la forma societaria", () => {
    expect(paroleUtili("Fratelli Giustiniani S.r.l. Unipersonale")).toEqual(["FRATELLI", "GIUSTINIANI", "UNIPERSONALE"]);
    expect(paroleUtili("Società Coop. Teatro È")).toEqual(["TEATRO"]);
  });
  it("in testa la voce con stesso importo, stesso numero e stesso nome; fuori quelle dell'altro verso e quelle già collegate", () => {
    const voci = [
      voce("a", "GIUSTINIANI FT 853", 1915.4),
      voce("b", "GIUSTINIANI FT 852", 1315.16),
      voce("c", "ALTRO CLIENTE", 1915.4),
      voce("d", "GIUSTINIANI FT 853", 1915.4, { type: "uscita" }),
      voce("e", "FRATELLI GIUSTINIANI 853", 1915.4),
      voce("f", "PINCO", 10),
    ];
    const r = candidati(s, voci, new Set(["e"]));
    expect(r.map((x) => x.voce.id)).toEqual(["a", "c", "b"]);
    expect(r[0].motivi).toEqual(expect.arrayContaining(["stesso importo", "numero 853"]));
    expect(r[0].punti).toBeGreaterThan(r[1].punti);
  });
  it("con un acconto già incassato vale il residuo della voce", () => {
    const r = candidati({ ...s, importo: 1000, residuo: 600 }, [voce("a", "GIUSTINIANI", 1000, { acconto: 400 })], new Set());
    expect(r[0]).toMatchObject({ residuoVoce: 600 });
    expect(r[0].motivi).toContain("stesso importo");
  });
  it("la serie del numero («1/») non conta come numero della fattura", () => {
    const r = candidati(s, [voce("a", "CLIENTE QUALSIASI 1", 50)], new Set());
    expect(r).toEqual([]);
  });
  it("la ricerca a mano trova per nome, numero o importo, solo nel verso giusto", () => {
    const voci = [voce("a", "ROSSI FT 12", 122), voce("b", "ROSSI FT 13", 300, { type: "uscita" }), voce("c", "BIANCHI", 122)];
    expect(cercaVoci("rossi", "incasso", voci, new Set()).map((v) => v.id)).toEqual(["a"]);
    expect(cercaVoci("122,00", "incasso", voci, new Set()).map((v) => v.id)).toEqual(["a", "c"]);
    expect(cercaVoci("", "incasso", voci, new Set())).toEqual([]);
  });
});
