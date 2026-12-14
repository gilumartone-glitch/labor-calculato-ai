import { describe, expect, it } from "vitest";
import { costruisciPonte, etichettaVariante, normalizza, riassuntoPonte, type ArticoloOfficina } from "./ponte-magazzino";
import type { Articolo, Variante } from "./types";

const art = (p: Partial<Articolo> = {}): Articolo => ({
  id: "a1", codice: "VEL", nome: "Velluto", categoria: "tessuto", um: "m",
  note: null, reparti: [], archiviato_il: null, ...p,
});
const vr = (p: Partial<Variante> = {}): Variante => ({
  id: "v1", articolo_id: "a1", codice: "NERO", colore: "Nero", ignifugo: false, classe_reazione: null,
  certificato_rif: null, altezza_cm: null, peso_gm2: null, spessore_mm: null, finitura: null,
  formato_larghezza_mm: null, formato_altezza_mm: null, costo_um: null, prezzo_um: null,
  inventory_item_id: null, note: null, archiviato_il: null, ...p,
});
const off = (p: Partial<ArticoloOfficina> = {}): ArticoloOfficina => ({
  id: "i1", code: "NERO", nome: "Velluto", um: "m", material_name: "Velluto", material_color: "Nero", ...p,
});

describe("normalizza", () => {
  it("ignora accenti, maiuscole e segni", () => {
    expect(normalizza("Velluto Però-NERO")).toBe("velluto pero nero");
    expect(normalizza(null)).toBe("");
  });
});

describe("costruisciPonte", () => {
  it("tiene da parte quelle già collegate", () => {
    const p = costruisciPonte([art()], [vr({ inventory_item_id: "i1" })], [off()]);
    expect(p.gia).toEqual([{ varianteId: "v1", articoloOfficinaId: "i1" }]);
    expect(p.proposte).toHaveLength(0);
    expect(p.soloOfficina).toHaveLength(0);
  });

  it("propone per codice uguale", () => {
    const p = costruisciPonte([art()], [vr()], [off({ material_name: "Tutt'altro", material_color: null })]);
    expect(p.proposte).toEqual([expect.objectContaining({ varianteId: "v1", articoloOfficinaId: "i1", motivo: "codice" })]);
  });

  it("propone per nome e colore quando il codice non torna", () => {
    const p = costruisciPonte([art()], [vr()], [off({ code: "XYZ" })]);
    expect(p.proposte[0]).toMatchObject({ motivo: "nome e colore" });
  });

  it("il nome da solo non basta: senza colore non si accosta", () => {
    const p = costruisciPonte([art()], [vr({ colore: null })], [off({ code: "XYZ", material_color: null })]);
    expect(p.proposte).toHaveLength(0);
    expect(p.soloGestionale).toHaveLength(1);
    expect(p.soloOfficina).toHaveLength(1);
  });

  it("riconosce il codice composto articolo+variante", () => {
    const p = costruisciPonte([art()], [vr({ codice: "01" })], [off({ code: "VEL01", material_name: null, material_color: null })]);
    expect(p.proposte[0]).toMatchObject({ motivo: "codice" });
  });

  it("un articolo d'officina conteso da due varianti non si assegna a nessuna", () => {
    const p = costruisciPonte(
      [art()],
      [vr({ id: "v1" }), vr({ id: "v2", codice: "NERO2", colore: "Nero" })],
      [off({ code: "ALTRO" })],
    );
    expect(p.proposte).toHaveLength(0);
    expect(p.soloGestionale.map((x) => x.varianteId).sort()).toEqual(["v1", "v2"]);
    expect(p.soloOfficina).toHaveLength(1);
  });

  it("il codice vince sul nome quando ci sono tutti e due", () => {
    const p = costruisciPonte(
      [art()],
      [vr()],
      [off({ id: "i1", code: "NERO", material_name: null, material_color: null }), off({ id: "i2", code: "XYZ" })],
    );
    expect(p.proposte).toEqual([expect.objectContaining({ articoloOfficinaId: "i1", motivo: "codice" })]);
    expect(p.soloOfficina.map((x) => x.articoloOfficinaId)).toEqual(["i2"]);
  });

  it("le varianti archiviate restano fuori", () => {
    const p = costruisciPonte([art()], [vr({ archiviato_il: "2026-01-01" })], [off()]);
    expect(p.proposte).toHaveLength(0);
    expect(p.soloGestionale).toHaveLength(0);
    expect(p.soloOfficina).toHaveLength(1);
  });

  it("un articolo d'officina già preso da un legame non si ripropone", () => {
    const p = costruisciPonte(
      [art()],
      [vr({ id: "v1", inventory_item_id: "i1" }), vr({ id: "v2", codice: "NERO" })],
      [off({ id: "i1" })],
    );
    expect(p.proposte).toHaveLength(0);
    expect(p.soloGestionale.map((x) => x.varianteId)).toEqual(["v2"]);
  });

  it("elenca quello che resta spaiato da tutte e due le parti", () => {
    const p = costruisciPonte([art()], [vr({ codice: "SOLO", colore: "Unico" })], [off({ id: "i9", code: "ALTRO", material_name: "Altro", material_color: "Verde" })]);
    expect(p.soloGestionale[0]).toMatchObject({ varianteId: "v1", codice: "SOLO" });
    expect(p.soloOfficina[0]).toMatchObject({ articoloOfficinaId: "i9", codice: "ALTRO" });
  });
});

describe("etichette e riassunto", () => {
  it("l'etichetta della variante si legge", () => {
    expect(etichettaVariante(art(), vr())).toBe("Velluto · Nero · NERO");
  });

  it("il riassunto dice tutto in una riga", () => {
    const p = costruisciPonte(
      [art()],
      [vr({ id: "v1", inventory_item_id: "ix" }), vr({ id: "v2", codice: "NERO" }), vr({ id: "v3", codice: "SOLO", colore: "Unico" })],
      [off(), off({ id: "i9", code: "ALTRO", material_name: "Altro", material_color: "Verde" })],
    );
    expect(riassuntoPonte(p)).toBe("1 già collegate · 1 da collegare · 1 solo nel Gestionale · 1 solo in officina");
  });
});
