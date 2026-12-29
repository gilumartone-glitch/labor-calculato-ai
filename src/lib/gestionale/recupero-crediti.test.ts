import { describe, expect, it } from "vitest";
import { avvisoDovuto, clientiDaSollecitare, emailSollecito, htmlSollecito, numeroRomano, prossimoNumero, type RataPerSollecito } from "./recupero-crediti";
import type { DatiAzienda } from "./fattura-pa";

const azienda = { denominazione: "ESEMPIO SRL", nome_breve: "Esempio Srl", indirizzo: "Via Roma 1", cap: "80100", comune: "Napoli", provincia: "NA", partita_iva: "01234567890", telefono: "081000000", email: "info@esempio.it", pec: "esempio@pec.it", sito: "www.esempio.it", sede_operativa: "", whatsapp: "", iban: "IT00X0000000000000000000000", banca: "Banca" } as unknown as DatiAzienda;
const f = (numero: string, scadenza: string, residuo: number) => ({ numero, data: "2026-11-01", scadenza, importo: residuo, residuo });

describe("recupero crediti", () => {
  it("i numeri degli avvisi sono romani", () => {
    expect([1, 2, 3, 4, 9, 14].map(numeroRomano)).toEqual(["I", "II", "III", "IV", "IX", "XIV"]);
  });
  it("primo avviso 5 giorni dopo la scadenza, poi uno a settimana", () => {
    const c = { esonerato: false, scadenze: ["2026-12-01"], ultimoAvviso: null as string | null };
    expect(avvisoDovuto(c, "2026-12-05")).toBe(false);
    expect(avvisoDovuto(c, "2026-12-06")).toBe(true);
    expect(avvisoDovuto({ ...c, ultimoAvviso: "2026-12-06" }, "2026-12-12")).toBe(false);
    expect(avvisoDovuto({ ...c, ultimoAvviso: "2026-12-06" }, "2026-12-13")).toBe(true);
  });
  it("mai al cliente esonerato, mai se non c'è niente di scaduto; conta la fattura scaduta da più tempo", () => {
    expect(avvisoDovuto({ esonerato: true, scadenze: ["2026-01-01"], ultimoAvviso: null }, "2026-12-29")).toBe(false);
    expect(avvisoDovuto({ esonerato: false, scadenze: [], ultimoAvviso: null }, "2026-12-29")).toBe(false);
    expect(avvisoDovuto({ esonerato: false, scadenze: ["2026-12-27", "2026-12-10"], ultimoAvviso: null }, "2026-12-29")).toBe(true);
  });
  it("l'email porta il numero dell'avviso, le fatture dalla più vecchia, il totale e i dati in calce", () => {
    const e = emailSollecito({ numeroAvviso: 2, alGiorno: "2026-12-29", cliente: "Cliente", fatture: [f("12", "2026-12-20", 100), f("7", "2026-12-01", 1220.5)] }, azienda);
    expect(e.oggetto).toBe("II avviso - Sollecito di pagamento - 2 fatture scadute - Esempio Srl");
    expect(e.testo.indexOf("Fattura n. 7")).toBeLessThan(e.testo.indexOf("Fattura n. 12"));
    expect(e.testo).toContain("scadenza 01/12/2026 (28 giorni di ritardo) - importo da saldare 1.220,50 €");
    expect(e.testo.startsWith("Spett.le Cliente,")).toBe(true);
    expect(e.testo.match(/Fattura n\./g)).toHaveLength(2);   // una email sola con tutte le fatture
    expect(e.testo).toContain("Totale scaduto al 29/12/2026: 1.320,50 €");
    expect(e.testo).toContain("P.IVA e C.F. 01234567890");
    expect(e.testo).toMatch(/Distinti saluti\nEsempio Srl/);
  });
  it("il tono sale: dal IV avviso c'è il termine di 7 giorni e la riserva di tutelare il credito, prima no", () => {
    const uno = emailSollecito({ numeroAvviso: 1, alGiorno: "2026-12-29", cliente: "C", fatture: [f("1", "2026-12-20", 50)] }, azienda);
    const quattro = emailSollecito({ numeroAvviso: 4, alGiorno: "2026-12-29", cliente: "C", fatture: [f("1", "2026-12-01", 50)] }, azienda);
    expect(uno.oggetto).toContain("I avviso - Avviso di pagamento scaduto - fattura n. 1");
    expect(uno.testo).not.toContain("sedi opportune");
    expect(quattro.oggetto).toContain("IV avviso - Sollecito formale");
    expect(quattro.testo).toContain("entro e non oltre 7 giorni");
  });
  it("in HTML ha il carattere dei documenti, il logo dopo i saluti e i dati in calce separati", () => {
    const e = emailSollecito({ numeroAvviso: 1, alGiorno: "2026-12-29", cliente: "Rossi & C. <srl>", fatture: [f("1", "2026-12-20", 50)] }, azienda);
    const h = htmlSollecito(e.testo, "cid:logo");
    expect(h).toContain("font-family:Ubuntu");
    expect(h).toContain("Rossi &amp; C. &lt;srl&gt;");
    expect(h.indexOf("Distinti saluti")).toBeLessThan(h.indexOf("<img"));
    expect(h.indexOf("<img")).toBeLessThan(h.indexOf("Ufficio Amministrazione"));
    expect(h.indexOf("border-top")).toBeLessThan(h.indexOf("P.IVA e C.F."));
    expect(h).not.toContain("--<br>");
  });
  it("il numero dell'avviso sale finché resta aperta una delle rate già sollecitate, poi riparte da I", () => {
    expect(prossimoNumero([], ["a"])).toBe(1);
    expect(prossimoNumero([{ scadenze: ["a", "b"] }, { scadenze: ["a"] }], ["a", "c"])).toBe(3);
    expect(prossimoNumero([{ scadenze: ["a", "b"] }], ["c"])).toBe(1);
  });
  const rata = (id: string, cliente: string, scadenza: string, residuo: number, altro: Partial<RataPerSollecito> = {}): RataPerSollecito => ({
    id, documento_id: `doc-${id}`, origine: "documento", anagrafica_id: cliente, verso: "incasso", data_scadenza: scadenza, importo: residuo, residuo,
    ragione_sociale: cliente, documento_numero: 5, documento_anno: 2026, documento_serie: "", documento_data: "2026-11-01", riferimento_esterno: null, ...altro,
  });
  const schede = [
    { id: "A", ragione_sociale: "Alfa", email: "a@a.it" }, { id: "B", ragione_sociale: "Beta", email: "", pec: "" },
    { id: "C", ragione_sociale: "Gamma", email: "c@c.it", esonera_recupero_crediti: true }, { id: "D", ragione_sociale: "Delta", email: "d@d.it" },
  ];
  it("un cliente per riga con tutte le sue rate scadute, anche quelle di Mexal; fuori le saldate, i pagamenti e le non scadute", () => {
    const elenco = clientiDaSollecitare([
      rata("1", "A", "2026-12-01", 100), rata("2", "A", "2026-11-01", 50, { origine: "mexal", documento_id: null, documento_numero: null, riferimento_esterno: "FE 77" }),
      rata("3", "A", "2026-12-31", 999), rata("4", "A", "2026-10-01", 0), rata("5", "A", "2026-10-01", 80, { verso: "pagamento" }),
    ], schede, [], "2026-12-29");
    expect(elenco).toHaveLength(1);
    expect(elenco[0]).toMatchObject({ cliente: "Alfa", totale: 150, piuVecchia: "2026-11-01", numeroAvviso: 1, stato: "da_inviare", tra: 0 });
    expect(elenco[0].fatture.map((f) => [f.numero, f.daMexal])).toEqual([["77", true], ["5/2026", false]]);
  });
  it("lo stato dice che cosa fare: da inviare, in attesa della settimana, senza email, esonerato", () => {
    const elenco = clientiDaSollecitare(
      [rata("1", "A", "2026-12-01", 100), rata("2", "B", "2026-12-01", 100), rata("3", "C", "2026-12-01", 100), rata("4", "D", "2026-12-26", 100)],
      schede, [{ anagrafica_id: "A", numero_avviso: 1, scadenze: ["1"], creato_il: "2026-12-25T09:00:00Z" }], "2026-12-29");
    const per = Object.fromEntries(elenco.map((c) => [c.cliente, c]));
    expect(per.Alfa).toMatchObject({ stato: "in_attesa", tra: 3, numeroAvviso: 2, ultimoAvviso: "2026-12-25" });
    expect(per.Beta.stato).toBe("senza_email");
    expect(per.Gamma.stato).toBe("esonerato");
    expect(per.Delta).toMatchObject({ stato: "in_attesa", tra: 2 });   // scaduta da 3 giorni: il primo avviso parte al quinto
  });
  it("se delle fatture di Mexal manca il PDF il testo non promette copie che non ci sono", () => {
    const base = { numeroAvviso: 1, alGiorno: "2026-12-29", cliente: "C", fatture: [f("1", "2026-12-01", 50), f("2", "2026-12-02", 60)] };
    expect(emailSollecito({ ...base, copieAllegate: 0 }, azienda).testo).toContain("copia delle fatture è disponibile a richiesta");
    expect(emailSollecito({ ...base, copieAllegate: 1 }, azienda).testo).toContain("copia delle fatture più recenti");
    expect(emailSollecito(base, azienda).testo).toContain("copia di ciascuna fattura");
  });
});
