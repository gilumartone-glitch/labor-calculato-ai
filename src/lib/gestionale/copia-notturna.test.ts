import { describe, expect, it } from "vitest";
import { allarmeCopia, pesoLeggibile, type CopiaFatta } from "./copia-notturna";
import { apri, cartellaDelGiorno, chiaveDaParola, daTogliere, impronta, nomeParte, nuovoSale, righePerPezzo, sigilla } from "../../../supabase/functions/gestionale-copia/formato";

const testo = (s: string) => new TextEncoder().encode(s);

describe("copia notturna: file cifrati", () => {
  it("un file sigillato si riapre con la stessa parola e torna identico", async () => {
    const sale = nuovoSale();
    const chiave = await chiaveDaParola("parola lunga del titolare", sale);
    const righe = testo(Array.from({ length: 500 }, (_, i) => JSON.stringify({ id: i, nome: "Velluto è ignifugo — 520 Cm" })).join("\n"));
    const file = await sigilla(chiave, sale, righe);
    expect(file.length).toBeLessThan(righe.length); // compresso
    expect(new TextDecoder().decode(file.subarray(0, 8))).toBe("TFCOPIA1");
    const aperto = await apri("parola lunga del titolare", file);
    expect(await impronta(aperto)).toBe(await impronta(righe));
  }, 20000);
  it("con la parola sbagliata o un byte cambiato non si apre", async () => {
    const sale = nuovoSale();
    const file = await sigilla(await chiaveDaParola("giusta", sale), sale, testo("dati"));
    await expect(apri("sbagliata", file)).rejects.toThrow("Parola sbagliata");
    const rovinato = file.slice(); rovinato[rovinato.length - 1] ^= 1;
    await expect(apri("giusta", rovinato)).rejects.toThrow("Parola sbagliata");
    await expect(apri("giusta", testo("un file qualsiasi che non c'entra niente con la copia"))).rejects.toThrow("Non è un file");
  }, 20000);
  it("i nomi tengono le parti in ordine", () => {
    expect(cartellaDelGiorno("2027-01-05")).toBe("copie/2027-01-05");
    expect(nomeParte("gest_documenti", 3)).toBe("gest_documenti.0003.jsonl.gz.tfc");
  });
  it("righe pesanti a piccoli gruppi, righe leggere a migliaia", () => {
    expect(righePerPezzo(1000, 60_000_000)).toBe(50);   // fatture con il file dentro
    expect(righePerPezzo(100000, 20_000_000)).toBe(5000);
    expect(righePerPezzo(0, 0)).toBe(3000);
    expect(righePerPezzo(10, 900_000_000)).toBe(25);
  });
});

describe("copia notturna: quali copie tenere", () => {
  const giorni = (da: string, n: number) => Array.from({ length: n }, (_, i) => { const d = new Date(`${da}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10); });
  it("le ultime 30 restano tutte", () => {
    expect(daTogliere(giorni("2027-03-01", 30), "2027-03-30")).toEqual([]);
  });
  it("oltre i 30 giorni resta solo la prima di ogni mese, per 12 mesi", () => {
    const tutti = giorni("2026-01-01", 500); // fino al 15/05/2027
    const oggi = tutti[tutti.length - 1];
    const tolti = new Set(daTogliere(tutti, oggi));
    const rimasti = tutti.filter((g) => !tolti.has(g));
    expect(oggi).toBe("2027-05-15");
    expect(rimasti.filter((g) => g >= "2027-04-16")).toHaveLength(30);
    const vecchi = rimasti.filter((g) => g < "2027-04-16");
    expect(vecchi).toEqual(["2026-06-01", "2026-07-01", "2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01", "2027-01-01", "2027-02-01", "2027-03-01", "2027-04-01"]);
  });
  it("se il primo del mese la copia è mancata, vale la prima che c'è", () => {
    const tolti = daTogliere(["2027-01-03", "2027-01-04", "2027-01-20", "2027-03-10"], "2027-03-10");
    expect(tolti).toEqual(["2027-01-04", "2027-01-20"]);
  });
  it("non toglie mai l'ultima copia rimasta, né quella di oggi, né nomi che non sono date", () => {
    expect(daTogliere(["2020-05-05"], "2027-03-10")).toEqual([]);
    expect(daTogliere(["2020-05-05", "2020-05-06"], "2027-03-10")).toEqual(["2020-05-05"]);
    expect(daTogliere(["prova", "2027-03-10", "2027-03-09"], "2027-03-10")).toEqual([]);
  });
});

describe("copia notturna: avviso in alto nel Gestionale", () => {
  const copia = (stato: CopiaFatta["stato"], finita: string, errore: string | null = null): CopiaFatta =>
    ({ id: 1, giorno: finita.slice(0, 10), origine: "automatica", stato, avviata_il: finita, finita_il: finita, tabelle: 1, righe: 1, byte: 1, parti: 1, tolte: 0, errore });
  const adesso = new Date("2027-01-10T09:00:00Z");
  it("spenta o appena accesa non allarma", () => {
    expect(allarmeCopia(null, adesso)).toBeNull();
    expect(allarmeCopia({ attiva: false, ultime: [copia("errore", "2027-01-10T01:00:00Z", "x")] }, adesso)).toBeNull();
    expect(allarmeCopia({ attiva: true, ultime: [] }, adesso)).toBeNull();
  });
  it("riuscita stanotte: niente", () => {
    expect(allarmeCopia({ attiva: true, ultime: [copia("ok", "2027-01-10T01:05:00Z")] }, adesso)).toBeNull();
  });
  it("ultima fallita: lo dice col motivo, anche se quella prima era riuscita", () => {
    expect(allarmeCopia({ attiva: true, ultime: [copia("errore", "2027-01-10T01:05:00Z", "Lo spazio esterno ha rifiutato il file (403)."), copia("ok", "2027-01-09T01:05:00Z")] }, adesso))
      .toBe("L'ultima copia notturna non è riuscita: Lo spazio esterno ha rifiutato il file (403).");
  });
  it("nessuna copia da più di 36 ore: lo dice", () => {
    expect(allarmeCopia({ attiva: true, ultime: [copia("ok", "2027-01-07T01:05:00Z")] }, adesso)).toBe("Da 3 giorni non c'è una copia notturna riuscita.");
  });
  it("una copia in corso non conta né come riuscita né come fallita", () => {
    expect(allarmeCopia({ attiva: true, ultime: [copia("in_corso", "2027-01-10T08:59:00Z"), copia("ok", "2027-01-10T01:05:00Z")] }, adesso)).toBeNull();
  });
  it("peso leggibile", () => {
    expect(pesoLeggibile(436076)).toBe("426 KB");
    expect(pesoLeggibile(52_428_800)).toBe("50 MB");
  });
});
