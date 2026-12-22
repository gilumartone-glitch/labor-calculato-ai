import { describe, expect, it } from "vitest";
import { preventivoDaProgettazione } from "./da-progettazione";
import { schedaConFoto } from "./scheda-tecnica";

const FOTO = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==";

describe("prodotto con la foto sul documento (stampa 3D)", () => {
  it("la scheda porta titolo, quantità, nota e immagine", () => {
    const s = schedaConFoto({ titolo: " Stampa 3D · Capitello ", quantita: 3, nota: "PLA · 30 × 30 × 20 cm", foto: FOTO })!;
    expect(s).toMatchObject({ titolo: "Stampa 3D · Capitello", quantita: 3, nota: "PLA · 30 × 30 × 20 cm", foto: FOTO, reparto: "Stampa 3D", lavorazioni: [] });
  });

  it("accetta solo immagini incorporate, non indirizzi", () => {
    expect(schedaConFoto({ titolo: "x", quantita: 1, nota: null, foto: "https://esempio.it/a.jpg" })).toBeNull();
    expect(schedaConFoto({ titolo: "x", quantita: 1, nota: null, foto: "data:text/html;base64,PGI+" })).toBeNull();
    expect(schedaConFoto({ titolo: "x", quantita: 1, nota: null, foto: "" })).toBeNull();
  });

  it("dalla riga di vendita arriva sulla riga del preventivo, senza cambiare i prezzi", () => {
    const s = schedaConFoto({ titolo: "Stampa 3D · Capitello", quantita: 2, nota: "PLA · 30 × 30 × 20 cm · senza finitura", foto: FOTO })!;
    const dati = (schede?: typeof s[]) => ({
      jobName: "Prova", quantity: 1, margin: 0, vat: 22, applyVat: true,
      departments: [{ key: "vendite", label: "Vendite", totals: { total: 100 } as never, vendite: [{ nome: s.titolo, variante: s.nota, um: "pz", quantita: 2, prezzo: 50, ...(schede ? { schede } : {}) }] }],
    });
    const aliquote = [{ id: "a", percentuale: 22, natura: null } as never];
    const con = preventivoDaProgettazione(dati([s]), aliquote);
    const senza = preventivoDaProgettazione(dati(), aliquote);
    expect(con.righe[0].dettagli).toBe("PLA · 30 × 30 × 20 cm · senza finitura");
    expect((con.righe[0] as { schede_tecniche?: unknown[] }).schede_tecniche).toEqual([s]);
    expect("schede_tecniche" in senza.righe[0]).toBe(false);
    expect(con.netto).toBe(senza.netto);
    expect(con.righe[0].prezzo_unitario).toBe(senza.righe[0].prezzo_unitario);
  });
});
