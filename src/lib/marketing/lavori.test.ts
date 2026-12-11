import { describe, expect, it } from "vitest";
import { captionCompleta, contestoPerCaption, slugUnico, slugify, sposta } from "./lavori";

describe("lavori svolti", () => {
  it("crea slug leggibili senza accenti e simboli", () => {
    expect(slugify("L'Amica Geniale – Rai 1")).toBe("l-amica-geniale-rai-1");
    expect(slugify("Città & Perché")).toBe("citta-perche");
    expect(slugify("   ")).toBe("lavoro");
  });

  it("rende lo slug unico", () => {
    expect(slugUnico("Freeze", [])).toBe("freeze");
    expect(slugUnico("Freeze", ["freeze", "freeze-2"])).toBe("freeze-3");
  });

  it("sposta le foto senza perderne", () => {
    expect(sposta(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(sposta(["a", "b", "c"], 0, 5)).toEqual(["a", "b", "c"]);
  });

  it("compone la didascalia con link e hashtag", () => {
    expect(captionCompleta("Testo", "https://x.it/#l", ["teatro", "#scena"])).toBe(
      "Testo\n\n👉 Guarda tutte le foto: https://x.it/#l\n\n#teatro #scena",
    );
    expect(captionCompleta("Solo testo", "", [])).toBe("Solo testo");
  });

  it("descrive il lavoro per il generatore senza campi vuoti", () => {
    const t = contestoPerCaption({ spettacolo: "Freeze", lavorazioni: "Fondale", descrizione: "", committente: "", luogo: "", anno: 2025, categoria: "Teatro" });
    expect(t).toContain("Freeze");
    expect(t).toContain("Anno: 2025");
    expect(t).not.toContain("Committente");
  });
});

import { anniLavoro, etichettaAnni, unisciLavori, valoriUsati, chiaveSpettacolo, coloreCategoria } from "./lavori";

describe("lavori dello stesso spettacolo", () => {
  const base = { spettacolo: "STEP - Stasera Tutto è Possibile", lavorazioni: "", descrizione: "", committente: "", mostra_committente: true, luogo: "Rai 2", anno: 2023, categoria: "Televisione", foto: [{ path: "a", thumb: "a-m", w: 1, h: 1 }], pubblicato: true, in_evidenza: false, ordine: 25, caption: "", hashtags: ["tv"] };
  const altro = { ...base, luogo: "", lavorazioni: "Scala luminosa", anno: 2025, foto: [{ path: "b", thumb: "b-m", w: 1, h: 1 }, { path: "a", thumb: "a-m", w: 1, h: 1 }], in_evidenza: true, ordine: 0, hashtags: ["scena"] };
  it("unisce foto, anni e campi vuoti", () => {
    const u = unisciLavori(base, [altro]);
    expect(u.foto.map((f) => [f.path, (f as { anno?: number }).anno])).toEqual([["a", 2023], ["b", 2025]]);
    expect(anniLavoro(u)).toEqual([2023, 2025]);
    expect(u.anno).toBe(2025);
    expect(u.luogo).toBe("Rai 2");
    expect(u.lavorazioni).toBe("Scala luminosa");
    expect(u.in_evidenza).toBe(true);
    expect(u.ordine).toBe(25);
    expect(u.hashtags).toEqual(["tv", "scena"]);
  });
  it("riconosce lo stesso nome e formatta gli anni", () => {
    expect(chiaveSpettacolo("STEP – Stasera tutto è possibile ")).toBe(chiaveSpettacolo("step - stasera tutto e possibile"));
    expect(etichettaAnni([2020, 2022])).toBe("2020, 2022");
    expect(etichettaAnni([2018, 2019, 2020, 2024])).toBe("2018–2024");
    expect(valoriUsati([{ spettacolo: "B", luogo: " Rai 1 ", committente: "" }, { spettacolo: "A", luogo: "Rai 1", committente: "X" }], "luogo")).toEqual(["Rai 1"]);
    expect(coloreCategoria("Nuova")).toBe(coloreCategoria("Altro"));
  });
});
