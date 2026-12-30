import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { anagraficaDellaVoce, componiRiferimenti, indirizziScheda, nomeNudo, oggettoRisposta } from "./scheda-anagrafica";

describe("scheda di una voce della Contabilità", () => {
  const rif = componiRiferimenti(
    [{ contabilita_movimento_id: "m1", anagrafica_id: "a1" }, { contabilita_movimento_id: "m9", anagrafica_id: null }],
    [{ id: "a1", ragione_sociale: "Associazione Alovisi Attrezzeria" }, { id: "a2", ragione_sociale: "2R DESIGN&PROGETTAZIONE SRLS" }, { id: "a3", ragione_sociale: "Rossi Mario" }, { id: "a4", ragione_sociale: "ROSSI MARIO" }],
  );
  it("vale prima il collegamento con lo scadenzario, anche se il nome è un altro", () => {
    expect(anagraficaDellaVoce(rif, { id: "m1", description: "ALOVISI" })).toBe("a1");
  });
  it("senza collegamento vale il nome identico, a parte maiuscole e punteggiatura", () => {
    expect(anagraficaDellaVoce(rif, { id: "x", description: "2r design & progettazione s.r.l.s." })).toBe(null);
    expect(anagraficaDellaVoce(rif, { id: "x", description: "2R Design e Progettazione SRLS" })).toBe("a2");
  });
  it("un nome che indica due schede diverse non ne apre nessuna", () => {
    expect(anagraficaDellaVoce(rif, { id: "x", description: "Rossi Mario" })).toBe(null);
  });
  it("una causale qualunque resta libera", () => {
    expect(anagraficaDellaVoce(rif, { id: "x", description: "AFFITTO CAPANNONE" })).toBe(null);
    expect(nomeNudo("  Caffè & Co.  ")).toBe("caffe e co");
  });
});

describe("posta della scheda", () => {
  it("raccoglie gli indirizzi di email e PEC senza doppioni", () => {
    expect(indirizziScheda({ email: "Info@Cliente.it; amministrazione@cliente.it", pec: "cliente@pec.it, info@cliente.it" })).toEqual(["info@cliente.it", "amministrazione@cliente.it", "cliente@pec.it"]);
    expect(indirizziScheda({ email: null, pec: "" })).toEqual([]);
  });
  it("la risposta ha un solo Re:", () => {
    expect(oggettoRisposta("RE: Re: R: Preventivo 12")).toBe("Re: Preventivo 12");
    expect(oggettoRisposta("Preventivo 12")).toBe("Re: Preventivo 12");
  });
});
