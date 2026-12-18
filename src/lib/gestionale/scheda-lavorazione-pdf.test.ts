vi.mock("./font-pdf", () => ({ FONT_PDF: "helvetica", preparaFontPdf: async () => {} }));
import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { contenutoScheda, creaPdfSchedaLavorazione, nomeFileSchedaLavorazione } from "./scheda-lavorazione-pdf";
import { AZIENDA_VUOTA } from "./fattura-pa";
import { preventivoDaProgettazione } from "./da-progettazione";
import type { DatiStampa } from "./stampa-pdf";
import { creaPdfDocumento } from "./stampa-pdf";

const aliquote = [{ id: "a22", codice: "22", descrizione: "IVA 22%", percentuale: 22, natura: null }] as never;
const catalog = { perimeterOps: [{ id: "orlo", name: "Orlo piombato", color: "#c0392b" }, { id: "occ", name: "Occhielli ogni 20 cm", color: "hsl(210 80% 40%)" }, { id: "fett", name: "Fettuccia arricciatenda", color: "#27ae60" }], printOps: [{ id: "uv", type: "uv", mode: "fronte_retro" }] } as never;
const telo = { productName: "Velluto 500 g", color: "nero", fireproof: "classe 1", width: 1200, height: 650, dimUnit: "cm", fullnessPct: 50, perimeters: [{ id: "a", opId: "fett", sides: ["top"] }, { id: "b", opId: "occ", sides: ["top"], quantity: 60 }, { id: "c", opId: "orlo", sides: ["bottom"] }], customWorks: [{ id: "x", name: "Sacca per catena", price: 30 }], note: "Consegnare piegato a fisarmonica" };
const preventivo = preventivoDaProgettazione({
  jobName: "Sipario", quantity: 1, margin: 30, vat: 22, applyVat: true,
  departments: [
    { key: "t", label: "Tappezzeria", totals: { total: 4170, transports: 120, pieces: 4000, materials: 50, operations: 0, perimeters: 0 } as never, catalog,
      state: { pieces: [{ ...telo, id: "1", quantity: 2 }, { ...telo, id: "2", quantity: 1 }, { id: "3", productName: "PVC stampato", color: "", width: 300, height: 500, dimUnit: "cm", shape: "trapezoid", widthBottom: 180, printOpId: "uv", perimeters: [{ id: "a", opId: "occ", sides: ["top", "bottom", "left", "right"] }] }],
        materials: [{ id: "m", name: "Catena piombata", unit: "m", quantity: 25, unitCost: 2 }], operations: [], transports: [{ id: "t", description: "Consegna a Roma", quantity: 1, unitCost: 120 }] } as never },
    { key: "magazzino", label: "Vendite", totals: { total: 149, transports: 0, materials: 149 } as never, vendite: [{ nome: "Tappeto danza", variante: "nero/grigio · 1,5 mm", um: "m", quantita: 10, prezzo: 14.9 }] },
  ],
  deptMargins: { magazzino: 0 },
}, aliquote);
const dati: DatiStampa = {
  tipo: "ordine", numero: 7, anno: 2027, serie: "", data: "2027-01-12", accompagnatoria: false, cliente: { ragione_sociale: "Fondazione Teatro di Prova" } as never,
  oggetto: "Sipario", produzione: "Il Barbiere di Siviglia", ordine_cliente_tipo: "OdA", riferimento_esterno: "4500123", data_esterna: "2027-01-10", cig: null, cup: null, pagamento: null, validita_giorni: null,
  consegna_prevista: "2027-02-03", destinazione: "Teatro di Prova, ingresso palcoscenico", causale_trasporto: null, aspetto_beni: null, colli: null, peso_kg: null, vettore: null, porto: null,
  note: "Montaggio a cura del cliente.", esigibilita_iva: "I", bollo_virtuale: false, righe: preventivo.righe, aliquote, condizione: null, percorso: [],
};

describe("scheda di lavorazione", () => {
  it("conta pezzi, copie e altre voci (non le note né l'arrotondamento)", async () => {
    expect(contenutoScheda(dati.righe)).toEqual({ pezzi: 2, copie: 4, altre: 3 });
    expect(contenutoScheda([{ tipo_riga: "nota", descrizione: "x" }, { tipo_riga: "libera", descrizione: "Arrotondamento" }] as never)).toEqual({ pezzi: 0, copie: 0, altre: 0 });
  });
  it("nome del file", async () => {
    expect(nomeFileSchedaLavorazione(dati)).toMatch(/^Scheda_lavorazione_.*7_2027.*Fondazione_Teatro_di_Prova\.pdf$/);
  });
  it("il PDF si crea, ha i pezzi e le voci e non contiene prezzi", async () => {
    const pdf = (await creaPdfSchedaLavorazione({ ...AZIENDA_VUOTA, denominazione: "Tecnofra srls" }, dati));
    const byte = Buffer.from(pdf.output("arraybuffer"));
    if (process.env.SALVA_PDF) fs.writeFileSync("/tmp/Esempio-scheda-di-lavorazione.pdf", byte);
    const testo = byte.toString("latin1");
    for (const atteso of ["SCHEDA DI LAVORAZIONE", "PEZZI DA REALIZZARE", "VELLUTO 500 G", "03/02/2027", "Il Barbiere di Siviglia", "MATERIALI E ALTRE VOCI", "Catena piombata", "Tappeto danza", "Sopra:", "Taglio"]) expect(testo).toContain(atteso);
    // nessun importo: né i prezzi delle righe né il simbolo dell'euro
    for (const prezzo of preventivo.righe.filter((r) => r.prezzo_unitario > 0).map((r) => r.prezzo_unitario.toLocaleString("it-IT", { minimumFractionDigits: 2 }))) expect(testo).not.toContain(prezzo);
    expect(testo).not.toMatch(/EUR|\\200| € /);
  });
  it("documento senza disegni: resta l'elenco delle voci", async () => {
    const semplice = { ...dati, righe: [{ tipo_riga: "libera", variante_id: null, codice: null, descrizione: "Tappeto danza", dettagli: "nero", um: "m", quantita: 10, prezzo_unitario: 14.9, sconto_pct: 0, aliquota_id: "a22" }] } as DatiStampa;
    const testo = Buffer.from((await creaPdfSchedaLavorazione(AZIENDA_VUOTA, semplice)).output("arraybuffer")).toString("latin1");
    expect(testo).toContain("Nessun pezzo con disegno"); expect(testo).not.toContain("PEZZI DA REALIZZARE"); expect(testo).not.toContain("14,90");
  });
  it("il preventivo e la scheda stampano solo Sacca assegnata, mai Squadratura, con prezzi invariati", async () => {
    const copia = structuredClone(dati);
    const scheda = copia.righe.find((r) => r.schede_tecniche?.length)?.schede_tecniche?.[0];
    expect(scheda).toBeDefined();
    scheda!.lavorazioni.push({ nome: "Squadratura", lati: ["left"], quantita: null, colore: "#000000" }, { nome: "Sacca", lati: [], quantita: null, colore: null });
    const prezzi = copia.righe.map((r) => [r.prezzo_unitario, r.quantita, r.sconto_pct]);
    for (const genera of [creaPdfDocumento, creaPdfSchedaLavorazione]) {
      const senza = Buffer.from((await genera(AZIENDA_VUOTA, copia)).output("arraybuffer")).toString("latin1");
      expect(senza).not.toMatch(/squadratura|sacca/i);
    }
    scheda!.lavorazioni.push({ nome: "Sacca", lati: ["bottom"], quantita: null, colore: "#000000" });
    for (const genera of [creaPdfDocumento, creaPdfSchedaLavorazione]) {
      const con = Buffer.from((await genera(AZIENDA_VUOTA, copia)).output("arraybuffer")).toString("latin1");
      expect(con).toContain("Sacca");
      expect(con).not.toMatch(/squadratura/i);
    }
    expect(copia.righe.map((r) => [r.prezzo_unitario, r.quantita, r.sconto_pct])).toEqual(prezzi);
  });
});
