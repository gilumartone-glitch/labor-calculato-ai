import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { assolutiMancanti, compagneAssolute, daAggiungereCon, quantitaAllineate, righeDaTogliereCon, type Collegamento } from "./collegamenti";

// Wood 540 SB: base A+B, finitura A+B; la base porta la finitura.
const C: Collegamento[] = [
  { id: "1", variante_id: "baseA", collegata_id: "baseB", tipo: "assoluto", quantita: 1 },
  { id: "2", variante_id: "finA", collegata_id: "finB", tipo: "assoluto", quantita: 1 },
  { id: "3", variante_id: "baseA", collegata_id: "finA", tipo: "relativo", quantita: 1 },
  { id: "4", variante_id: "kitA", collegata_id: "kitB", tipo: "assoluto", quantita: 2 },
];
const riga = (variante_id: string | null, quantita = 1) => ({ variante_id, quantita });

describe("prodotti collegati", () => {
  it("l'assoluto vale nei due versi, con la proporzione", () => {
    expect([...compagneAssolute("baseB", C)]).toEqual([["baseA", 1]]);
    expect([...compagneAssolute("kitA", C)]).toEqual([["kitB", 2]]);
    expect([...compagneAssolute("kitB", C)]).toEqual([["kitA", 0.5]]);
  });
  it("la base comp. A porta il comp. B, la finitura A e il suo comp. B", () => {
    expect(daAggiungereCon("baseA", 3, C)).toEqual([
      { variante_id: "baseB", quantita: 3, tipo: "assoluto", origine: "baseA" },
      { variante_id: "finA", quantita: 3, tipo: "relativo", origine: "baseA" },
      { variante_id: "finB", quantita: 3, tipo: "assoluto", origine: "finA" },
    ]);
  });
  it("anche partendo dal comp. B della base entra tutto il ciclo", () => {
    expect(daAggiungereCon("baseB", 1, C).map((r) => r.variante_id)).toEqual(["baseA", "finA", "finB"]);
  });
  it("la finitura da sola non porta la base, e ciò che c'è già non si ripete", () => {
    expect(daAggiungereCon("finA", 1, C).map((r) => r.variante_id)).toEqual(["finB"]);
    expect(daAggiungereCon("baseA", 1, C, ["finA", "finB"]).map((r) => r.variante_id)).toEqual(["baseB"]);
  });
  it("togliendo un componente se ne va anche l'altro, ma non la base quando tolgo la finitura", () => {
    const righe = [riga("baseA"), riga("baseB"), riga("finA"), riga("finB"), riga(null)];
    expect(righeDaTogliereCon(righe, 2, C)).toEqual([2, 3]);
    expect(righeDaTogliereCon(righe, 1, C)).toEqual([0, 1]);
    expect(righeDaTogliereCon(righe, 4, C)).toEqual([4]);
  });
  it("due cicli uguali nello stesso documento restano distinti", () => {
    const righe = [riga("baseA"), riga("baseB"), riga("baseA"), riga("baseB")];
    expect(righeDaTogliereCon(righe, 2, C)).toEqual([2, 3]);
  });
  it("la quantità del compagno segue quella cambiata", () => {
    const righe = [riga("kitA", 1), riga("kitB", 2)];
    expect([...quantitaAllineate(righe, 0, 4, C)]).toEqual([[1, 8]]);
    expect([...quantitaAllineate(righe, 1, 6, C)]).toEqual([[0, 3]]);
  });
  it("segnala il bicomponente rimasto con un componente solo", () => {
    expect(assolutiMancanti([riga("baseA"), riga("finA"), riga("finB")], C)).toEqual([{ riga: 0, variante_id: "baseA", manca: "baseB" }]);
    expect(assolutiMancanti([riga("baseA"), riga("baseB")], C)).toEqual([]);
  });
});
