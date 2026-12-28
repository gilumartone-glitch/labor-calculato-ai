import { describe, expect, it } from "vitest";
import { cercaVoci, conReparto, contaPerReparto, varantiDaCambiare, voceDi, vociDelReparto } from "./listino-reparti";
import type { Articolo, Variante } from "./types";

const art = (p: Partial<Articolo> = {}): Articolo => ({
  id: "a1", codice: "PVC01", nome: "PVC scenico", categoria: "altro", um: "m2",
  note: null, reparti: ["pavimenti"], archiviato_il: null, ...p,
});
const vr = (p: Partial<Variante> = {}): Variante => ({
  id: "v1", articolo_id: "a1", codice: "V1", colore: "Nero", ignifugo: false, classe_reazione: null,
  certificato_rif: null, altezza_cm: 200, peso_gm2: null, spessore_mm: 2, finitura: null,
  formato_larghezza_mm: null, formato_altezza_mm: null, costo_um: null, prezzo_um: 12,
  inventory_item_id: null, note: null, archiviato_il: null, ...p,
});

describe("voceDi", () => {
  it("unisce articolo e variante in una riga sola", () => {
    const v = voceDi(art(), vr())!;
    expect(v).toMatchObject({ id: "v1", articoloId: "a1", codice: "PVC01", codiceVariante: "V1", nome: "PVC scenico · Nero", um: "m2", altezzaCm: 200, spessoreMm: 2, prezzoUm: 12 });
    expect(v.formatoMm).toBeNull();
  });

  it("porta il formato quando la variante ce l'ha", () => {
    const v = voceDi(art(), vr({ formato_larghezza_mm: 1000, formato_altezza_mm: 2000 }))!;
    expect(v.formatoMm).toEqual({ larghezza: 1000, altezza: 2000 });
  });

  it("senza colore il nome è quello dell'articolo", () => {
    expect(voceDi(art(), vr({ colore: null }))!.nome).toBe("PVC scenico");
  });

  it("i valori a zero o mancanti diventano null, non zero", () => {
    const v = voceDi(art(), vr({ prezzo_um: 0, spessore_mm: null, altezza_cm: 0 }))!;
    expect([v.prezzoUm, v.spessoreMm, v.altezzaCm]).toEqual([null, null, null]);
  });

  it("torna null se l'articolo non c'è", () => {
    expect(voceDi(undefined, vr())).toBeNull();
  });
});

describe("vociDelReparto", () => {
  const articoli = [
    art({ id: "a1", nome: "PVC scenico", reparti: ["pavimenti"] }),
    art({ id: "a2", codice: "VEL", nome: "Velluto", categoria: "tessuto", reparti: ["tessuti"] }),
    art({ id: "a3", codice: "MULTI", nome: "Moquette", reparti: ["pavimenti", "danza"] }),
    art({ id: "a4", codice: "ORF", nome: "Orfano", reparti: [] }),
  ];
  const varianti = [
    vr({ id: "v1", articolo_id: "a1" }),
    vr({ id: "v2", articolo_id: "a2", colore: "Rosso" }),
    vr({ id: "v3", articolo_id: "a3", colore: "Grigio" }),
    vr({ id: "v4", articolo_id: "a4" }),
    vr({ id: "v5", articolo_id: "sparito" }),
  ];

  it("dà a ogni reparto solo i suoi articoli", () => {
    expect(vociDelReparto(articoli, varianti, "pavimenti").map((v) => v.id)).toEqual(["v3", "v1"]);
    expect(vociDelReparto(articoli, varianti, "tessuti").map((v) => v.id)).toEqual(["v2"]);
  });

  it("un articolo in due reparti si vede in tutti e due", () => {
    expect(vociDelReparto(articoli, varianti, "danza").map((v) => v.id)).toEqual(["v3"]);
  });

  it("chi non ha reparti non compare da nessuna parte", () => {
    for (const r of ["pavimenti", "tessuti", "danza", "ignifugo", "stampa", "nastri"] as const) {
      expect(vociDelReparto(articoli, varianti, r).some((v) => v.articoloId === "a4")).toBe(false);
    }
  });

  it("scarta le varianti di articoli spariti e ordina per nome", () => {
    const v = vociDelReparto(articoli, varianti, "pavimenti");
    expect(v.some((x) => x.id === "v5")).toBe(false);
    expect(v.map((x) => x.nome)).toEqual(["Moquette · Grigio", "PVC scenico · Nero"]);
  });
});

describe("contaPerReparto", () => {
  it("conta ogni articolo in tutti i reparti a cui è assegnato", () => {
    const c = contaPerReparto([art({ reparti: ["pavimenti", "danza"] }), art({ id: "b", reparti: ["pavimenti"] }), art({ id: "c", reparti: [] })]);
    expect(c.pavimenti).toBe(2);
    expect(c.danza).toBe(1);
    expect(c.stampa).toBe(0);
  });
});

describe("cercaVoci", () => {
  const voci = vociDelReparto([art({ id: "a1" }), art({ id: "a3", codice: "MOQ", nome: "Moquette" })],
    [vr({ id: "v1", articolo_id: "a1" }), vr({ id: "v3", articolo_id: "a3", colore: "Grigio" })], "pavimenti");

  it("cerca per nome, codice e colore", () => {
    expect(cercaVoci(voci, "moq").map((v) => v.id)).toEqual(["v3"]);
    expect(cercaVoci(voci, "nero").map((v) => v.id)).toEqual(["v1"]);
    expect(cercaVoci(voci, "PVC01").map((v) => v.id)).toEqual(["v1"]);
  });

  it("tutte le parole devono esserci", () => {
    expect(cercaVoci(voci, "moquette grigio")).toHaveLength(1);
    expect(cercaVoci(voci, "moquette nero")).toHaveLength(0);
  });

  it("query vuota non filtra", () => {
    expect(cercaVoci(voci, "   ")).toHaveLength(2);
  });
});

describe("conReparto", () => {
  it("accende e spegne senza doppioni, nell'ordine fisso", () => {
    expect(conReparto(["pavimenti"], "danza", true)).toEqual(["danza", "pavimenti"]);
    expect(conReparto(["danza", "pavimenti"], "danza", false)).toEqual(["pavimenti"]);
    expect(conReparto(["pavimenti"], "pavimenti", true)).toEqual(["pavimenti"]);
  });
});

describe("varantiDaCambiare", () => {
  const varianti = [
    vr({ id: "v1", articolo_id: "a1", codice: "NERO", altezza_cm: null, prezzo_um: null }),
    vr({ id: "v2", articolo_id: "a1", codice: "BIANCO", altezza_cm: 200, prezzo_um: 14 }),
    vr({ id: "v3", articolo_id: "a1", codice: "VECCHIA", altezza_cm: null, archiviato_il: "2026-01-01" }),
    vr({ id: "v4", articolo_id: "altro", codice: "FUORI", altezza_cm: null }),
  ];

  it("riempie solo i campi vuoti quando glielo si chiede", () => {
    const c = varantiDaCambiare(varianti, "a1", { altezza_cm: 200, prezzo_um: 12 }, true);
    expect(c.map((x) => x.id)).toEqual(["v1"]);
    expect(c[0].patch).toEqual({ altezza_cm: 200, prezzo_um: 12 });
  });

  it("sostituisce quello che c'è quando non ci si limita ai vuoti", () => {
    const c = varantiDaCambiare(varianti, "a1", { prezzo_um: 12 }, false);
    expect(c.map((x) => x.id).sort()).toEqual(["v1", "v2"]);
    expect(c.find((x) => x.id === "v2")!.patch).toEqual({ prezzo_um: 12 });
  });

  it("lascia fuori le varianti archiviate e quelle di un altro articolo", () => {
    const c = varantiDaCambiare(varianti, "a1", { altezza_cm: 200 }, false);
    expect(c.map((x) => x.id)).not.toContain("v3");
    expect(c.map((x) => x.id)).not.toContain("v4");
  });

  it("non riscrive una variante che è già come la vuoi", () => {
    const c = varantiDaCambiare(varianti, "a1", { altezza_cm: 200 }, false);
    expect(c.map((x) => x.id)).toEqual(["v1"]);
  });

  it("senza valori da mettere non cambia niente", () => {
    expect(varantiDaCambiare(varianti, "a1", {}, false)).toEqual([]);
    expect(varantiDaCambiare(varianti, "a1", { altezza_cm: 0, prezzo_um: null }, false)).toEqual([]);
  });
});

describe("modifica di più articoli insieme", () => {
  const art = (id: string, reparti: string[], extra: Record<string, unknown> = {}) => ({ id, codice: id, nome: `Articolo ${id}`, categoria: "tessuto", um: "m", note: null, reparti, archiviato_il: null, ...extra }) as never;
  const va = (id: string, articolo_id: string, extra: Record<string, unknown> = {}) => ({ id, articolo_id, codice: id, colore: null, altezza_cm: null, spessore_mm: null, prezzo_um: null, costo_um: null, archiviato_il: null, ...extra }) as never;
  const base = { modoReparti: "lascia" as const, reparti: [], campi: {}, soloVuoti: true };
  it("senza richieste non cambia niente", async () => {
    const { pianoMassivo } = await import("./listino-reparti");
    expect(pianoMassivo([art("A", ["tessuti"])], [va("v1", "A")], base)).toEqual({ reparti: [], varianti: [], articoliConVarianti: 0 });
  });
  it("aggiunge, toglie e imposta i reparti, e salta chi resterebbe uguale", async () => {
    const { pianoMassivo } = await import("./listino-reparti");
    const articoli = [art("A", ["tessuti"]), art("B", ["danza", "tessuti"]), art("C", [])];
    const agg = pianoMassivo(articoli, [], { ...base, modoReparti: "aggiungi", reparti: ["danza"] as never });
    expect(agg.reparti.map((x) => [x.id, x.dopo.join("+")])).toEqual([["A", "danza+tessuti"], ["C", "danza"]]);
    const tol = pianoMassivo(articoli, [], { ...base, modoReparti: "togli", reparti: ["tessuti"] as never });
    expect(tol.reparti.map((x) => [x.id, x.dopo.join("+")])).toEqual([["A", ""], ["B", "danza"]]);
    const imp = pianoMassivo(articoli, [], { ...base, modoReparti: "imposta", reparti: ["tessuti"] as never });
    expect(imp.reparti.map((x) => x.id)).toEqual(["B", "C"]);
  });
  it("sulle varianti riempie solo i vuoti, o sovrascrive se lo si chiede; archiviati esclusi", async () => {
    const { pianoMassivo } = await import("./listino-reparti");
    const articoli = [art("A", []), art("B", []), art("Z", [], { archiviato_il: "2026-01-01" })];
    const varianti = [va("a1", "A"), va("a2", "A", { prezzo_um: 9 }), va("b1", "B", { prezzo_um: 12 }), va("z1", "Z"), va("b2", "B", { archiviato_il: "2026-01-01" })];
    const vuoti = pianoMassivo(articoli, varianti, { ...base, campi: { prezzo_um: 12 } });
    expect(vuoti.varianti.map((v) => v.id)).toEqual(["a1"]);
    expect(vuoti.articoliConVarianti).toBe(1);
    const tutti = pianoMassivo(articoli, varianti, { ...base, campi: { prezzo_um: 12 }, soloVuoti: false });
    expect(tutti.varianti.map((v) => v.id)).toEqual(["a1", "a2"]);
  });
});
