import { describe, expect, it } from "vitest";
import { codiceDa, preparaPiano, riassunto, type ProdottoDiReparto } from "./porta-listini";
import type { Articolo } from "./types";

const esistente = (p: Partial<Articolo> = {}): Articolo => ({
  id: "a1", codice: "VEL", nome: "Velluto", categoria: "tessuto", um: "m",
  note: null, reparti: ["tessuti"], archiviato_il: null, ...p,
});

const prod = (p: Partial<ProdottoDiReparto> = {}): ProdottoDiReparto => ({
  id: "p1", nome: "Tappeto Elea", reparto: "danza", categoria: "altro", um: "m2",
  varianti: [{ codice: "NERO", colore: "Nero", prezzo: 12 }], ...p,
});

describe("codiceDa", () => {
  it("fa un codice leggibile dal nome", () => {
    expect(codiceDa("Tappeto Elea", "DNZ")).toBe("DNZTAPPETO");
    expect(codiceDa("PVC 2 mm", "PAV")).toBe("PAVPVC2MM");
  });

  it("toglie accenti e segni", () => {
    expect(codiceDa("Però-così!", "IGN")).toBe("IGNPEROCOS");
  });

  it("non resta mai senza nome", () => {
    expect(codiceDa("   ", "NST")).toBe("NSTX");
  });
});

describe("preparaPiano", () => {
  it("prepara l'articolo col reparto già assegnato", () => {
    const piano = preparaPiano([prod()], []);
    expect(piano.daCreare).toHaveLength(1);
    expect(piano.daCreare[0].articolo).toMatchObject({ codice: "DNZTAPPETO", nome: "Tappeto Elea", categoria: "altro", um: "m2", reparti: ["danza"] });
    expect(piano.daCreare[0].varianti[0]).toMatchObject({ codice: "NERO", colore: "Nero", prezzo_um: 12 });
  });

  it("non duplica un prodotto che nel listino generale c'è già", () => {
    const piano = preparaPiano([prod({ nome: "Velluto" })], [esistente()]);
    expect(piano.daCreare).toHaveLength(0);
    expect(piano.giaPresenti[0]).toMatchObject({ articoloId: "a1", nome: "Velluto", codice: "VEL", haIlReparto: false });
  });

  it("riconosce lo stesso nome scritto in modo diverso", () => {
    const piano = preparaPiano([prod({ nome: "  VELLUTO  " })], [esistente()]);
    expect(piano.daCreare).toHaveLength(0);
  });

  it("dice se a un prodotto già presente manca il reparto", () => {
    const con = preparaPiano([prod({ nome: "Velluto", reparto: "tessuti" })], [esistente()]);
    expect(con.giaPresenti[0].haIlReparto).toBe(true);
    const senza = preparaPiano([prod({ nome: "Velluto", reparto: "danza" })], [esistente()]);
    expect(senza.giaPresenti[0].haIlReparto).toBe(false);
  });

  it("evita i codici già presi, anche fra quelli che sta creando", () => {
    const piano = preparaPiano(
      [prod({ id: "p1", nome: "Tappeto Elea" }), prod({ id: "p2", nome: "Tappeto Elea 2" })],
      [esistente({ codice: "DNZTAPPETO", nome: "Altro nome" })],
    );
    const codici = piano.daCreare.map((v) => v.articolo.codice);
    expect(new Set(codici).size).toBe(codici.length);
    expect(codici).not.toContain("DNZTAPPETO");
  });

  it("dà una variante «STD» a chi non ne ha", () => {
    const piano = preparaPiano([prod({ varianti: [] })], []);
    expect(piano.daCreare[0].varianti).toEqual([expect.objectContaining({ codice: "STD" })]);
  });

  it("non lascia due varianti con lo stesso codice", () => {
    const piano = preparaPiano([prod({ varianti: [{ codice: "NERO" }, { codice: "ne/ro" }] })], []);
    const codici = piano.daCreare[0].varianti.map((v) => v.codice);
    expect(new Set(codici).size).toBe(2);
  });

  it("i valori a zero o mancanti diventano null, non zero", () => {
    const piano = preparaPiano([prod({ varianti: [{ codice: "X", prezzo: 0, altezzaCm: 0, spessoreMm: null }] })], []);
    expect(piano.daCreare[0].varianti[0]).toMatchObject({ prezzo_um: null, altezza_cm: null, spessore_mm: null });
  });

  it("scarta i prodotti senza nome spiegando perché", () => {
    const piano = preparaPiano([prod({ nome: "   " })], []);
    expect(piano.daCreare).toHaveLength(0);
    expect(piano.scartati[0].motivo).toBe("non ha un nome");
  });

  it("rileggerlo due volte non cambia niente", () => {
    const uno = preparaPiano([prod()], []);
    const due = preparaPiano([prod()], []);
    expect(due).toEqual(uno);
  });
});

describe("riassunto", () => {
  it("dice in una riga che cosa succede", () => {
    const piano = preparaPiano([prod(), prod({ id: "p2", nome: "Velluto", reparto: "danza" }), prod({ id: "p3", nome: "" })], [esistente()]);
    expect(riassunto(piano)).toBe("1 da creare · 1 già nel listino (1 da assegnare al reparto) · 1 da saltare");
  });

  it("senza niente da segnalare resta corto", () => {
    expect(riassunto(preparaPiano([prod()], []))).toBe("1 da creare");
  });
});
