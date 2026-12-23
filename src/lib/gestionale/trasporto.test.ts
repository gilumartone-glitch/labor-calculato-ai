vi.mock("./font-pdf", () => ({ FONT_PDF: "helvetica", preparaFontPdf: async () => {} }));
import { describe, expect, it, vi } from "vitest";
import { writeFileSync } from "node:fs";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { creaPdfDocumento, type DatiStampa } from "./stampa-pdf";
import { AZIENDA_VUOTA } from "./fattura-pa";
import { preventivoDaProgettazione, type RiepilogoProgetto } from "./da-progettazione";
import { calcolaTotali, importoRiga } from "./documenti";
import { CODICE_TRASPORTO, eTrasporto } from "./trasporto";

const aliquote = [{ id: "a22", codice: "22", descrizione: "IVA 22%", percentuale: 22, natura: null }] as never;
const totali = (total: number) => ({ materials: total, operations: 0, perimeters: 0, pieces: 0, transports: 0, total }) as never;
const progetto = (conVendite: boolean): RiepilogoProgetto => ({
  jobName: "Prova", quantity: 1, margin: 0, vat: 22, applyVat: false,
  departments: [
    ...(conVendite ? [{ key: "magazzino", label: "Vendite", totals: totali(596), vendite: [{ nome: "Velluto nero", variante: "h 300", um: "m", quantita: 20, prezzo: 29.8 }] }] : []),
    { key: "spedizione", label: "Spedizione", totals: totali(36.18), vendite: [{ nome: "Spedizione con corriere Arco Spedizioni", variante: "destinazione Via Merulana 10, 00185 Roma (RM) · 1 collo · 35 kg", um: "sped", quantita: 1, prezzo: 36.18 }] },
  ],
} as never);

describe("trasporto nei documenti", () => {
  it("si riconosce dal codice, o dalla descrizione delle righe già scritte", () => {
    expect(eTrasporto({ tipo_riga: "libera", codice: CODICE_TRASPORTO, descrizione: "Consegna" })).toBe(true);
    expect(eTrasporto({ tipo_riga: "libera", codice: null, descrizione: "Spedizione con corriere TNT" })).toBe(true);
    expect(eTrasporto({ tipo_riga: "libera", codice: null, descrizione: "Velluto nero" })).toBe(false);
    expect(eTrasporto({ tipo_riga: "nota", codice: CODICE_TRASPORTO, descrizione: "Spedizione con corriere TNT" })).toBe(false);
  });
  it("dal riepilogo: il trasporto è l'ultima riga, col suo codice, senza intestazione, e il totale torna", () => {
    const p = preventivoDaProgettazione(progetto(true), aliquote);
    const ultima = p.righe[p.righe.length - 1];
    expect(ultima.codice).toBe(CODICE_TRASPORTO);
    expect(ultima.descrizione).toBe("Spedizione con corriere Arco Spedizioni");
    expect(importoRiga(ultima)).toBe(36.18);
    expect(p.righe.filter(eTrasporto)).toHaveLength(1);
    expect(p.righe.some((r) => r.tipo_riga === "nota" && /SPEDIZIONE|VENDITE/.test(r.descrizione))).toBe(false);   // un solo reparto di lavoro: nessuna intestazione
    expect(calcolaTotali(p.righe, aliquote).imponibile).toBe(632.18);
  });
  it("sul PDF: fuori dalla tabella delle descrizioni, in una sezione Trasporto, e nei totali a parte", async () => {
    const p = preventivoDaProgettazione(progetto(true), aliquote);
    const dati = {
      tipo: "ordine", numero: 2, anno: 2026, serie: "", data: "2026-12-23", accompagnatoria: false,
      cliente: { ragione_sociale: "Cliente di Prova srl", partita_iva: "09876543210" }, oggetto: "Fondale", produzione: null, ordine_cliente_tipo: null,
      riferimento_esterno: null, data_esterna: null, cig: null, cup: null, pagamento: "Bonifico", validita_giorni: 30, consegna_prevista: null, destinazione: null,
      causale_trasporto: null, aspetto_beni: null, colli: null, peso_kg: null, vettore: null, porto: null, note: null, esigibilita_iva: "I", bollo_virtuale: false,
      righe: p.righe, aliquote, condizione: null, percorso: [],
    } as unknown as DatiStampa;
    const doc = await creaPdfDocumento({ ...AZIENDA_VUOTA }, dati);
    if (process.env.PDF_PROVA) writeFileSync(process.env.PDF_PROVA, Buffer.from(doc.output("arraybuffer")));
    const testo = doc.output();
    const dove = (s: string) => testo.indexOf(`(${s}`);
    expect(dove("TRASPORTO")).toBeGreaterThan(dove("Velluto nero"));
    expect(dove("Spedizione con corriere Arco Spedizioni")).toBeGreaterThan(dove("TRASPORTO"));
    expect(dove("Merce e lavorazioni")).toBeGreaterThan(0);
    expect(testo).toContain("596,00");
    expect(testo).toContain("36,18");
    expect(testo).toContain("632,18");
  });
});
