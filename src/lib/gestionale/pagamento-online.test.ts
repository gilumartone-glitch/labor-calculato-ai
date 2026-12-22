import { describe, expect, it } from "vitest";
import { fraseCollegamento, importoDaChiedere, leggiImpostazioniDa, metodiOfferti, nomeMetodo, offreCollegamento, PAGAMENTO_PREDEFINITO } from "./pagamento-online";

const acceso = { attivo: true, soglia: 1000, paypal: false };
const ordine = { tipo: "ordine" as const, numero: 12 };

describe("pagamento online delle conferme d'ordine", () => {
  it("si offre da solo fino alla soglia, compresa", () => {
    expect(offreCollegamento(ordine, 350, acceso)).toBe(true);
    expect(offreCollegamento(ordine, 1000, acceso)).toBe(true);
    expect(offreCollegamento(ordine, 1000.01, acceso)).toBe(false);
  });
  it("sul singolo documento si forza o si toglie", () => {
    expect(offreCollegamento(ordine, 4000, acceso, "si")).toBe(true);
    expect(offreCollegamento(ordine, 200, acceso, "no")).toBe(false);
  });
  it("solo conferme d'ordine numerate, con qualcosa da pagare, e solo se acceso", () => {
    expect(offreCollegamento({ tipo: "preventivo", numero: 3 }, 200, acceso, "si")).toBe(false);
    expect(offreCollegamento({ tipo: "fattura", numero: 3 }, 200, acceso)).toBe(false);
    expect(offreCollegamento({ tipo: "ordine", numero: null }, 200, acceso)).toBe(false);
    expect(offreCollegamento(ordine, 0, acceso, "si")).toBe(false);
    expect(offreCollegamento(ordine, 200, { ...acceso, attivo: false }, "si")).toBe(false);
  });
  it("l'importo a mano vale solo come acconto: mai più del documento", () => {
    expect(importoDaChiedere(4000, null)).toBe(4000);
    expect(importoDaChiedere(4000, 1200)).toBe(1200);
    expect(importoDaChiedere(4000, 4000)).toBe(4000);
    expect(importoDaChiedere(4000, 9000)).toBe(4000);
    expect(importoDaChiedere(4000, 0)).toBe(4000);
    expect(importoDaChiedere(123.456, null)).toBe(123.46);
  });
  it("le impostazioni rotte o mancanti tornano a quelle di partenza: spento, 1.000 €, senza PayPal", () => {
    expect(leggiImpostazioniDa(null)).toEqual(PAGAMENTO_PREDEFINITO);
    expect(leggiImpostazioniDa("non è json")).toEqual(PAGAMENTO_PREDEFINITO);
    expect(leggiImpostazioniDa('{"attivo":true,"soglia":"abc"}')).toEqual({ attivo: true, soglia: 1000, paypal: false });
    expect(leggiImpostazioniDa('{"attivo":true,"soglia":2500,"paypal":true}')).toEqual({ attivo: true, soglia: 2500, paypal: true });
    expect(leggiImpostazioniDa('{"attivo":"si","soglia":-5}')).toEqual(PAGAMENTO_PREDEFINITO);
  });
  it("i metodi e la frase per email e WhatsApp", () => {
    expect(metodiOfferti({ paypal: false })).toBe("carta, Google Pay, Apple Pay");
    expect(metodiOfferti({ paypal: true })).toBe("carta, Google Pay, Apple Pay o PayPal");
    expect(nomeMetodo("paypal")).toBe("PayPal");
    expect(nomeMetodo("card")).toBe("carta");
    expect(nomeMetodo(null)).toBe("");
    const url = "https://flow.tecnofra.it/paga/abc";
    expect(fraseCollegamento({ url, importo: 350, parziale: false, metodi: "carta" })).toBe(`Per il pagamento può usare anche carta, da qui: ${url}`);
    expect(fraseCollegamento({ url, importo: 1200, parziale: true, metodi: "carta" })).toContain("Per l'acconto di 1.200,00 €");
    // già pagato o niente da offrire: nessuna frase
    expect(fraseCollegamento({ pagatoIl: "2027-01-10T10:00:00Z", importo: 350, metodo: "card" })).toBe("");
    expect(fraseCollegamento(null)).toBe("");
  });
});
