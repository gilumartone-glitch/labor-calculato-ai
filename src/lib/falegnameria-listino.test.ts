import { describe, expect, it } from "vitest";
import { filtraVarianti, costoVoceListino, materialeDaListino, nomeVoceListino, puliziaRicerca } from "./falegnameria-listino";
import type { Variante } from "./gestionale/types";

const variante = (p: Partial<Variante>): Variante => ({
  id: "v1", articolo_id: "a1", codice: "MDF-19", colore: null, ignifugo: false, classe_reazione: null,
  certificato_rif: null, altezza_cm: null, peso_gm2: null, spessore_mm: null, finitura: null,
  formato_larghezza_mm: null, formato_altezza_mm: null, costo_um: null, prezzo_um: null,
  inventory_item_id: null, note: null, archiviato_il: null, ...p,
});

describe("materiali di Falegnameria dal listino del Gestionale", () => {
  it("usa il costo d'acquisto e, se manca, il prezzo di listino", () => {
    expect(costoVoceListino(variante({ costo_um: 12, prezzo_um: 20 }))).toEqual({ valore: 12, origine: "costo" });
    expect(costoVoceListino(variante({ prezzo_um: 20 }))).toEqual({ valore: 20, origine: "prezzo" });
    expect(costoVoceListino(variante({}))).toEqual({ valore: 0, origine: "nessuno" });
  });

  it("compone il nome con colore, spessore e formato", () => {
    const v = variante({ colore: "Bianco", spessore_mm: 19, formato_larghezza_mm: 2800, formato_altezza_mm: 2070 });
    expect(nomeVoceListino({ nome: "MDF", codice: "MDF" }, v)).toBe("MDF · Bianco · 19 mm · 2800×2070 mm");
  });

  it("crea una riga nel settore scelto senza toccare il listino", () => {
    const riga = materialeDaListino({ nome: "Plexiglass", codice: "PLX", um: "m2" }, variante({ id: "v9", codice: "PLX-3", costo_um: 35 }), "plastica");
    expect(riga).toEqual({
      custom: { name: "Plexiglass", unit: "m²", category: "plastica", listinoVarianteId: "v9", listinoCodice: "PLX-3" },
      unitCost: 35,
    });
  });

  it("nella sezione libera la riga conta come materia prima", () => {
    const riga = materialeDaListino({ nome: "Vernice", codice: "VRN", um: "pz" }, variante({ prezzo_um: 18 }), "legno", true);
    expect(riga.custom).toMatchObject({ category: "legno", libera: true });
    expect(riga.unitCost).toBe(18);
  });

  it("toglie dalla ricerca i caratteri del filtro", () => {
    expect(puliziaRicerca("  mdf, (19)%  ")).toBe("mdf 19");
  });

  it("cerca anche nelle misure della variante", () => {
    const a = [{ id: "a1", codice: "MDF", nome: "MDF grezzo", categoria: "altro", um: "pz", note: null, reparti: [], archiviato_il: null }] as never;
    const vv = [variante({ id: "v19", spessore_mm: 19 }), variante({ id: "v10", codice: "MDF-10", spessore_mm: 10 })];
    expect(filtraVarianti(a, vv, "mdf 19").map((v) => v.id)).toEqual(["v19"]);
    expect(filtraVarianti(a, vv, "").length).toBe(2);
  });
});
