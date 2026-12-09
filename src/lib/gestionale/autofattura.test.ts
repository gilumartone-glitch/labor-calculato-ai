import { describe, expect, it } from "vitest";
import { AZIENDA_VUOTA, controllaAutofattura, creaAutofatturaXml, nomeFileAutofattura, numeroAutofattura, totaliAutofattura, type DatiAutofattura } from "./fattura-pa";

const azienda = { ...AZIENDA_VUOTA, denominazione: "Prova Srl", partita_iva: "01234567890", codice_fiscale: "01234567890", indirizzo: "Via Roma 1", cap: "80013", comune: "Casalnuovo di Napoli", provincia: "NA" };
const base: DatiAutofattura = {
  tipo: "TD17", numero: 3, anno: 2027, data: "2027-01-15",
  fornitore: { ragione_sociale: "Stage Supplies Ltd & Co", nazione: "gb", partita_iva: "GB123456789", indirizzo: "1 High Street", citta: "London" },
  riferimento: { numero: "INV-778", data: "2027-01-10" },
  righe: [{ descrizione: "Software licence", imponibile: 100, aliquota: 22, natura: null }, { descrizione: "Support", imponibile: 50.5, aliquota: 22, natura: null }],
};

describe("autofattura per acquisti dall'estero", () => {
  it("calcola imponibile, IVA e totale per aliquota", () => {
    expect(totaliAutofattura(base)).toMatchObject({ imponibile: 150.5, imposta: 33.11, totale: 183.61 });
    expect(totaliAutofattura({ righe: [...base.righe, { descrizione: "x", imponibile: 10, aliquota: 0, natura: "N3.4" }] }).riepilogo).toHaveLength(2);
  });
  it("crea il file con il fornitore estero come cedente e l'azienda come cessionario", () => {
    const xml = creaAutofatturaXml(azienda, base);
    expect(xml).toContain("<TipoDocumento>TD17</TipoDocumento>");
    expect(xml).toContain("<CedentePrestatore><DatiAnagrafici><IdFiscaleIVA><IdPaese>GB</IdPaese><IdCodice>123456789</IdCodice></IdFiscaleIVA><Anagrafica><Denominazione>Stage Supplies Ltd &amp; Co</Denominazione>");
    expect(xml).toContain("<CessionarioCommittente><DatiAnagrafici><IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>01234567890</IdCodice>");
    expect(xml).toContain("<Numero>3/AF</Numero><ImportoTotaleDocumento>183.61</ImportoTotaleDocumento>");
    expect(xml).toContain("<DatiFattureCollegate><IdDocumento>INV-778</IdDocumento><Data>2027-01-10</Data></DatiFattureCollegate>");
    expect(xml).toContain("<ImponibileImporto>150.50</ImponibileImporto><Imposta>33.11</Imposta>");
    expect(xml.indexOf("<CedentePrestatore>")).toBeLessThan(xml.indexOf("<CessionarioCommittente>"));
    expect([numeroAutofattura(base), nomeFileAutofattura(azienda, base)]).toEqual(["3/AF", "IT01234567890_A2703.xml"]);
  });
  it("senza identificativo usa il codice convenzionale e lo segnala", () => {
    const d = { ...base, fornitore: { ...base.fornitore, partita_iva: null } };
    expect(creaAutofatturaXml(azienda, d)).toContain("<IdCodice>OO99999999999</IdCodice>");
    expect(controllaAutofattura(azienda, d).avvisi.join(" ")).toContain("OO99999999999");
  });
  it("blocca i casi sbagliati", () => {
    expect(controllaAutofattura(azienda, { ...base, fornitore: { ...base.fornitore, nazione: "IT" } }).errori.join(" ")).toContain("italiano");
    expect(controllaAutofattura(azienda, { ...base, riferimento: { numero: "", data: "" } }).errori.join(" ")).toContain("numero e data");
    expect(controllaAutofattura(azienda, { ...base, righe: [{ descrizione: "x", imponibile: 10, aliquota: 0, natura: null }] }).errori.join(" ")).toContain("natura");
    expect(controllaAutofattura(azienda, { ...base, tipo: "TD18" }).avvisi.join(" ")).toContain("Regno Unito");
    expect(() => creaAutofatturaXml({ ...azienda, partita_iva: "" }, base)).toThrow(/partita IVA/);
  });
});
