import { describe, expect, it } from "vitest";
import {
  cercaVociMagazzino, nomeReparto, perReparto, riepilogo, uniscoMagazzino, type GiacenzaOfficina,
} from "./magazzino-unico";
import type { Articolo, Variante } from "./types";

const art = (p: Partial<Articolo> = {}): Articolo => ({
  id: "a1", codice: "VEL", nome: "Velluto", categoria: "tessuto", um: "m",
  note: null, reparti: ["tessuti"], archiviato_il: null, ...p,
});
const vr = (p: Partial<Variante> = {}): Variante => ({
  id: "v1", articolo_id: "a1", codice: "NERO", colore: "Nero", ignifugo: false, classe_reazione: null,
  certificato_rif: null, altezza_cm: null, peso_gm2: null, spessore_mm: null, finitura: null,
  formato_larghezza_mm: null, formato_altezza_mm: null, costo_um: 4, prezzo_um: 10,
  inventory_item_id: null, note: null, archiviato_il: null, ...p,
});
const off = (p: Partial<GiacenzaOfficina> = {}): GiacenzaOfficina => ({
  id: "i1", code: "NERO", nome: "Velluto", um: "m", reparto: "tappezzeria",
  material_name: "Velluto", material_color: "Nero", qty_intera: 7, qty_sfrido: 2,
  posizione: "Scaffale A", soglia_minima: 5, ...p,
});

describe("uniscoMagazzino", () => {
  it("fa una riga sola di una variante collegata, con la giacenza del Gestionale", () => {
    const voci = uniscoMagazzino([art()], [vr({ inventory_item_id: "i1" })], new Map([["v1", 12]]), [off()]);
    expect(voci).toHaveLength(1);
    expect(voci[0]).toMatchObject({
      origine: "collegata", codice: "VEL/NERO", nome: "Velluto · Nero",
      giacenza: 12, giacenzaDa: "gestionale", sfrido: 2, posizione: "Scaffale A", sogliaMinima: 5,
      costoUm: 4, valore: 48, varianteId: "v1", officinaId: "i1",
    });
  });

  it("unisce i reparti delle due parti", () => {
    const voci = uniscoMagazzino([art({ reparti: ["tessuti", "danza"] })], [vr({ inventory_item_id: "i1" })], new Map(), [off()]);
    expect(voci[0].reparti).toEqual(["tessuti", "danza", "tappezzeria"]);
  });

  it("tiene le voci del solo Gestionale, con giacenza zero se non si è mai mossa", () => {
    const voci = uniscoMagazzino([art()], [vr()], new Map(), []);
    expect(voci[0]).toMatchObject({ origine: "gestionale", giacenza: 0, sfrido: 0, officinaId: null });
  });

  it("tiene le voci della sola officina, e dice che la giacenza non è contabile", () => {
    const voci = uniscoMagazzino([], [], new Map(), [off({ id: "i9", code: "SOLO" })]);
    expect(voci[0]).toMatchObject({ origine: "officina", codice: "SOLO", giacenza: 7, giacenzaDa: "officina", valore: null });
  });

  it("non conta due volte un articolo d'officina già collegato", () => {
    const voci = uniscoMagazzino([art()], [vr({ inventory_item_id: "i1" })], new Map([["v1", 3]]), [off(), off({ id: "i2", code: "ALTRO" })]);
    expect(voci).toHaveLength(2);
    expect(voci.filter((v) => v.officinaId === "i1")).toHaveLength(1);
  });

  it("lascia fuori le varianti archiviate", () => {
    expect(uniscoMagazzino([art()], [vr({ archiviato_il: "2026-01-01" })], new Map(), [])).toHaveLength(0);
  });

  it("senza costo non inventa il valore", () => {
    const voci = uniscoMagazzino([art()], [vr({ costo_um: null })], new Map([["v1", 5]]), []);
    expect(voci[0].valore).toBeNull();
    expect(voci[0].costoUm).toBeNull();
  });

  it("tiene la giacenza in negativo, che è un'informazione", () => {
    const voci = uniscoMagazzino([art()], [vr()], new Map([["v1", -3]]), []);
    expect(voci[0].giacenza).toBe(-3);
    expect(voci[0].valore).toBe(-12);
  });
});

describe("perReparto", () => {
  const voci = uniscoMagazzino(
    [art({ id: "a1", reparti: ["tessuti"] }), art({ id: "a2", codice: "PVC", nome: "PVC", reparti: ["pavimenti", "danza"] }), art({ id: "a3", codice: "ORF", nome: "Orfano", reparti: [] })],
    [vr({ id: "v1", articolo_id: "a1" }), vr({ id: "v2", articolo_id: "a2", colore: null }), vr({ id: "v3", articolo_id: "a3", colore: null })],
    new Map(),
    [],
  );

  it("divide per tutti i reparti, di vendita e di officina", () => {
    const g = perReparto(voci);
    expect(g.map((x) => x.chiave)).toEqual(["danza", "pavimenti", "ignifugo", "stampa", "tessuti", "nastri", "tappezzeria", "falegnameria", "senza"]);
  });

  it("«stampa» è una scheda sola, anche se è reparto di vendita e di officina", () => {
    const chiavi = perReparto(voci).map((x) => x.chiave);
    expect(chiavi.filter((c) => c === "stampa")).toHaveLength(1);
    expect(new Set(chiavi).size).toBe(chiavi.length);
  });

  it("una voce in più reparti compare in ognuno", () => {
    const g = perReparto(voci);
    expect(g.find((x) => x.chiave === "pavimenti")!.voci).toHaveLength(1);
    expect(g.find((x) => x.chiave === "danza")!.voci).toHaveLength(1);
  });

  it("chi non ha reparti finisce fra i senza reparto", () => {
    const senza = perReparto(voci).find((x) => x.chiave === "senza")!;
    expect(senza.voci.map((v) => v.nome)).toEqual(["Orfano"]);
  });

  it("si possono nascondere i reparti vuoti", () => {
    expect(perReparto(voci, false).every((g) => g.voci.length > 0)).toBe(true);
  });

  it("senza voci spaiate non c'è il gruppo «senza reparto»", () => {
    const soli = uniscoMagazzino([art()], [vr()], new Map(), []);
    expect(perReparto(soli).some((g) => g.chiave === "senza")).toBe(false);
  });
});

describe("riepilogo", () => {
  it("conta origini, soglie, negativi e valore", () => {
    const voci = uniscoMagazzino(
      [art()],
      [vr({ id: "v1", inventory_item_id: "i1" }), vr({ id: "v2", codice: "ROSSO", colore: "Rosso" })],
      new Map([["v1", 2], ["v2", -1]]),
      [off(), off({ id: "i9", code: "SOLO", reparto: null })],
    );
    const r = riepilogo(voci);
    expect(r).toMatchObject({ voci: 3, collegate: 1, soloGestionale: 1, soloOfficina: 1, senzaReparto: 1, inNegativo: 1 });
    expect(r.sottoSoglia).toBe(1); // la collegata ha 2 contro soglia 5
    expect(r.valore).toBe(4); // 2×4 della prima, −1×4 della seconda, la terza senza costo
  });
});

describe("cercaVociMagazzino e nomeReparto", () => {
  const voci = uniscoMagazzino([art()], [vr({ inventory_item_id: "i1" })], new Map(), [off()]);

  it("cerca per nome, codice e posizione", () => {
    expect(cercaVociMagazzino(voci, "velluto")).toHaveLength(1);
    expect(cercaVociMagazzino(voci, "scaffale")).toHaveLength(1);
    expect(cercaVociMagazzino(voci, "nero velluto")).toHaveLength(1);
    expect(cercaVociMagazzino(voci, "rosso")).toHaveLength(0);
    expect(cercaVociMagazzino(voci, "  ")).toHaveLength(1);
  });

  it("i reparti hanno un nome leggibile", () => {
    expect(nomeReparto("pavimenti")).toBe("Pavimentazioni");
    expect(nomeReparto("tappezzeria")).toBe("Tappezzeria");
    expect(nomeReparto("altro")).toBe("altro");
  });
});
