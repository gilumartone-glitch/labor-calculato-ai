import { describe, expect, it } from "vitest";
import { movimentiDaRegistrazione } from "./prima-nota";
import { fatturaDaRegistrazione, nelPeriodo } from "./prima-nota-storica";
import { confrontaInventario, dataMexal, leggiFoglioXml, leggiInventarioMexal, leggiPrimaNotaMexal, leggiScadenzarioMexal, movimentiDelConto, ratePerAnno, testoFileMexal } from "./mexal-export";

// Fogli finti, con la stessa disposizione delle colonne delle stampe di Mexal. Nomi e importi inventati.
const c = (v: string | number, indice?: number) => `<Cell${indice ? ` ss:Index="${indice}"` : ""}><Data ss:Type="${typeof v === "number" ? "Number" : "String"}">${v}</Data></Cell>`;
const riga = (...celle: string[]) => `<Row>${celle.join("")}</Row>`;
const foglio = (...righe: string[]) => `<?xml version="1.0"?><Workbook><Worksheet><Table>${righe.join("")}</Table></Worksheet></Workbook>`;

const scadenzario = (chi: string) => foglio(
  riga(c(`Scadenzario ${chi === "Cliente" ? "Clienti" : "Fornitori"}`)),
  riga(c("Azienda:"), c("IMP PROVA SRL"), c("Data di Stampa:"), c("30/11/2026")),
  riga(c("Data pag"), c("Stato"), c("Tipo"), c("Documento"), c("Data doc. Data"), c("Prot. IVA"), c(chi), c("Importo scadenza")),
  riga(c("Data Scadenza"), c("31/12/2023")),
  riga(c("BONIFICO", 5), c("BA"), c(1, 9), c("31/12/23"), c("31/12/23"), c("1"), c("501.00472"), c("TEATRO &amp; SCENA SRL"), c("3080.50")),
  riga(c("Data Scadenza"), c("30/06/2026")),
  riga(c("RIBA", 5), c("FE"), c(1), c("/"), c(335), c("30/06/26"), c("30/06/26"), c("V01/000335"), c("501.00218"), c("ASSOCIAZIONE CULTURALE MOLTO LUN"), c("249.61")),
  riga(c("GA", 4)),
  riga(c("BONIFICO", 5), c("NE"), c(1), c("/"), c(12), c("30/06/26"), c("30/06/26"), c("V01/000012"), c("501.00218"), c("ASSOCIAZIONE"), c("-49.61")),
  riga(c("Totale", 14), c("3280.50")),
  riga(c("Fine Stampa")),
);

describe("stampe di Mexal", () => {
  it("legge le celle rispettando i salti di colonna", () => {
    expect(leggiFoglioXml(foglio(riga(c("a"), c("b", 5), c("c")), riga("<Cell/>"), riga('<Cell ss:MergeAcross="2"><Data>x</Data></Cell>', c("y"))))).toEqual([{ 1: "a", 5: "b", 6: "c" }, { 1: "x", 4: "y" }]);
  });
  it("converte le date", () => {
    expect(dataMexal("30/06/25")).toBe("2025-06-30");
    expect(dataMexal("01/01/2026")).toBe("2026-01-01");
    expect(dataMexal("")).toBeNull();
  });
  it("legge lo scadenzario clienti: rate, note di credito, nomi a capo, totale che quadra", () => {
    const s = leggiScadenzarioMexal(scadenzario("Cliente"));
    expect(s.verso).toBe("incasso");
    expect(s.data_stampa).toBe("2026-11-30");
    expect(s.rate).toHaveLength(3);
    expect(s.rate[0]).toMatchObject({ scadenza: "2023-12-31", tipo_documento: "BA", numero: "1", conto: "501.00472", nome: "TEATRO & SCENA SRL", importo: 3080.5 });
    expect(s.rate[1]).toMatchObject({ scadenza: "2026-06-30", pagamento: "RIBA", serie: "1", numero: "335", data_documento: "2026-06-30", protocollo: "V01/000335", nome: "ASSOCIAZIONE CULTURALE MOLTO LUNGA" });
    expect(s.rate[2].importo).toBe(-49.61);
    expect(s.totale).toBe(3280.5);
    expect(s.quadra).toBe(true);
    expect(ratePerAnno(s.rate)).toEqual([{ anno: 2023, numero: 1, importo: 3080.5 }, { anno: 2026, numero: 2, importo: 200 }]);
  });
  it("riconosce lo scadenzario fornitori e rifiuta altri file", () => {
    expect(leggiScadenzarioMexal(scadenzario("Fornitore")).verso).toBe("pagamento");
    expect(() => leggiScadenzarioMexal(foglio(riga(c("Altro"))))).toThrow(/scadenzario/);
  });

  const primaNota = foglio(
    riga(c("Azienda:"), c("IMP PROVA SRL"), c("Data di stampa:", 14), c("30/11/2026")),
    riga(c("Prima Nota Completa", 6), c("Pagina:", 14), c(1)),
    riga(c("Documento", 3), c("Data documento", 6), c("Descrizione"), c("Protocollo")),
    riga(c("Codice", 9), c("Descrizione"), c("Dare"), c("Avere")),
    riga(c("Aliq.", 13), c("Imponibile"), c("Imposta")),
    riga(c("Registrazione del"), c("02/01/2026")),
    riga(c("FR", 3), c("FATT. RICEVUTA"), c(964), c("29/12/2025"), c("A01/000002", 8)),
    riga(c("601.00356", 9), c("CORRIERE SPA"), c("116.29", 12)),
    riga(c("702.00051", 9), c("MERCI C/ACQUISTI"), c("95.32")),
    riga(c("22", 13), c("95.32"), c("20.97")),
    riga(c("212.00001", 9), c("IVA SU ACQUISTI"), c("20.97")),
    riga(c("PG", 3), c("PAGAMENTO")),
    riga(c("601.00356", 9), c("CORRIERE SPA"), c("116.29")),
    riga(c("202.00001", 9), c("BANCA"), c("116.29", 12)),
    riga(c("Totali del Giorno"), c("02/01/2026"), c("232.58", 11), c("232.58")),
    riga(c("Registrazione del"), c("03/01/2026")),
    riga(c("GR", 3), c("GIROCONTO"), c("storno", 7), c("Competenza 2025", 9)),
    riga(c("301.00001", 9), c("CASSA"), c("10.00")),
    riga(c("202.00001", 9), c("BANCA"), c("9.00", 12)),
    riga(c("Totali del Giorno"), c("03/01/2026"), c("10.00", 11), c("9.00")),
    riga(c("Totali  Periodo"), c("242.58", 11), c("241.58")),
    riga(c("Fine Stampa")),
  );
  it("legge la prima nota: registrazioni, righe, IVA, totali e sbilanci", () => {
    const p = leggiPrimaNotaMexal(primaNota);
    expect(p.registrazioni).toHaveLength(3);
    expect(p.registrazioni[0]).toMatchObject({ data: "2026-01-02", causale: "FR", numero_documento: "964", data_documento: "2025-12-29", protocollo: "A01/000002", dare: 116.29, avere: 116.29 });
    expect(p.registrazioni[0].righe).toHaveLength(3);
    expect(p.registrazioni[0].iva).toEqual([{ aliquota: "22", imponibile: 95.32, imposta: 20.97 }]);
    expect(p.registrazioni[2].descrizione).toBe("storno Competenza 2025");
    expect([p.dal, p.al, p.dare, p.avere]).toEqual(["2026-01-02", "2026-01-03", 242.58, 241.58]);
    expect(p.totali_stampa).toEqual({ dare: 242.58, avere: 241.58 });
    expect(p.sbilanciate.map((x) => x.causale)).toEqual(["GR"]);
    expect(movimentiDelConto(p, "601.00356")).toEqual([
      { data: "2026-01-02", causale: "FR", documento: "964", dare: 0, avere: 116.29 },
      { data: "2026-01-02", causale: "PG", documento: null, dare: 116.29, avere: 0 },
    ]);
  });
  it("rifiuta un file che non è la prima nota", () => {
    expect(() => leggiPrimaNotaMexal(scadenzario("Cliente"))).toThrow(/prima nota/);
  });

  const inventario = foglio(
    riga(c("INVENTARIO ARTICOLI", 2)),
    riga(c("Azienda:"), c("IMP"), c("PROVA SRL"), c("Data di Stampa:", 10), c("30/11/2026")),
    riga(c("Codice e Descrizione"), c("Cod. secondario", 3), c("UM"), c("Inventario"), c("Carico"), c("Scarico"), c("Esistenza"), c("Prezzo"), c("Valore", 11)),
    riga(c("00025"), c("VELLUTO"), c("MT", 4), c("5"), c("5"), c("5"), c("5"), c("11.63"), c("58.15", 11)),
    riga(c("00036"), c("BUIO F.R."), c("MT", 4), c("0"), c("33"), c("15"), c("18"), c("12.32"), c("221.76", 11)),
    riga(c("ab 1"), c("OCCHIELLO"), c("PZ", 4), c("0"), c("0"), c("0"), c("0"), c("0.06"), c("0.00", 11)),
    riga(c("Totali", 3), c("5", 5), c("38"), c("20"), c("23"), c("279.91", 11)),
  );
  it("legge l'inventario e lo confronta con le giacenze del Gestionale", () => {
    const inv = leggiInventarioMexal(inventario);
    expect(inv.righe).toHaveLength(3);
    expect(inv.righe[1]).toEqual({ codice: "00036", descrizione: "BUIO F.R.", um: "MT", esistenza: 18, prezzo: 12.32, valore: 221.76 });
    expect([inv.data_stampa, inv.valore, inv.quadra]).toEqual(["2026-11-30", 279.91, true]);
    const conf = confrontaInventario(inv.righe, [
      { codice: "00025", descrizione: "Velluto", um: "m", giacenza: 5 },
      { codice: "00036", descrizione: "Buio", um: "m", giacenza: 10 }, { codice: "00036", descrizione: "Buio", um: "m", giacenza: 6 },
      { codice: "NUOVO", descrizione: "Solo nostro", um: "pz", giacenza: 2 }, { codice: "VUOTO", descrizione: "A zero", um: "pz", giacenza: 0 },
    ]);
    expect(conf.map((x) => [x.codice, x.esito, x.mexal, x.gestionale])).toEqual([
      ["00036", "diversa", 18, 16], ["NUOVO", "solo_gestionale", null, 2], ["00025", "uguale", 5, 5], ["ab 1", "uguale", 0, null],
    ]);
    expect(() => leggiInventarioMexal(scadenzario("Cliente"))).toThrow(/inventario/);
  });

  it("dalla partita doppia di Mexal ricava entrate e uscite di cassa e banca", () => {
    const reg = (righe: { conto: string; descrizione: string; dare: number; avere: number }[], causale = "PG") => ({ id: "r1", data: "2025-03-10", causale, causale_descrizione: "PAGAMENTO", numero_documento: "964", descrizione: null, righe });
    // pagamento a un fornitore dalla banca
    expect(movimentiDaRegistrazione(reg([{ conto: "601.00356", descrizione: "CORRIERE SPA", dare: 116.29, avere: 0 }, { conto: "202.00001", descrizione: "BANCA", dare: 0, avere: 116.29 }]))).toMatchObject([
      { id: "mexal-r1-1", data: "2025-03-10", verso: "uscita", importo: 116.29, conto: "banca", ragione_sociale: "CORRIERE SPA", documento_rif: "n. 964", origine: "mexal", descrizione: "PAGAMENTO" },
    ]);
    // incasso in contanti e su BNL
    expect(movimentiDaRegistrazione(reg([{ conto: "201.00001", descrizione: "CASSA", dare: 50, avere: 0 }, { conto: "203.00002", descrizione: "BANCA NAZIONALE DEL LAVORO", dare: 70, avere: 0 }, { conto: "501.00218", descrizione: "TEATRO SRL", dare: 0, avere: 120 }])).map((m) => [m.verso, m.conto, m.importo, m.ragione_sociale])).toEqual([
      ["entrata", "contanti", 50, "TEATRO SRL"], ["entrata", "banca", 70, "TEATRO SRL"],
    ]);
    // una fattura non muove cassa né banca; l'apertura di bilancio non è un movimento
    expect(movimentiDaRegistrazione(reg([{ conto: "501.00218", descrizione: "TEATRO SRL", dare: 122, avere: 0 }, { conto: "801.00001", descrizione: "RICAVI", dare: 0, avere: 100 }, { conto: "212.00002", descrizione: "IVA", dare: 0, avere: 22 }], "FE"))).toEqual([]);
    expect(movimentiDaRegistrazione(reg([{ conto: "202.00001", descrizione: "BANCA", dare: 1000, avere: 0 }, { conto: "010.00002", descrizione: "BILANCIO DI APERTURA", dare: 0, avere: 1000 }], "AP"))).toEqual([]);
  });

  it("dalla registrazione di Mexal ricava la testata della fattura", () => {
    const base = { id: "x", data: "2026-01-02", causale_descrizione: "", descrizione: null, dare: 116.29, avere: 116.29 };
    const ricevuta = fatturaDaRegistrazione({ ...base, causale: "FR", numero_documento: "964", data_documento: "2025-12-29", protocollo: "A01/000002",
      righe: [{ conto: "601.00356", descrizione: "CORRIERE SPA", dare: 0, avere: 116.29 }, { conto: "702.00051", descrizione: "MERCI", dare: 95.32, avere: 0 }, { conto: "212.00001", descrizione: "IVA", dare: 20.97, avere: 0 }],
      iva: [{ aliquota: "22", imponibile: 95.32, imposta: 20.97 }] });
    expect(ricevuta).toMatchObject({ data: "2025-12-29", numero: "964", controparte: "CORRIERE SPA", conto: "601.00356", imponibile: 95.32, imposta: 20.97, totale: 116.29, nota_credito: false });
    const nota = fatturaDaRegistrazione({ ...base, causale: "NE", numero_documento: "12", data_documento: null, protocollo: null,
      righe: [{ conto: "501.00218", descrizione: "TEATRO SRL", dare: 0, avere: 61 }], iva: [{ aliquota: "22", imponibile: -50, imposta: -11 }] });
    expect(nota).toMatchObject({ data: "2026-01-02", controparte: "TEATRO SRL", imponibile: 50, imposta: 11, totale: 61, nota_credito: true });
    expect([nelPeriodo("2025-12-29", { anno: null, mese: null }), nelPeriodo("2025-12-29", { anno: 2025, mese: null }), nelPeriodo("2025-12-29", { anno: 2025, mese: 11 }), nelPeriodo("2025-12-29", { anno: 2025, mese: 0 }), nelPeriodo("2025-12-29", { anno: 2026, mese: null })]).toEqual([true, true, true, false, false]);
  });
});

describe("testoFileMexal", () => {
  /** I byte come li scrive Mexal: XML che dichiara windows-1252, con un accento. */
  const byteWin1252 = () => new Uint8Array([
    ...new TextEncoder().encode('<?xml version="1.0" encoding="windows-1252"?><a>perch'),
    0xe9, // é in windows-1252
    ...new TextEncoder().encode(" c</a>"),
  ]);
  // nei test Blob non ha arrayBuffer: basta un oggetto che lo sappia dare
  const comeFile = (b: Uint8Array) => ({ arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }) as unknown as Blob;

  it("legge gli accenti dei file di Mexal, che non sono in UTF-8", async () => {
    const testo = await testoFileMexal(comeFile(byteWin1252()));
    expect(testo).toContain("perché c");
    expect(testo).not.toContain("\uFFFD");
  });

  it("letto come UTF-8 verrebbe il segno di sostituzione: è la differenza", () => {
    expect(new TextDecoder("utf-8").decode(byteWin1252())).toContain("\uFFFD");
  });

  it("un file in UTF-8 resta giusto", async () => {
    const utf8 = new TextEncoder().encode('<?xml version="1.0" encoding="UTF-8"?><a>perché</a>');
    expect(await testoFileMexal(comeFile(utf8))).toContain("perché");
  });
});
