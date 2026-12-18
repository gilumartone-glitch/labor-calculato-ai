import { describe, expect, it } from "vitest";
import { linkWhatsApp, numeroInternazionale, numeroLeggibile, percorsoPdf, testoWhatsApp } from "./whatsapp";

describe("numeroInternazionale", () => {
  it("accetta il numero già internazionale", () => {
    expect(numeroInternazionale("+39 081 759 4411")).toBe("390817594411");
    expect(numeroInternazionale("0039 333 1234567")).toBe("393331234567");
    expect(numeroInternazionale("+49 30 1234567")).toBe("49301234567");
  });

  it("mette il 39 ai numeri italiani scritti come si compongono", () => {
    expect(numeroInternazionale("081/7594411")).toBe("390817594411");
    expect(numeroInternazionale("333 123 45 67")).toBe("393331234567");
    expect(numeroInternazionale("081.759.4411")).toBe("390817594411");
  });

  it("di più numeri prende il primo", () => {
    expect(numeroInternazionale("333 1234567 / 081 7594411")).toBe("393331234567");
    expect(numeroInternazionale("3331234567 e 0817594411")).toBe("393331234567");
  });

  it("torna null quando non c'è un numero da leggere", () => {
    expect(numeroInternazionale(null)).toBeNull();
    expect(numeroInternazionale("")).toBeNull();
    expect(numeroInternazionale("da richiedere")).toBeNull();
    expect(numeroInternazionale("12")).toBeNull();
  });

  it("non confonde il prefisso 39 con un numero che comincia per 39", () => {
    // 391… scritto senza + è un cellulare italiano: il 39 va aggiunto
    expect(numeroLeggibile(numeroInternazionale("+39 391 1234567")!)).toBe("+39 3911234567");
  });
});

describe("testoWhatsApp", () => {
  const azienda = { denominazione: "Prova Scene S.r.l.s." };
  const doc = { tipo: "preventivo" as const, numero: 345, anno: 2026, serie: null, data_documento: "2026-12-11", oggetto: "Fondale dipinto" };

  it("scrive riferimento, link e oggetto", () => {
    const t = testoWhatsApp(doc, azienda, "https://esempio/file.pdf");
    expect(t).toContain("il preventivo n. 345/2026 del 11/12/2026");
    expect(t).toContain("https://esempio/file.pdf");
    expect(t).toContain("Oggetto: Fondale dipinto");
    expect(t).toContain("Prova Scene S.r.l.s.");
  });

  it("usa l'articolo giusto per la conferma d'ordine", () => {
    expect(testoWhatsApp({ ...doc, tipo: "ordine" }, azienda, "x")).toContain("la conferma d'ordine n. 345/2026");
  });

  it("sta in piedi anche senza numero, data e oggetto", () => {
    const t = testoWhatsApp({ tipo: "preventivo", numero: null, anno: null, serie: null }, azienda, "x");
    expect(t).toContain("il preventivo si scarica da qui");
    expect(t).not.toContain("n. bozza");
    expect(t).not.toContain("undefined");
  });
});

describe("linkWhatsApp", () => {
  const messaggio = "Riga uno\nhttps://x/y.pdf?a=1&b=2";

  it("apre l'applicazione col numero e il messaggio interi", () => {
    const url = new URL(linkWhatsApp("393331234567", messaggio));
    expect(url.protocol).toBe("whatsapp:");
    expect(url.searchParams.get("phone")).toBe("393331234567");
    expect(url.searchParams.get("text")).toBe(messaggio);
  });

  it("apre WhatsApp Web quando si chiede il web", () => {
    const url = new URL(linkWhatsApp("393331234567", messaggio, "web"));
    expect(url.host).toBe("web.whatsapp.com");
    expect(url.searchParams.get("text")).toBe(messaggio);
  });

  it("non passa da api.whatsapp.com, che si rifiuta di aprirsi dall'anteprima", () => {
    expect(linkWhatsApp("393331234567", messaggio)).not.toContain("wa.me");
    expect(linkWhatsApp("393331234567", messaggio, "web")).not.toContain("api.whatsapp.com");
  });
});

describe("percorsoPdf", () => {
  it("divide per anno e non sovrascrive", () => {
    const p = percorsoPdf("Preventivo 345-2026.pdf", new Date("2026-12-11T10:00:00Z"));
    expect(p.startsWith("2026/")).toBe(true);
    expect(p.endsWith("_Preventivo_345-2026.pdf")).toBe(true);
    expect(p).not.toContain(" ");
  });
});

describe("cronologia degli invii su WhatsApp", () => {
  it("un collegamento usato per aprire la chat non compare due volte, uno mai usato resta «preparato»", async () => {
    const { cronologiaWhatsApp } = await import("./whatsapp");
    expect(cronologiaWhatsApp(
      [
        { creato_il: "2026-12-18T10:05:00Z", numero: "393331234567", canale: "app", link_codice: "abc" },
        { creato_il: "2026-12-18T10:07:00Z", numero: "393331234567", canale: "web", link_codice: "abc" },
      ],
      [{ creato_il: "2026-12-18T10:04:00Z", codice: "abc" }, { creato_il: "2026-12-17T09:00:00Z", codice: "vecchio" }],
    )).toEqual([
      { quando: "2026-12-18T10:07:00Z", numero: "393331234567", stato: "aperto", canale: "web" },
      { quando: "2026-12-18T10:05:00Z", numero: "393331234567", stato: "aperto", canale: "app" },
      { quando: "2026-12-17T09:00:00Z", numero: null, stato: "preparato", canale: null },
    ]);
  });

  it("legge il codice dal collegamento del sito", async () => {
    const { codiceDelCollegamento } = await import("./whatsapp");
    expect(codiceDelCollegamento("https://flow.tecnofra.it/d/Ab3_x-9")).toBe("Ab3_x-9");
    expect(codiceDelCollegamento(null)).toBeNull();
    expect(codiceDelCollegamento("https://flow.tecnofra.it/gestionale")).toBeNull();
  });
});
