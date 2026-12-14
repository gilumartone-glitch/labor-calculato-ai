import { describe, expect, it } from "vitest";
import { confronta, eRotto, quantiRotti, riassuntoCorrezioni, somigliano, ROTTO } from "./correggi-accenti";

const rotto = (t: string) => t.replace(/#/g, ROTTO);

describe("eRotto e quantiRotti", () => {
  it("riconosce il carattere di sostituzione", () => {
    expect(eRotto(rotto("perch# c"))).toBe(true);
    expect(eRotto("perché c")).toBe(false);
    expect(eRotto(null)).toBe(false);
    expect(quantiRotti(rotto("societ# e perch#"))).toBe(2);
  });
});

describe("somigliano", () => {
  it("riconosce lo stesso testo con gli accenti al posto giusto", () => {
    expect(somigliano(rotto("perch# c"), "perché c")).toBe(true);
    expect(somigliano(rotto("Societ# Nuova"), "Società Nuova")).toBe(true);
    expect(somigliano(rotto("pi# cos#"), "più così")).toBe(true);
  });

  it("non accetta un testo diverso", () => {
    expect(somigliano(rotto("perch# c"), "tutt'altra cosa")).toBe(false);
    expect(somigliano(rotto("Velluto# rosso"), "Velluto blu")).toBe(false);
  });

  it("non accetta un testo molto più lungo, anche se contiene i pezzi", () => {
    expect(somigliano(rotto("Vellut#"), "Velluto rosso ignifugo classe 1")).toBe(false);
  });
});

describe("confronta", () => {
  const righe = [
    { id: "1", codice: "A1", campi: { nome: rotto("Societ# Nuova"), note: null } },
    { id: "2", codice: "A2", campi: { nome: "Tutto a posto" } },
    { id: "3", codice: "A3", campi: { nome: rotto("Perch# no") } },
    { id: "4", codice: " a4 ", campi: { nome: rotto("Pi# forte") } },
  ];

  it("corregge solo quello che è rotto, prendendo il testo dal file", () => {
    const file = new Map([["A1", { nome: "Società Nuova" }], ["A2", { nome: "Nome cambiato a mano" }]]);
    const e = confronta(righe, file);
    expect(e.correzioni).toEqual([{ id: "1", codice: "A1", campo: "nome", da: rotto("Societ# Nuova"), a: "Società Nuova" }]);
    // A2 è sano: non si tocca, anche se nel file c'è scritto altro
    expect(e.correzioni.some((c) => c.codice === "A2")).toBe(false);
  });

  it("confronta i codici senza badare a maiuscole e spazi", () => {
    const e = confronta(righe, new Map([["A4", { nome: "Più forte" }]]));
    expect(e.correzioni.map((c) => c.id)).toEqual(["4"]);
  });

  it("mette da parte quello che nel file non c'è", () => {
    const e = confronta(righe, new Map());
    expect(e.correzioni).toHaveLength(0);
    expect(e.senzaRiscontro.map((x) => x.id).sort()).toEqual(["1", "3", "4"]);
  });

  it("non sovrascrive con un testo che non somiglia: meglio lasciarlo rotto", () => {
    const e = confronta(righe, new Map([["A1", { nome: "Ferramenta Rossi" }]]));
    expect(e.correzioni).toHaveLength(0);
    expect(e.senzaRiscontro.map((x) => x.id)).toEqual(["1", "3", "4"]);
  });

  it("segnala quando anche il file è rotto", () => {
    const e = confronta(righe, new Map([["A1", { nome: rotto("Societ# Nuova") }]]));
    expect(e.correzioni).toHaveLength(0);
    expect(e.rottiAnchePrima.map((x) => x.id)).toEqual(["1"]);
  });

  it("un campo vuoto nel file non cancella quello che c'è", () => {
    const e = confronta(righe, new Map([["A1", { nome: "  " }]]));
    expect(e.correzioni).toHaveLength(0);
    expect(e.senzaRiscontro.map((x) => x.id)).toContain("1");
  });

  it("guarda tutti i campi della riga", () => {
    const multi = [{ id: "9", codice: "X", campi: { nome: rotto("Citt# A"), note: rotto("perch# s") } }];
    const e = confronta(multi, new Map([["X", { nome: "Città A", note: "perché s" }]]));
    expect(e.correzioni.map((c) => c.campo).sort()).toEqual(["nome", "note"]);
  });

  it("rileggerlo non cambia niente, e dopo la correzione non trova più nulla", () => {
    const file = new Map([["A1", { nome: "Società Nuova" }]]);
    expect(confronta(righe, file)).toEqual(confronta(righe, file));
    const sistemate = [{ id: "1", codice: "A1", campi: { nome: "Società Nuova" } }];
    expect(confronta(sistemate, file).correzioni).toHaveLength(0);
  });
});

describe("riassuntoCorrezioni", () => {
  it("dice in una riga che cosa succede", () => {
    const e = confronta(
      [{ id: "1", codice: "A1", campi: { nome: rotto("Societ# N") } }, { id: "2", codice: "ZZ", campi: { nome: rotto("Perch#") } }],
      new Map([["A1", { nome: "Società N" }]]),
    );
    expect(riassuntoCorrezioni(e)).toBe("1 da correggere · 1 senza riscontro nel file");
  });
});
