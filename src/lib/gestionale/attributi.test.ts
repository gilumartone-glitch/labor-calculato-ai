import { describe, expect, it } from "vitest";
import { attributiPer, codiceArticolo, codiceDaNome, codiceVariante, controllaAttributo, descriviExtra, pulisciValori, trovaArticolo, trovaVariante, type Attributo } from "./attributi";
import type { Articolo, Variante } from "./types";

const att = (codice: string, extra: Partial<Attributo> = {}): Attributo => ({ id: codice, codice, nome: codice, tipo: "testo", unita: null, valori: [], categorie: [], ordine: 0, archiviato_il: null, ...extra });
const va = (id: string, extra: Partial<Variante> = {}) => ({ id, articolo_id: "A", codice: id, colore: null, ignifugo: false, altezza_cm: null, peso_gm2: null, spessore_mm: null, finitura: null, formato_larghezza_mm: null, formato_altezza_mm: null, attributi: {}, archiviato_il: null, ...extra }) as Variante;
const base = { colore: null, ignifugo: false, altezza_cm: null, peso_gm2: null, spessore_mm: null, finitura: null, formato_larghezza_mm: null, formato_altezza_mm: null };

describe("attributi: definizione", () => {
  it("ricava la chiave dal nome e non la ripete", () => {
    expect(codiceDaNome("Tipo di orlo")).toBe("tipo_di_orlo");
    expect(codiceDaNome("Larghezza utile (cm)")).toBe("larghezza_utile_cm");
    expect(codiceDaNome("3D")).toBe("a_3d");
    expect(codiceDaNome("Orlo", ["orlo", "orlo_2"])).toBe("orlo_3");
  });
  it("rifiuta i nomi vuoti, i doppioni e quelli degli attributi di base", () => {
    const b = { nome: "", tipo: "testo" as const, unita: "", valori: [], categorie: [] };
    expect(controllaAttributo(b, [])).toHaveLength(1);
    expect(controllaAttributo({ ...b, nome: " colore " }, [])[0]).toContain("di base");
    expect(controllaAttributo({ ...b, nome: "Orlo" }, [{ id: "1", nome: "orlo", archiviato_il: null }])).toHaveLength(1);
    expect(controllaAttributo({ ...b, nome: "Orlo" }, [{ id: "1", nome: "orlo", archiviato_il: null }], "1")).toEqual([]);
    expect(controllaAttributo({ ...b, nome: "Orlo" }, [{ id: "1", nome: "orlo", archiviato_il: "2026-01-01" }])).toEqual([]);
  });
  it("un elenco vuole almeno due valori diversi", () => {
    const b = { nome: "Orlo", tipo: "lista" as const, unita: "", categorie: [] };
    expect(controllaAttributo({ ...b, valori: ["semplice"] }, [])).toHaveLength(1);
    expect(controllaAttributo({ ...b, valori: ["Semplice", "semplice "] }, [])).toHaveLength(1);
    expect(controllaAttributo({ ...b, valori: ["semplice", "doppio"] }, [])).toEqual([]);
  });
  it("propone solo quelli della categoria, non archiviati, in ordine", () => {
    const tutti = [att("b", { ordine: 2 }), att("a", { ordine: 1, categorie: ["tessuto"] }), att("c", { categorie: ["pannello"] }), att("z", { archiviato_il: "2026-01-01" })];
    expect(attributiPer(tutti, "tessuto").map((a) => a.codice)).toEqual(["a", "b"]);
    expect(attributiPer(tutti, "pannello").map((a) => a.codice)).toEqual(["c", "b"]);
  });
});

describe("attributi: valori e varianti", () => {
  const defs = [att("orlo", { tipo: "lista", valori: ["Semplice", "Doppio"] }), att("larghezza", { tipo: "numero", unita: "cm", nome: "Larghezza" }), att("lavabile", { tipo: "si_no", nome: "Lavabile" }), att("nota", { nome: "Nota" })];
  it("ripulisce i valori: numeri veri, liste col valore dell'elenco, vuoti e «no» fuori", () => {
    expect(pulisciValori({ orlo: " doppio ", larghezza: "320,5", lavabile: true, nota: "  ", altro: "x" }, defs)).toEqual({ orlo: "Doppio", larghezza: 320.5, lavabile: true });
    expect(pulisciValori({ larghezza: "0", lavabile: false, orlo: "" }, defs)).toEqual({});
  });
  it("stessi attributi = stessa variante; uno diverso = variante nuova", () => {
    const varianti = [va("v1", { colore: "Rosso" }), va("v2", { colore: "Verde" }), va("v3", { colore: "Rosso", altezza_cm: 320 }), va("v4", { colore: "Rosso", attributi: { orlo: "Doppio" } }), va("x", { articolo_id: "B", colore: "Rosso" })];
    expect(trovaVariante(varianti, "A", { ...base, colore: "rosso " }, {})?.id).toBe("v1");
    expect(trovaVariante(varianti, "A", { ...base, colore: "verde" }, {})?.id).toBe("v2");
    expect(trovaVariante(varianti, "A", { ...base, colore: "Rosso", altezza_cm: 320 }, {})?.id).toBe("v3");
    expect(trovaVariante(varianti, "A", { ...base, colore: "Rosso", altezza_cm: 420 }, {})).toBeNull();
    expect(trovaVariante(varianti, "A", { ...base, colore: "Rosso" }, { orlo: "doppio" })?.id).toBe("v4");
    expect(trovaVariante(varianti, "A", { ...base, colore: "Rosso" }, { orlo: "Semplice" })).toBeNull();
    expect(trovaVariante(varianti, "A", { ...base, colore: "Blu" }, {})).toBeNull();
  });
  it("riconosce il prodotto dal nome e inventa i codici senza ripeterli", () => {
    const articoli = [{ id: "A", codice: "TELOGIGI", nome: "Telo Gigi", archiviato_il: null }, { id: "Z", codice: "OLD", nome: "Vecchio", archiviato_il: "2026-01-01" }] as Articolo[];
    expect(trovaArticolo(articoli, "  telo  gigi")?.id).toBe("A");
    expect(trovaArticolo(articoli, "vecchio")).toBeNull();
    expect(codiceArticolo("Telo gigi", ["telogigi"])).toBe("TELOGIGI2");
    expect(codiceArticolo("Velluto ignifugo pesante", [])).toBe("VELLUTOIGN");
    expect(codiceVariante("gigi", ["GIGI-01", "gigi-02"])).toBe("GIGI-03");
  });
  it("li descrive a parole, nell'ordine deciso", () => {
    expect(descriviExtra({ lavabile: true, larghezza: 320.5, orlo: "Doppio", sconosciuto: "x" }, defs.map((d, i) => ({ ...d, ordine: i })))).toEqual(["orlo: Doppio", "Larghezza: 320,5 cm", "Lavabile", "sconosciuto: x"]);
    expect(descriviExtra(undefined, defs)).toEqual([]);
  });
});
