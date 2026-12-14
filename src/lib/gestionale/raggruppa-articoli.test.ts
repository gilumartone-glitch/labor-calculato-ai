import { describe, expect, it } from "vitest";
import {
  attributiDi, descriviAttributi, pianoUnione, proponiGruppi, radiceNome, riassuntoUnione, stessiAttributi,
} from "./raggruppa-articoli";
import type { Articolo, Variante } from "./types";

const art = (p: Partial<Articolo> = {}): Articolo => ({
  id: "a1", codice: "VEL", nome: "Velluto", categoria: "tessuto", um: "m",
  note: null, reparti: [], archiviato_il: null, ...p,
});
const vr = (p: Partial<Variante> = {}): Variante => ({
  id: "v1", articolo_id: "a1", codice: "V1", colore: null, ignifugo: false, classe_reazione: null,
  certificato_rif: null, altezza_cm: null, peso_gm2: null, spessore_mm: null, finitura: null,
  formato_larghezza_mm: null, formato_altezza_mm: null, costo_um: null, prezzo_um: null,
  inventory_item_id: null, note: null, archiviato_il: null, ...p,
});

describe("attributiDi e descriviAttributi", () => {
  it("prende le cinque cose che distinguono una variante", () => {
    const at = attributiDi(vr({ colore: " Nero ", altezza_cm: 200, peso_gm2: 320, spessore_mm: 2, ignifugo: true }));
    expect(at).toEqual({ colore: "Nero", altezzaCm: 200, formato: null, pesoGm2: 320, spessoreMm: 2, ignifugo: true });
    expect(descriviAttributi(at)).toBe("Nero · h 200 cm · 320 g/m² · 2 mm · ignifugo");
  });

  it("la lastra si descrive con le misure, il rotolo con l'altezza", () => {
    const lastra = attributiDi(vr({ formato_larghezza_mm: 1000, formato_altezza_mm: 2000, altezza_cm: 200 }));
    expect(descriviAttributi(lastra)).toBe("1000 × 2000 mm");
  });

  it("zero e vuoto non sono valori: non si scrivono", () => {
    const at = attributiDi(vr({ colore: "  ", altezza_cm: 0, peso_gm2: 0, spessore_mm: 0 }));
    expect(at).toEqual({ colore: null, altezzaCm: null, formato: null, pesoGm2: null, spessoreMm: null, ignifugo: false });
    expect(descriviAttributi(at)).toBe("senza differenze indicate");
  });

  it("due varianti uguali in tutte e cinque sono la stessa cosa", () => {
    const a = attributiDi(vr({ colore: "Nero", altezza_cm: 200 }));
    expect(stessiAttributi(a, attributiDi(vr({ id: "v2", colore: "Nero", altezza_cm: 200 })))).toBe(true);
    expect(stessiAttributi(a, attributiDi(vr({ id: "v3", colore: "Nero", altezza_cm: 160 })))).toBe(false);
    expect(stessiAttributi(a, attributiDi(vr({ id: "v4", colore: "Nero", altezza_cm: 200, ignifugo: true })))).toBe(false);
  });
});

describe("radiceNome", () => {
  it("toglie misure, pesi e spessori dal nome", () => {
    expect(radiceNome("Velluto ignifugo 320 g/m² h 300 cm")).toBe("velluto ignifugo h");
    expect(radiceNome("Pannello MDF 10 mm 1000x2000")).toBe("pannello mdf");
  });

  it("ignora accenti, maiuscole e segni", () => {
    expect(radiceNome("C.Adolph – Ruota")).toBe(radiceNome("c adolph ruota"));
  });
});

describe("proponiGruppi", () => {
  const articoli = [
    art({ id: "a1", codice: "V1", nome: "Velluto ignifugo 300 cm" }),
    art({ id: "a2", codice: "V2", nome: "Velluto ignifugo 160 cm" }),
    art({ id: "a3", codice: "V3", nome: "Velluto ignifugo" }),
    art({ id: "a4", codice: "M1", nome: "Moquette" }),
    art({ id: "a5", codice: "X", nome: "Archiviato", archiviato_il: "2026-01-01" }),
  ];
  const varianti = [vr({ id: "v1", articolo_id: "a1" }), vr({ id: "v2", articolo_id: "a1" }), vr({ id: "v3", articolo_id: "a2" })];

  it("mette insieme gli articoli il cui nome è lo stesso tolte le misure", () => {
    const g = proponiGruppi(articoli, varianti);
    expect(g).toHaveLength(1);
    expect(g[0].articoli.map((a) => a.id).sort()).toEqual(["a1", "a2", "a3"]);
  });

  it("propone come nome il più corto, che descrive il tipo", () => {
    expect(proponiGruppi(articoli, varianti)[0].nome).toBe("Velluto ignifugo");
  });

  it("conta le varianti di ogni articolo", () => {
    const g = proponiGruppi(articoli, varianti)[0];
    expect(g.articoli.find((a) => a.id === "a1")!.varianti).toBe(2);
    expect(g.articoli.find((a) => a.id === "a3")!.varianti).toBe(0);
  });

  it("un articolo solo non è un gruppo, e gli archiviati restano fuori", () => {
    const g = proponiGruppi(articoli, varianti);
    expect(g.some((x) => x.articoli.some((a) => a.id === "a4" || a.id === "a5"))).toBe(false);
  });
});

describe("pianoUnione", () => {
  const destinazione = art({ id: "a1", codice: "VEL" });
  const altri = [art({ id: "a2", codice: "VEL2", nome: "Velluto 160" }), art({ id: "a3", codice: "VEL3", nome: "Velluto 300" })];
  const varianti = [
    vr({ id: "v1", articolo_id: "a1", codice: "NERO", colore: "Nero", altezza_cm: 300 }),
    vr({ id: "v2", articolo_id: "a2", codice: "ROSSO", colore: "Rosso", altezza_cm: 160 }),
    vr({ id: "v3", articolo_id: "a3", codice: "NERO", colore: "Nero", altezza_cm: 160 }),
    vr({ id: "v4", articolo_id: "a3", codice: "VECCHIA", archiviato_il: "2026-01-01" }),
  ];

  it("sposta le varianti sotto l'articolo scelto e archivia gli altri", () => {
    const p = pianoUnione("a1", [destinazione, ...altri], varianti);
    expect(p.daSpostare.map((x) => x.varianteId)).toEqual(["v2", "v3"]);
    expect(p.daArchiviare.map((x) => x.id)).toEqual(["a2", "a3"]);
  });

  it("non sposta le varianti archiviate", () => {
    const p = pianoUnione("a1", altri, varianti);
    expect(p.daSpostare.some((x) => x.varianteId === "v4")).toBe(false);
  });

  it("cambia il codice solo se è già preso nell'articolo di destinazione", () => {
    const p = pianoUnione("a1", altri, varianti);
    expect(p.daSpostare.find((x) => x.varianteId === "v2")!.codiceNuovo).toBe("ROSSO");
    expect(p.daSpostare.find((x) => x.varianteId === "v3")!.codiceNuovo).toBe("NERO-2");
  });

  it("segnala le varianti che non si distinguono da una già presente", () => {
    const uguali = [
      vr({ id: "v1", articolo_id: "a1", codice: "A", colore: "Nero", altezza_cm: 300 }),
      vr({ id: "v2", articolo_id: "a2", codice: "B", colore: "Nero", altezza_cm: 300 }),
    ];
    const p = pianoUnione("a1", [art({ id: "a2", codice: "X" })], uguali);
    expect(p.doppioni.map((d) => d.varianteId)).toEqual(["v2"]);
    // si spostano lo stesso: è l'utente a decidere come distinguerle
    expect(p.daSpostare).toHaveLength(1);
  });

  it("l'articolo di destinazione non si archivia mai", () => {
    const p = pianoUnione("a1", [destinazione], varianti);
    expect(p.daArchiviare).toHaveLength(0);
    expect(p.daSpostare).toHaveLength(0);
  });

  it("il riassunto dice tutto in una riga", () => {
    expect(riassuntoUnione(pianoUnione("a1", altri, varianti)))
      .toBe("2 varianti sotto un articolo solo · 2 articoli da archiviare");
  });
});
