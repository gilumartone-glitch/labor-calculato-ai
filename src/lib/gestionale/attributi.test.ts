import { describe, expect, it } from "vitest";
import {
  attributiVisibili, baseDaAttributi, ignifugoDaAttributi, codiceAMano, codiceAutomatico, codiceLibero, sigleProdotto, BASE_VUOTA, codiceArticolo, codiceDaNome, codiceVariante, componiValore, controllaAttributo, dipendeDa, millimetriPer,
  pulisciUnita, pulisciValori, registroAttributi, trovaArticolo, trovaVariante, valoreUguale, valoriInOrdine, type Attributo, type ValoreAttributo,
} from "./attributi";
import { codiceInDocumento, descriviVariante, ricordaAttributi, type Articolo, type Variante } from "./types";

const val = (id: string, attributo_id: string, etichetta: string, extra: Partial<ValoreAttributo> = {}): ValoreAttributo =>
  ({ id, attributo_id, etichetta, chiave: etichetta.toLowerCase(), numero: null, numero2: null, unita: null, ordine: 0, archiviato_il: null, ...extra });
const att = (codice: string, extra: Partial<Attributo> = {}): Attributo =>
  ({ id: codice, codice, nome: codice, tipo: "testo", unita_ammesse: [], categorie: [], ordine: 0, archiviato_il: null, dipende_da: null, dipende_valori: [], ruolo: null, valori: [], ...extra });
const va = (id: string, extra: Partial<Variante> = {}) => ({ id, articolo_id: "A", codice: id, colore: null, ignifugo: false, altezza_cm: null, peso_gm2: null, spessore_mm: null, finitura: null, formato_larghezza_mm: null, formato_altezza_mm: null, attributi: {}, archiviato_il: null, ...extra }) as Variante;
const bozza = { nome: "Orlo", tipo: "testo" as const, unita_ammesse: [], categorie: [], dipende_da: null, dipende_valori: [], ruolo: null };

describe("attributi: definizione", () => {
  it("ricava la chiave dal nome e non la ripete", () => {
    expect(codiceDaNome("Tipo di orlo")).toBe("tipo_di_orlo");
    expect(codiceDaNome("3D")).toBe("a_3d");
    expect(codiceDaNome("Orlo", ["orlo", "orlo_2"])).toBe("orlo_3");
  });
  it("rifiuta nomi vuoti e doppioni; i numeri vogliono un'unità", () => {
    expect(controllaAttributo({ ...bozza, nome: "" }, [])).toHaveLength(1);
    const c = { id: "1", nome: "orlo", archiviato_il: null, dipende_da: null, ruolo: null };
    expect(controllaAttributo(bozza, [c])).toHaveLength(1);
    expect(controllaAttributo(bozza, [c], "1")).toEqual([]);
    expect(controllaAttributo({ ...bozza, nome: "Altezza", tipo: "numero" }, [])[0]).toContain("unità");
    expect(controllaAttributo({ ...bozza, nome: "Altezza", tipo: "numero", unita_ammesse: ["Cm"] }, [])).toEqual([]);
  });
  it("non lascia girare in tondo i collegamenti", () => {
    const tutti = [{ id: "a", dipende_da: null }, { id: "b", dipende_da: "a" }, { id: "c", dipende_da: "b" }];
    expect(dipendeDa(tutti, "c", "a")).toBe(true);
    expect(dipendeDa(tutti, "a", "c")).toBe(false);
    const es = tutti.map((t) => ({ ...t, nome: t.id, archiviato_il: null, ruolo: null }));
    expect(controllaAttributo({ ...bozza, nome: "a", dipende_da: "c" }, es, "a")[0]).toContain("l'uno dall'altro");
    expect(controllaAttributo({ ...bozza, nome: "a", dipende_da: "a" }, es, "a")[0]).toContain("sé stesso");
  });
  it("un ruolo vuole il tipo giusto e un attributo solo", () => {
    expect(controllaAttributo({ ...bozza, nome: "Altezza", ruolo: "altezza" }, [])).toHaveLength(1);
    const gia = [{ id: "x", nome: "H", archiviato_il: null, dipende_da: null, ruolo: "altezza" as const }];
    expect(controllaAttributo({ ...bozza, nome: "Altezza", tipo: "numero", unita_ammesse: ["Cm"], ruolo: "altezza" }, gia)[0]).toContain("è già «H»");
  });
  it("le unità non si ripetono: vale la prima scrittura", () => {
    expect(pulisciUnita(["Cm", " cm ", "", "Mm", "MM", "Mt"])).toEqual(["Cm", "Mm", "Mt"]);
  });
});

describe("attributi: valori registrati, sempre nello stesso formato", () => {
  const altezza = att("altezza", { tipo: "numero", unita_ammesse: ["Cm", "Mt"] });
  it("compone la scritta da sola: numero, spazio, unità come l'ha scritta l'attributo", () => {
    expect(componiValore(altezza, { numero: "520" })).toMatchObject({ etichetta: "520 Cm", numero: 520, unita: "Cm" });
    expect(componiValore(altezza, { numero: " 520,0 ", unita: "cm" })).toMatchObject({ etichetta: "520 Cm" });
    expect(componiValore(altezza, { numero: "3.2", unita: "MT" })).toMatchObject({ etichetta: "3,2 Mt", numero: 3.2 });
    expect(componiValore(altezza, { numero: "520", unita: "pollici" })).toContain("unità");
    expect(componiValore(altezza, { numero: "abc" })).toContain("numero");
    expect(componiValore(altezza, { numero: "0" })).toContain("numero");
  });
  it("due misure: sempre «a × b unità»", () => {
    const lastra = att("lastra", { tipo: "dimensioni", unita_ammesse: ["Mm"] });
    expect(componiValore(lastra, { numero: "3050", numero2: "2050" })).toMatchObject({ etichetta: "3050 × 2050 Mm", numero: 3050, numero2: 2050 });
    expect(componiValore(lastra, { numero: "3050" })).toContain("tutte e due");
  });
  it("i testi si ripuliscono e non si registrano due volte", () => {
    const colore = att("colore", { valori: [val("r", "colore", "Rosso", { chiave: "rosso" })] });
    const p = componiValore(colore, { testo: "  ROSSO " });
    expect(p).toMatchObject({ etichetta: "ROSSO", chiave: "rosso" });
    expect(valoreUguale(colore, p as never)?.id).toBe("r");
    expect(valoreUguale(colore, componiValore(colore, { testo: "Verde" }) as never)).toBeNull();
    expect(componiValore(colore, { testo: "  " })).toContain("Scrivi");
  });
  it("li mette in ordine: numeri dal più piccolo, testi in alfabetico, archiviati fuori", () => {
    const a = { ...altezza, valori: [val("3", "altezza", "520 Cm", { numero: 520, unita: "Cm" }), val("1", "altezza", "320 Cm", { numero: 320, unita: "Cm" }), val("x", "altezza", "100 Cm", { numero: 100, unita: "Cm", archiviato_il: "2026-01-01" })] };
    expect(valoriInOrdine(a).map((v) => v.id)).toEqual(["1", "3"]);
    expect(valoriInOrdine(a, true).map((v) => v.id)).toEqual(["x", "1", "3"]);
    const c = att("c", { valori: [val("v", "c", "Verde"), val("b", "c", "Blu")] });
    expect(valoriInOrdine(c).map((v) => v.id)).toEqual(["b", "v"]);
  });
});

describe("attributi collegati", () => {
  const formato = att("formato", { ordine: 1, valori: [val("lastra", "formato", "Lastra"), val("rotolo", "formato", "Rotolo")] });
  const dimLastra = att("dim_lastra", { ordine: 5, tipo: "dimensioni", unita_ammesse: ["Mm"], dipende_da: "formato", dipende_valori: ["lastra"], valori: [val("d1", "dim_lastra", "3050 × 2050 Mm", { numero: 3050, numero2: 2050, unita: "Mm" })], ruolo: "formato_lastra" });
  const altezza = att("altezza", { ordine: 6, tipo: "numero", unita_ammesse: ["Cm", "Mt"], dipende_da: "formato", dipende_valori: ["rotolo"], valori: [val("h520", "altezza", "520 Cm", { numero: 520, unita: "Cm" }), val("h3", "altezza", "3,2 Mt", { numero: 3.2, unita: "Mt" })], ruolo: "altezza" });
  const bordo = att("bordo", { ordine: 7, dipende_da: "dim_lastra", valori: [val("b1", "bordo", "Rifilato")] });
  const colore = att("colore", { ordine: 2, valori: [val("rosso", "colore", "Rosso")], ruolo: "colore", categorie: ["tessuto"] });
  const tutti = [bordo, altezza, dimLastra, colore, formato];
  it("mostra un attributo solo se quello da cui dipende ha il valore giusto, anche a catena", () => {
    expect(attributiVisibili(tutti, "tessuto", {}).map((a) => a.codice)).toEqual(["formato", "colore"]);
    expect(attributiVisibili(tutti, "tessuto", { formato: "lastra" }).map((a) => a.codice)).toEqual(["formato", "dim_lastra", "colore"]);
    expect(attributiVisibili(tutti, "tessuto", { formato: "lastra", dim_lastra: "d1" }).map((a) => a.codice)).toEqual(["formato", "dim_lastra", "bordo", "colore"]);
    expect(attributiVisibili(tutti, "tessuto", { formato: "rotolo", dim_lastra: "d1" }).map((a) => a.codice)).toEqual(["formato", "altezza", "colore"]);
    expect(attributiVisibili(tutti, "pannello", { formato: "rotolo" }).map((a) => a.codice)).toEqual(["formato", "altezza"]);
  });
  it("salva solo i valori degli attributi visibili e registrati", () => {
    const scelti = { formato: "rotolo", dim_lastra: "d1", altezza: "h520", colore: "inventato" };
    expect(pulisciValori(scelti, attributiVisibili(tutti, "tessuto", scelti))).toEqual({ altezza: "h520", formato: "rotolo" });
  });
  it("riempie le colonne di sempre dagli attributi che hanno un ruolo, convertendo le unità", () => {
    expect(baseDaAttributi({ altezza: "h520", colore: "rosso" }, tutti)).toEqual({ ...BASE_VUOTA, altezza_cm: 520, colore: "Rosso" });
    expect(baseDaAttributi({ altezza: "h3" }, tutti).altezza_cm).toBe(320);
    expect(baseDaAttributi({ dim_lastra: "d1" }, tutti)).toMatchObject({ formato_larghezza_mm: 3050, formato_altezza_mm: 2050 });
    expect(millimetriPer("Mt.")).toBe(1000);
    expect(millimetriPer("pollici")).toBeNull();
  });
  it("stessi valori = stessa variante; uno diverso = variante nuova", () => {
    const varianti = [va("v1", { colore: "Rosso", attributi: { colore: "rosso" } }), va("v2", { colore: "Rosso", altezza_cm: 520, attributi: { colore: "rosso", altezza: "h520", formato: "rotolo" } }), va("x", { articolo_id: "B", colore: "Rosso", attributi: { colore: "rosso" } })];
    const trova = (valori: Record<string, string>) => trovaVariante(varianti, "A", baseDaAttributi(valori, tutti), false, valori)?.id ?? null;
    expect(trova({ colore: "rosso" })).toBe("v1");
    expect(trova({ colore: "rosso", altezza: "h520", formato: "rotolo" })).toBe("v2");
    expect(trova({ colore: "rosso", altezza: "h3", formato: "rotolo" })).toBeNull();
    expect(trova({})).toBeNull();
    expect(trovaVariante(varianti, "A", baseDaAttributi({ colore: "rosso" }, tutti), true, { colore: "rosso" })).toBeNull();
  });
  it("la descrizione della variante scrive gli attributi per esteso, senza ripetere quelli con un ruolo", () => {
    ricordaAttributi(registroAttributi(tutti));
    expect(descriviVariante(va("v", { colore: "Rosso", altezza_cm: 520, attributi: { colore: "rosso", altezza: "h520", formato: "rotolo" } }))).toBe("Rosso · h 520 cm · formato: Rotolo");
    ricordaAttributi([]);
  });
});

describe("prodotti e codici", () => {
  it("riconosce il prodotto dal nome e inventa i codici senza ripeterli", () => {
    const articoli = [{ id: "A", codice: "TELOGIGI", nome: "Telo Gigi", archiviato_il: null }, { id: "Z", codice: "OLD", nome: "Vecchio", archiviato_il: "2026-01-01" }] as Articolo[];
    expect(trovaArticolo(articoli, "  telo  gigi")?.id).toBe("A");
    expect(trovaArticolo(articoli, "vecchio")).toBeNull();
    expect(codiceArticolo("Telo gigi", ["telogigi"])).toBe("TELOGIGI2");
    expect(codiceVariante("gigi", ["GIGI-01", "gigi-02"])).toBe("GIGI-03");
  });
});

describe("codice automatico del prodotto", () => {
  const altezza = att("altezza", { tipo: "numero", ruolo: "altezza", valori: [val("h", "altezza", "320 Cm", { numero: 320, unita: "Cm" })] });
  const colore = att("colore", { nome: "Colore", valori: [val("r", "colore", "Rosso"), val("e", "colore", "Écru")] });
  const essenza = att("essenza", { nome: "Essenza", valori: [val("a", "essenza", "Abete")] });
  const tutti = [altezza, colore, essenza];
  it("tre lettere dal nome: iniziali, oppure 2+1, oppure le prime tre", () => {
    expect(sigleProdotto("Tela sceno leggera")).toBe("TSL");
    expect(sigleProdotto("Tela sceno leggera ignifuga")).toBe("TSL");
    expect(sigleProdotto("Velluto blu")).toBe("VEB");
    expect(sigleProdotto("Molton")).toBe("MOL");
    expect(sigleProdotto("  ")).toBe("");
  });
  it("mette solo i pezzi che ci sono, nell'ordine deciso", () => {
    expect(codiceAutomatico({ siglaReparto: "TES", nome: "Tela sceno leggera", valori: { altezza: "h", colore: "r", essenza: "a" }, attributi: tutti })).toBe("TES-TSL-320-RO-AB");
    expect(codiceAutomatico({ siglaReparto: "TES", nome: "Tela sceno leggera", valori: { colore: "e" }, attributi: tutti })).toBe("TES-TSL-EC");
    expect(codiceAutomatico({ nome: "Molton", valori: {}, attributi: tutti })).toBe("MOL");
    expect(codiceAutomatico({ siglaReparto: "TES", nome: "Tela sceno leggera" })).toBe("TES-TSL");
  });
  it("non ripete un codice già preso e controlla quelli scritti a mano", () => {
    expect(codiceLibero("tes-tsl", ["TES-TSL", "tes-tsl-2"])).toBe("TES-TSL-3");
    expect(codiceAMano(" abc 123 ")).toBe("ABC-123");
    expect(codiceAMano("")).toBeNull();
    expect(codiceAMano("è!")).toBeNull();
  });
});

describe("codice sui documenti", () => {
  const v = { codice: "TES-TSL-320", codice_fornitore: " F-99 " };
  it("esce il nostro, salvo «usa codice fornitore» sull'articolo o sul fornitore", () => {
    expect(codiceInDocumento(v)).toBe("TES-TSL-320");
    expect(codiceInDocumento(v, { usa_codice_fornitore: false }, { usa_codice_fornitore: false })).toBe("TES-TSL-320");
    expect(codiceInDocumento(v, { usa_codice_fornitore: true })).toBe("F-99");
    expect(codiceInDocumento(v, null, { usa_codice_fornitore: true })).toBe("F-99");
  });
  it("senza codice del fornitore resta il nostro anche con l'opzione accesa", () => {
    expect(codiceInDocumento({ codice: "A1", codice_fornitore: "  " }, { usa_codice_fornitore: true })).toBe("A1");
    expect(codiceInDocumento({ codice: "A1" }, null, { usa_codice_fornitore: true })).toBe("A1");
  });
});

describe("ignifugo come attributo dell'operatore", () => {
  const ign = att("ignifugo", { nome: "Ignifugo", valori: [val("si", "ignifugo", "Sì"), val("no", "ignifugo", "No"), val("c1", "ignifugo", "Classe 1"), val("non", "ignifugo", "Non ignifugo")] });
  it("ricava sì/no e classe dal valore scelto", () => {
    expect(ignifugoDaAttributi({ ignifugo: "si" }, [ign])).toEqual({ ignifugo: true, classe: null });
    expect(ignifugoDaAttributi({ ignifugo: "c1" }, [ign])).toEqual({ ignifugo: true, classe: "Classe 1" });
    expect(ignifugoDaAttributi({ ignifugo: "no" }, [ign])).toEqual({ ignifugo: false, classe: null });
    expect(ignifugoDaAttributi({ ignifugo: "non" }, [ign])).toEqual({ ignifugo: false, classe: null });
    expect(ignifugoDaAttributi({}, [ign])).toEqual({ ignifugo: false, classe: null });
    expect(ignifugoDaAttributi({ ignifugo: "si" }, [])).toEqual({ ignifugo: false, classe: null });
  });
  it("nella descrizione della variante non compare due volte", () => {
    ricordaAttributi(registroAttributi([ign]));
    expect(descriviVariante(va("v", { ignifugo: true, classe_reazione: "Classe 1", attributi: { ignifugo: "c1" } }))).toBe("ignifugo Classe 1");
    ricordaAttributi([]);
  });
});
