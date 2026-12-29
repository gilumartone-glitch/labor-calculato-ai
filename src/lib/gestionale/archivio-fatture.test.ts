import { describe, expect, it, vi } from "vitest";
import JSZip from "jszip";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { decodificaXml, estraiDaP7m, leggiFatturaXml, leggiFile, riepilogoLettura, senzaAllegati, spacchetta, chiaveDoppione, FILTRO_ARCHIVIO_PER_TIPO, senzaQuelleInArchivio } from "./archivio-fatture";

const NOI = { partita_iva: "IT 01234567890", codice_fiscale: "01234567890" };
const soggetto = (tag: string, piva: string, nome: string, paese = "IT") => `<${tag}><DatiAnagrafici><IdFiscaleIVA><IdPaese>${paese}</IdPaese><IdCodice>${piva}</IdCodice></IdFiscaleIVA><Anagrafica><Denominazione>${nome}</Denominazione></Anagrafica></DatiAnagrafici><Sede><Indirizzo>Via Roma</Indirizzo><NumeroCivico>1</NumeroCivico><CAP>80100</CAP><Comune>Napoli</Comune><Provincia>NA</Provincia><Nazione>IT</Nazione></Sede></${tag}>`;
const corpo = (o: { tipo?: string; numero: string; data: string; totale?: string; extra?: string; allegato?: boolean }) => `<FatturaElettronicaBody><DatiGenerali><DatiGeneraliDocumento><TipoDocumento>${o.tipo ?? "TD01"}</TipoDocumento><Divisa>EUR</Divisa><Data>${o.data}</Data><Numero>${o.numero}</Numero>${o.totale ? `<ImportoTotaleDocumento>${o.totale}</ImportoTotaleDocumento>` : ""}<Causale>Produzione: Il Barbiere</Causale><Causale>di Siviglia</Causale></DatiGeneraliDocumento><DatiOrdineAcquisto><IdDocumento>4500123</IdDocumento><Data>2024-03-01</Data><CodiceCIG>Z123</CodiceCIG></DatiOrdineAcquisto><DatiDDT><NumeroDDT>55</NumeroDDT><DataDDT>2024-03-10</DataDDT></DatiDDT></DatiGenerali>
<DatiBeniServizi><DettaglioLinee><NumeroLinea>1</NumeroLinea><Descrizione>Velluto nero  ignifugo</Descrizione><Quantita>25.50</Quantita><UnitaMisura>m</UnitaMisura><PrezzoUnitario>14.9000</PrezzoUnitario><PrezzoTotale>379.95</PrezzoTotale><AliquotaIVA>22.00</AliquotaIVA></DettaglioLinee>
<DettaglioLinee><NumeroLinea>2</NumeroLinea><Descrizione>Trasporto</Descrizione><PrezzoUnitario>100.00</PrezzoUnitario><PrezzoTotale>100.00</PrezzoTotale><AliquotaIVA>0.00</AliquotaIVA><Natura>N4</Natura></DettaglioLinee>
<DatiRiepilogo><AliquotaIVA>22.00</AliquotaIVA><ImponibileImporto>379.95</ImponibileImporto><Imposta>83.59</Imposta><EsigibilitaIVA>I</EsigibilitaIVA></DatiRiepilogo>
<DatiRiepilogo><AliquotaIVA>0.00</AliquotaIVA><Natura>N4</Natura><ImponibileImporto>100.00</ImponibileImporto><Imposta>0.00</Imposta><RiferimentoNormativo>Esente art. 10</RiferimentoNormativo></DatiRiepilogo></DatiBeniServizi>
<DatiPagamento><CondizioniPagamento>TP01</CondizioniPagamento><DettaglioPagamento><ModalitaPagamento>MP05</ModalitaPagamento><DataScadenzaPagamento>2024-04-30</DataScadenzaPagamento><ImportoPagamento>281.77</ImportoPagamento><IBAN>IT60X0542811101000000123456</IBAN></DettaglioPagamento><DettaglioPagamento><ModalitaPagamento>MP05</ModalitaPagamento><DataScadenzaPagamento>2024-05-31</DataScadenzaPagamento><ImportoPagamento>281.77</ImportoPagamento></DettaglioPagamento></DatiPagamento>
${o.allegato ? `<Allegati><NomeAttachment>fattura.pdf</NomeAttachment><FormatoAttachment>PDF</FormatoAttachment><Attachment>${"JVBERi0x".repeat(500)}</Attachment></Allegati>` : ""}${o.extra ?? ""}</FatturaElettronicaBody>`;
const fattura = (cedente: string, cessionario: string, corpi: string, prefisso = "p", intestazione = '<?xml version="1.0" encoding="UTF-8"?>') =>
  `${intestazione}<${prefisso}:FatturaElettronica versione="FPR12" xmlns:${prefisso}="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2"><FatturaElettronicaHeader><DatiTrasmissione><CodiceDestinatario>ABC1234</CodiceDestinatario></DatiTrasmissione>${cedente}${cessionario}</FatturaElettronicaHeader>${corpi}</${prefisso}:FatturaElettronica>`;
const NOI_C = soggetto("CedentePrestatore", "01234567890", "Tecnofra srls");
const NOI_D = soggetto("CessionarioCommittente", "01234567890", "Tecnofra srls");
const emessa = fattura(NOI_C, soggetto("CessionarioCommittente", "09876543210", "Fondazione Teatro di Prova"), corpo({ numero: "12/A", data: "2024-03-15", totale: "563.54", allegato: true }));

describe("lettura della fattura elettronica", () => {
  it("fattura emessa: testata, righe, riepilogo IVA, rate, riferimenti", () => {
    const { fatture, scartato } = leggiFatturaXml(emessa, "IT01234567890_00001.xml", NOI);
    expect(scartato).toBeUndefined(); expect(fatture).toHaveLength(1);
    const f = fatture[0];
    expect(f).toMatchObject({ direzione: "emessa", tipo_documento: "TD01", nota_credito: false, numero: "12/A", data: "2024-03-15", controparte: "Fondazione Teatro di Prova", controparte_piva: "09876543210",
      imponibile: 479.95, imposta: 83.59, totale: 563.54, divisa: "EUR", causale: "Produzione: Il Barbiere di Siviglia", chiave: "E|01234567890|TD01|2024-03-15|12/A" });
    expect(f.dati.righe).toEqual([
      { numero: 1, descrizione: "Velluto nero ignifugo", quantita: 25.5, um: "m", prezzo_unitario: 14.9, importo: 379.95, aliquota: 22, natura: null },
      { numero: 2, descrizione: "Trasporto", quantita: null, um: null, prezzo_unitario: 100, importo: 100, aliquota: 0, natura: "N4" },
    ]);
    expect(f.dati.riepilogo[1]).toEqual({ aliquota: 0, natura: "N4", imponibile: 100, imposta: 0, esigibilita: null, riferimento: "Esente art. 10" });
    expect(f.dati.pagamento).toEqual({ condizioni: "TP01", rate: [
      { modalita: "MP05", scadenza: "2024-04-30", importo: 281.77, iban: "IT60X0542811101000000123456" }, { modalita: "MP05", scadenza: "2024-05-31", importo: 281.77, iban: null } ] });
    expect(f.dati.riferimenti).toEqual([{ tipo: "Ordine", numero: "4500123", data: "2024-03-01", cig: "Z123", cup: null }, { tipo: "DDT", numero: "55", data: "2024-03-10", cig: null, cup: null }]);
    expect(f.dati.controparte_sede).toBe("Via Roma 1 - 80100 Napoli NA");
  });
  it("gli allegati non si conservano: resta il nome", () => {
    const f = leggiFatturaXml(emessa, "a.xml", NOI).fatture[0];
    expect(f.dati.allegati).toEqual(["fattura.pdf"]);
    expect(f.xml.length).toBeLessThan(emessa.length - 3000); expect(f.xml).toContain("<Attachment></Attachment>"); expect(f.xml).toContain("<Numero>12/A</Numero>");
    expect(senzaAllegati("<a><Attachment>AAA</Attachment><b/><Attachment>BBB\nCCC</Attachment></a>")).toBe("<a><Attachment></Attachment><b/><Attachment></Attachment></a>");
  });
  it("fattura ricevuta (altro prefisso), nota di credito, totale ricavato dal riepilogo, fornitore estero", () => {
    const ricevuta = fattura(soggetto("CedentePrestatore", "811569869", "Gerriets GmbH", "DE"), NOI_D, corpo({ tipo: "TD04", numero: "NC 7", data: "2025-01-09T00:00:00" }), "ns2");
    const f = leggiFatturaXml(ricevuta, "r.xml", NOI).fatture[0];
    expect(f).toMatchObject({ direzione: "ricevuta", nota_credito: true, numero: "NC 7", data: "2025-01-09", controparte: "Gerriets GmbH", controparte_piva: "DE811569869", totale: 563.54, chiave: "R|811569869|TD04|2025-01-09|NC7" });
  });
  it("persona fisica senza denominazione; azienda riconosciuta dal codice fiscale", () => {
    const persona = `<CedentePrestatore><DatiAnagrafici><CodiceFiscale>RSSMRA80A01F839X</CodiceFiscale><Anagrafica><Nome>Mario</Nome><Cognome>Rossi</Cognome></Anagrafica></DatiAnagrafici></CedentePrestatore>`;
    const noiSoloCf = `<CessionarioCommittente><DatiAnagrafici><CodiceFiscale>01234567890</CodiceFiscale><Anagrafica><Denominazione>Tecnofra</Denominazione></Anagrafica></DatiAnagrafici></CessionarioCommittente>`;
    const f = leggiFatturaXml(fattura(persona, noiSoloCf, corpo({ numero: "3", data: "2026-02-02" })), "p.xml", NOI).fatture[0];
    expect(f).toMatchObject({ direzione: "ricevuta", controparte: "Mario Rossi", controparte_piva: null, controparte_cf: "RSSMRA80A01F839X", chiave: "R|RSSMRA80A01F839X|TD01|2026-02-02|3" });
  });
  it("un lotto contiene più fatture; l'autofattura va tra le ricevute", () => {
    const lotto = fattura(NOI_C, soggetto("CessionarioCommittente", "09876543210", "Cliente"), corpo({ numero: "1", data: "2024-01-10" }) + corpo({ numero: "2", data: "2024-01-11" }));
    expect(leggiFatturaXml(lotto, "l.xml", NOI).fatture.map((f) => f.numero)).toEqual(["1", "2"]);
    expect(leggiFatturaXml(fattura(NOI_C, NOI_D, corpo({ tipo: "TD17", numero: "A1", data: "2024-06-01" })), "auto.xml", NOI).fatture[0].direzione).toBe("ricevuta");
  });
  it("scarta ciò che non è una nostra fattura, dicendo perché", () => {
    expect(leggiFatturaXml(fattura(soggetto("CedentePrestatore", "11111111111", "Altri"), soggetto("CessionarioCommittente", "22222222222", "Terzi"), corpo({ numero: "1", data: "2024-01-01" })), "x.xml", NOI).scartato).toMatch(/non riguarda la nostra partita IVA/);
    expect(leggiFatturaXml('<?xml version="1.0"?><ns3:FileMetadati xmlns:ns3="x"><IdentificativoSdI>1</IdentificativoSdI></ns3:FileMetadati>', "IT1_metaDato.xml", NOI).scartato).toMatch(/metadati/);
    expect(leggiFatturaXml("<altro/>", "x.xml", NOI).scartato).toBe("non è una fattura elettronica");
    expect(leggiFatturaXml("questo non è xml <<<", "x.xml", NOI).scartato).toBe("non è un file XML leggibile");
    expect(leggiFatturaXml(fattura(NOI_C, NOI_D, corpo({ numero: "", data: "2024-01-01" })), "x.xml", NOI).scartato).toMatch(/mancano numero o data/);
  });
});

/* ---- buste firmate ---- */
const lung = (n: number) => (n < 128 ? [n] : n < 256 ? [0x81, n] : n < 65536 ? [0x82, n >> 8, n & 255] : [0x83, n >> 16, (n >> 8) & 255, n & 255]);
const der = (tag: number, ...parti: (number[] | Uint8Array)[]) => { const c = parti.flatMap((p) => Array.from(p)); return [tag, ...lung(c.length), ...c]; };
const OID_SD = [0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x02];
const OID_DATA = [0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x01];
const busta = (eContent: number[]) => new Uint8Array(der(0x30, OID_SD, der(0xa0, der(0x30, [0x02, 0x01, 0x01], der(0x31, []), der(0x30, OID_DATA, eContent), der(0x31, der(0x30, [0x02, 0x01, 0x01]))))));

describe("file firmati .p7m", () => {
  const xml = new TextEncoder().encode(emessa);
  it("contenuto in un blocco solo", () => {
    expect(new TextDecoder().decode(estraiDaP7m(busta(der(0xa0, der(0x04, xml))))!)).toBe(emessa);
  });
  it("contenuto spezzato in pezzi (lunghezza indefinita), come lo scrivono molti programmi di firma", () => {
    const pezzi: number[] = [];
    for (let i = 0; i < xml.length; i += 1000) pezzi.push(...der(0x04, xml.subarray(i, i + 1000)));
    const eContent = [0xa0, 0x80, 0x24, 0x80, ...pezzi, 0x00, 0x00, 0x00, 0x00];
    const firmato = busta(eContent);
    expect(new TextDecoder().decode(estraiDaP7m(firmato)!)).toBe(emessa);
    // lo stesso file in base64, con e senza intestazioni
    const b64 = btoa(Array.from(firmato, (c) => String.fromCharCode(c)).join(""));
    expect(new TextDecoder().decode(estraiDaP7m(new TextEncoder().encode(b64.replace(/(.{64})/g, "$1\r\n")))!)).toBe(emessa);
    expect(new TextDecoder().decode(estraiDaP7m(new TextEncoder().encode(`-----BEGIN PKCS7-----\n${b64}\n-----END PKCS7-----`))!)).toBe(emessa);
  });
  it("ciò che non è una busta firmata non si legge", () => {
    expect(estraiDaP7m(xml)).toBeNull(); expect(estraiDaP7m(new Uint8Array([0x30, 0x03, 0x02, 0x01, 0x01]))).toBeNull(); expect(estraiDaP7m(new Uint8Array(0))).toBeNull();
  });
  it("codifica dichiarata nel file e BOM", () => {
    const latin = Uint8Array.from('<?xml version="1.0" encoding="windows-1252"?><a>Societ\xe0 \x80</a>', (c) => c.charCodeAt(0));
    expect(decodificaXml(latin)).toContain("Società €");
    expect(decodificaXml(new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("<a>è</a>")]))).toBe("<a>è</a>");
  });
});

describe("dai file scelti alle fatture", () => {
  it("apre gli zip (anche annidati), legge xml e p7m, salta i metadati, toglie i doppioni e dice cosa scarta", async () => {
    const ricevuta = fattura(soggetto("CedentePrestatore", "05555555555", "Fornitore Uno srl"), NOI_D, corpo({ tipo: "TD04", numero: "9", data: "2025-07-01", totale: "100.00" }));
    const interno = new JSZip(); interno.file("ricevute/IT05555555555_abc.xml.p7m", busta(der(0xa0, der(0x04, new TextEncoder().encode(ricevuta)))));
    const zip = new JSZip();
    zip.file("emesse/IT01234567890_00001.xml", emessa);
    zip.file("emesse/IT01234567890_00001_copia.xml", emessa);                               // la stessa fattura due volte
    zip.file("emesse/IT01234567890_00001_metaDato.xml", '<?xml version="1.0"?><ns3:FileMetadati xmlns:ns3="x"/>');
    zip.file("leggimi.txt", "ciao"); zip.file("rotto.xml", "<<<"); zip.file("ricevute.zip", await interno.generateAsync({ type: "uint8array" }));
    const file = await spacchetta([{ nome: "fatture.zip", byte: await zip.generateAsync({ type: "uint8array" }) }, { nome: "foto.png", byte: new Uint8Array(3) }]);
    expect(file.map((f) => f.nome).sort()).toEqual(["IT01234567890_00001.xml", "IT01234567890_00001_copia.xml", "IT01234567890_00001_metaDato.xml", "IT05555555555_abc.xml.p7m", "rotto.xml"]);
    const letto = leggiFile(file, NOI);
    expect(letto.fatture.map((f) => [f.direzione, f.numero, f.data])).toEqual([["emessa", "12/A", "2024-03-15"], ["ricevuta", "9", "2025-07-01"]]);
    expect(letto.metadati).toBe(1);
    expect(letto.scartati).toEqual([{ nome: "rotto.xml", motivo: "non è un file XML leggibile" }]);
    expect(riepilogoLettura(letto.fatture)).toEqual([
      { anno: "2024", emesse: 1, ricevute: 0, totaleEmesse: 563.54, totaleRicevute: 0 },
      { anno: "2025", emesse: 0, ricevute: 1, totaleEmesse: 0, totaleRicevute: -100 },   // la nota di credito conta in meno
    ]);
  });
});

describe("archivio dentro Documenti", () => {
  it("ogni fattura va nel suo elenco: emesse, ricevute, note di credito a parte", () => {
    expect(FILTRO_ARCHIVIO_PER_TIPO.fattura).toEqual({ direzione: "emessa", nota_credito: false });
    expect(FILTRO_ARCHIVIO_PER_TIPO.nota_credito_fornitore).toEqual({ direzione: "ricevuta", nota_credito: true });
    expect(FILTRO_ARCHIVIO_PER_TIPO.preventivo).toBeUndefined();
  });
  it("la stessa fattura vista nel file e in Mexal si mostra una volta sola (quella del file)", () => {
    const archivio = [{ data: "2026-07-15", numero: "FPR 0123/26", totale: 1220 }];
    const mexal = [
      { id: "a", data: "2026-07-15", numero: "123", totale: 1220 },        // la stessa
      { id: "b", data: "2026-07-15", numero: "124", totale: 1220 },        // altro numero
      { id: "c", data: "2026-07-16", numero: "123", totale: 1220 },        // altra data
      { id: "d", data: "2026-07-15", numero: "123", totale: 1220.5 },      // altro importo
    ];
    expect(senzaQuelleInArchivio(mexal, archivio).map((f) => f.id)).toEqual(["b", "c", "d"]);
    expect(senzaQuelleInArchivio(mexal, [])).toHaveLength(4);
  });
  it("una nota di credito col totale negativo in Mexal è la stessa del file col totale positivo", () => {
    expect(chiaveDoppione({ data: "2026-08-01", numero: "7", totale: -61 })).toBe(chiaveDoppione({ data: "2026-08-01T00:00:00", numero: "NC-007", totale: 61 }));
  });
});
