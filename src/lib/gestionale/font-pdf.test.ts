import { afterEach, expect, it, vi } from "vitest";
import type jsPDF from "jspdf";

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
const documento = () => ({ addFileToVFS: vi.fn(), addFont: vi.fn(), setFont: vi.fn() });

it("downloads the two heavy faces once and registers every PDF style with a bold face", async () => {
  const fetchFont = vi.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => new Uint8Array([0, 1, 2]).buffer });
  vi.stubGlobal("fetch", fetchFont);
  const { preparaFontPdf } = await import("./font-pdf");
  const primo = documento(), secondo = documento();
  await Promise.all([preparaFontPdf(primo as unknown as jsPDF), preparaFontPdf(secondo as unknown as jsPDF)]);
  expect(fetchFont).toHaveBeenCalledTimes(2);
  for (const pdf of [primo, secondo]) {
    expect(pdf.addFileToVFS).toHaveBeenCalledTimes(2);
    expect(pdf.addFont.mock.calls.map((c) => c[0])).toEqual([
      "Ubuntu-Bold.ttf", "Ubuntu-Bold.ttf", "Ubuntu-BoldItalic.ttf", "Ubuntu-BoldItalic.ttf",
    ]);
    expect(pdf.addFont.mock.calls.map((c) => c.slice(1))).toEqual([
      ["Ubuntu", "normal"], ["Ubuntu", "bold"], ["Ubuntu", "italic"], ["Ubuntu", "bolditalic"],
    ]);
    expect(pdf.setFont).toHaveBeenCalledWith("Ubuntu", "normal");
  }
});

it("does not silently substitute a font after a failed download and lets the next print retry", async () => {
  const fetchFont = vi.fn().mockResolvedValue({ ok: false });
  vi.stubGlobal("fetch", fetchFont);
  const { preparaFontPdf } = await import("./font-pdf");
  const pdf = documento();
  await expect(preparaFontPdf(pdf as unknown as jsPDF)).rejects.toThrow(/Ubuntu/);
  expect(pdf.addFont).not.toHaveBeenCalled();
  fetchFont.mockResolvedValue({ ok: true, arrayBuffer: async () => new Uint8Array([0, 1, 2]).buffer });
  await preparaFontPdf(pdf as unknown as jsPDF);
  expect(fetchFont).toHaveBeenCalledTimes(4);
  expect(pdf.addFont).toHaveBeenCalledTimes(4);
});
