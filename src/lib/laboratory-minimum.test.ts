import { describe, expect, it } from "vitest";
import type { Catalog, CatalogMaterial, PieceLine } from "@/components/calculator/types";
import { laboratoryMinimumByPiece } from "./laboratory-minimum";
import { pieceTotal } from "./piece";

const material = (id: string, thickness = "3", name = "PVC"): CatalogMaterial => ({
  id, name, thickness, weight: "", color: "", height: "200", heightUnit: "cm",
  composition: "", fireproof: "", unit: "mq", priceUnit: "mq", pricePiece: 10,
  priceCut: 10, format: "lastra", baseWidth: "200", dimUnit: "cm",
});
const catalog: Catalog = { materials: [material("a"), material("b", "5"), material("c", "3", "Forex")], operations: [], perimeterOps: [], perimeterPresets: [], printOps: [], importedAt: null, fileName: null };
const piece = (id: string, changes: Partial<PieceLine> = {}): PieceLine => ({
  id, productName: "PVC", thickness: "3", color: "", fireproof: "", matchedHeight: "200", matchedHeightUnit: "cm",
  catalogMaterialId: "a", variantId: "a", priceMode: "cut", materialQty: 0,
  width: 20, height: 50, dimUnit: "cm", quantity: 1, perimeters: [], noMargins: true, ...changes,
});
const total = (pieces: PieceLine[]) => {
  const extra = laboratoryMinimumByPiece(pieces, catalog, "dealer");
  return pieces.reduce((s, p) => s + pieceTotal(p, catalog, "dealer") + (extra.get(p.id) ?? 0), 0);
};
describe("Laboratory minimum per order/material/thickness", () => {
  it("bills one 0.1 m² piece at 0.5 m², without changing its dimensions", () => {
    const p = piece("one");
    expect(total([p])).toBeCloseTo(0.5 * 15);
    expect(p.width).toBe(20);
  });
  it("shares a single 0.5 m² minimum between rows, also across finished products", () => {
    const rows = [piece("one", { subProjectId: "first" }), piece("two", { subProjectId: "second" })];
    expect(total(rows)).toBeCloseTo(7.5);
    expect(laboratoryMinimumByPiece(rows, catalog, "dealer").get("one")).toBeCloseTo(2.25);
  });
  it("counts all copies and adds nothing at or above 0.5 m²", () => {
    expect(total([piece("one", { quantity: 5 })])).toBeCloseTo(7.5);
    expect(total([piece("one", { quantity: 6 })])).toBeCloseTo(9);
    expect(laboratoryMinimumByPiece([piece("one", { quantity: 5 })], catalog).get("one")).toBe(0);
  });
  it("applies separate 0.5 m² minima to different thicknesses", () => {
    expect(total([piece("one"), piece("two", { thickness: "5", variantId: "b" })])).toBeCloseTo(15);
  });
  it("applies separate 0.5 m² minima to different materials", () => {
    expect(total([piece("one"), piece("two", { productName: "Forex", variantId: "c" })])).toBeCloseTo(15);
  });
  it("does not bill missing dimensions or material already charged in the Laboratory again", () => {
    expect(laboratoryMinimumByPiece([piece("zero", { width: 0 }), piece("linked", { materialFromLab: true })], catalog).size).toBe(0);
  });
});