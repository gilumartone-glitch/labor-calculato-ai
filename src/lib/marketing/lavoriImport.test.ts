import { describe, expect, it } from "vitest";
import { CATEGORIE_LAVORI, slugify } from "./lavori";
import { GALLERIA_ENVIRA, tipoDaNome } from "./lavoriImport";

describe("galleria da importare", () => {
  it("ha spettacoli unici, categorie valide e almeno una foto", () => {
    const slug = GALLERIA_ENVIRA.map((v) => slugify(v.spettacolo));
    expect(new Set(slug).size).toBe(slug.length);
    GALLERIA_ENVIRA.forEach((v) => {
      expect(CATEGORIE_LAVORI).toContain(v.categoria);
      expect(v.foto.length).toBeGreaterThan(0);
      v.foto.forEach((f) => expect(f).toMatch(/^2025\/06\/[\w\-.]+\.(webp|png)$/));
    });
  });
  it("ricava il tipo dall'estensione", () => {
    expect(tipoDaNome("a.png")).toBe("image/png");
    expect(tipoDaNome("a.WEBP")).toBe("image/webp");
    expect(tipoDaNome("a.jpg")).toBe("image/jpeg");
  });
});
