import { beforeEach, expect, it, vi } from "vitest";
import type jsPDF from "jspdf";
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

it.each(["cliente", "interno"] as const)("preserves net, VAT, total and unit amount in the %s PDF", (mode) => {
  generateQuotePdf(input, mode);
  const pdf = saved.document?.output();
  // 100 × 1.30 + 20 = 150; VAT = 33; total = 183; each = 91.50.
  expect(pdf).toContain("150,00");
  expect(pdf).toContain("33,00");
  expect(pdf).toContain("183,00");
  expect(pdf).toContain("91,50");
});