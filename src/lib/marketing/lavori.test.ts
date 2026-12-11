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
