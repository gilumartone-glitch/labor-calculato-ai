import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { capDelComune, capPerComune, cercaComuni, comuneEsatto, comuniPerCap, senzaSegni, type Comune } from "./comuni";

// l'elenco vero che il sito scarica: così si prova anche che il file sia leggibile e in ordine
const comuni: Comune[] = (JSON.parse(readFileSync("public/comuni-it.json", "utf8")) as [string, string, string][]).map(([nome, provincia, cap]) => ({ nome, provincia, cap }));

describe("comuni italiani: dal CAP alla città e dalla città all'elenco", () => {
  it("l'elenco è completo e ogni comune ha sigla e CAP", () => {
    expect(comuni.length).toBeGreaterThan(7800);
    expect(comuni.every((c) => c.nome && /^[A-Z]{2}$/.test(c.provincia) && /^\d{5}(-\d{5})?(,\d{5}(-\d{5})?)*$/.test(c.cap))).toBe(true);
  });
  it("dal CAP alla città", () => {
    expect(comuniPerCap(comuni, "80013").map((c) => `${c.nome} ${c.provincia}`)).toEqual(["Casalnuovo di Napoli NA"]);
    expect(comuniPerCap(comuni, "80026").map((c) => c.nome)).toEqual(["Casoria"]);
    // le grandi città hanno un intervallo di CAP
    expect(comuniPerCap(comuni, "80134").map((c) => c.nome)).toEqual(["Napoli"]);
    expect(comuniPerCap(comuni, "00185").map((c) => c.nome)).toEqual(["Roma"]);
    expect(comuniPerCap(comuni, "8001")).toEqual([]);
    expect(comuniPerCap(comuni, "99999")).toEqual([]);
  });
  it("un CAP può servire più comuni: si propongono tutti, in ordine alfabetico", () => {
    const piu = comuni.find((c) => /^\d{5}$/.test(c.cap) && comuniPerCap(comuni, c.cap).length > 1)!;
    const nomi = comuniPerCap(comuni, piu.cap).map((c) => c.nome);
    expect(nomi.length).toBeGreaterThan(1);
    expect(nomi).toEqual([...nomi].sort((a, b) => a.localeCompare(b, "it")));
  });
  it("da tre lettere esce l'elenco: prima chi comincia così, in ordine alfabetico", () => {
    expect(cercaComuni(comuni, "ca")).toEqual([]);
    const cas = cercaComuni(comuni, "casaln").map((c) => c.nome);
    expect(cas[0]).toBe("Casalnoceto");
    expect(cas).toContain("Casalnuovo di Napoli");
    const iniziano = cercaComuni(comuni, "nap", 100).filter((c) => senzaSegni(c.nome).startsWith("nap")).map((c) => c.nome);
    expect(iniziano).toContain("Napoli");
    expect(iniziano).toEqual([...iniziano].sort((a, b) => a.localeCompare(b, "it")));
    // maiuscole e accenti non contano
    expect(cercaComuni(comuni, "FORLI").map((c) => c.nome)).toContain("Forlì");
  });
  it("scelto il comune: CAP solo se è uno, altrimenti resta quello scritto se è suo", () => {
    const casalnuovo = comuneEsatto(comuni, "casalnuovo di napoli")!;
    expect(capPerComune(casalnuovo, "")).toBe("80013");
    const napoli = comuneEsatto(comuni, "NAPOLI")!;
    expect(napoli.provincia).toBe("NA");
    expect(capPerComune(napoli, "")).toBeNull();
    expect(capPerComune(napoli, "80134")).toBe("80134");
    expect(capPerComune(napoli, "20100")).toBeNull();
    expect(capDelComune(napoli, "80147")).toBe(true);
    expect(capDelComune(napoli, "80148")).toBe(false);
  });
});
