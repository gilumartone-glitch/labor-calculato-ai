import { describe, expect, it } from "vitest";
import { workshopSalePrice } from "./workshop-shared";

describe("workshopSalePrice", () => {
  it("aggiunge il margine del reparto al costo di produzione", () => {
    expect(workshopSalePrice(1000, 30)).toBeCloseTo(1300);
  });
  it("senza margine il prezzo resta il costo", () => {
    expect(workshopSalePrice(40, 0)).toBe(40);
    expect(workshopSalePrice(40, undefined)).toBe(40);
  });
  it("trasferte e trasporti passano senza margine", () => {
    expect(workshopSalePrice(1000, 30, 400)).toBeCloseTo(1180);
  });
});
