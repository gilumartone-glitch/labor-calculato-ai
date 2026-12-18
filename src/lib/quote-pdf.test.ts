vi.mock("@/lib/gestionale/font-pdf", () => ({ FONT_PDF: "helvetica", preparaFontPdf: async () => {} }));
import { beforeEach, expect, it, vi } from "vitest";
import type jsPDF from "jspdf";
import { AZIENDA_VUOTA } from "@/lib/gestionale/fattura-pa";
import { generateQuotePdf, type QuoteInput } from "./quote-pdf";

const saved = vi.hoisted(() => ({ document: undefined as jsPDF | undefined }));

vi.mock("jspdf", async (importOriginal) => {
  const actual = await importOriginal<typeof import("jspdf")>();
  return {
    ...actual,
    default: function (options: ConstructorParameters<typeof actual.default>[0]) {
      const doc = new actual.default(options);
      function save(filename: string, options: { returnPromise: true }): Promise<void>;
      function save(filename?: string): jsPDF;
      function save(_filename?: string, options?: { returnPromise: true }): jsPDF | Promise<void> {
        saved.document = doc;
        return options?.returnPromise ? Promise.resolve() : doc;
      }
      doc.save = save;
      return doc;
    },
  };
});

vi.mock("@/lib/gestionale/azienda", () => ({
  leggiAzienda: () => Promise.resolve({ ...AZIENDA_VUOTA, denominazione: "Tecnofra srls", partita_iva: "08614201211" }),
  logoAzienda: () => Promise.resolve(null),
}));
vi.mock("@/lib/gestionale/documenti", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/gestionale/documenti")>()),
  elencoAliquote: () => Promise.resolve([{ id: "a22", codice: "22", descrizione: "IVA 22%", percentuale: 22, natura: null }]),
}));

beforeEach(() => { saved.document = undefined; });

const input: QuoteInput = {
  jobName: "Verifica importi",
  quantity: 2,
  margin: 30,
  vat: 22,
  applyVat: true,
  departments: [{
    key: "tappezzeria",
    label: "Tappezzeria",
    totals: { materials: 0, operations: 100, perimeters: 0, pieces: 0, transports: 20, total: 120 },
    state: { materials: [], operations: [], perimeters: [], pieces: [], transports: [] },
  }],
};

it.each(["cliente", "interno"] as const)("preserves net, VAT and total in the %s PDF", async (mode) => {
  await generateQuotePdf(input, mode);
  const pdf = saved.document?.output();
  // Nessun margine aggiuntivo: 120; IVA 26,40; totale 146,40.
  expect(pdf).toContain("120,00");
  expect(pdf).toContain("26,40");
  expect(pdf).toContain("146,40");
});

it("states the amount per piece: net in the customer quote, VAT included in the internal sheet", async () => {
  await generateQuotePdf(input, "cliente");
  expect(saved.document?.output()).toContain("60,00");
  await generateQuotePdf(input, "interno");
  expect(saved.document?.output()).toContain("73,20");
});

it("prints the company name in the header of both", async () => {
  for (const mode of ["cliente", "interno"] as const) {
    await generateQuotePdf(input, mode);
    expect(saved.document?.output()).toContain("Tecnofra srls");
  }
});

it.each(["cliente", "interno"] as const)("scrive tipo e prodotto in maiuscolo nel PDF %s senza cambiare il pezzo", async (mode) => {
  const copia = structuredClone(input);
  copia.departments[0].totals = { materials: 0, operations: 0, perimeters: 0, pieces: 100, transports: 20, total: 120 };
  const pezzo = { id: "p", confectionType: "Sipario" as const, productName: "Velluto", width: 450, height: 320, dimUnit: "cm" as const, quantity: 1, perimeters: [] };
  copia.departments[0].state!.pieces = [pezzo as never];
  await generateQuotePdf(copia, mode);
  const pdf = saved.document?.output();
  expect(pdf).toContain("SIPARIO VELLUTO");
  expect(pdf).not.toContain("Sipario Velluto");
  expect(pdf).toContain("120,00");
  expect(pezzo.productName).toBe("Velluto");
  expect(pezzo.confectionType).toBe("Sipario");
});
