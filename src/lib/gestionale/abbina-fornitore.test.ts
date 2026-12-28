import { describe, expect, it } from "vitest";
import { abbinaRighe, codiciPerLinea, righeDdtDaFattura } from "./abbina-fornitore";
import type { Articolo, Variante } from "./types";

const xml = `<?xml version="1.0"?><p:FatturaElettronica xmlns:p="x"><FatturaElettronicaBody><DatiBeniServizi>
<DettaglioLinee><NumeroLinea>1</NumeroLinea><CodiceArticolo><CodiceTipo>FORN</CodiceTipo><CodiceValore> F-99 </CodiceValore></CodiceArticolo><Descrizione>Velluto</Descrizione></DettaglioLinee>
<DettaglioLinee><NumeroLinea>2</NumeroLinea><CodiceArticolo><CodiceTipo>EAN</CodiceTipo><CodiceValore>800</CodiceValore></CodiceArticolo><CodiceArticolo><CodiceTipo>INT</CodiceTipo><CodiceValore>tes-tsl-320</CodiceValore></CodiceArticolo></DettaglioLinee>
<DettaglioLinee><NumeroLinea>3</NumeroLinea><Descrizione>Trasporto</Descrizione></DettaglioLinee>
</DatiBeniServizi></FatturaElettronicaBody></p:FatturaElettronica>`;
const riga = (numero: number, extra = {}) => ({ numero, descrizione: `riga ${numero}`, quantita: 2, um: "MT", prezzo_unitario: 5, importo: 10, aliquota: 22, natura: null, ...extra });
const art = (id: string, extra = {}) => ({ id, codice: id, nome: `Art ${id}`, categoria: "tessuto", um: "m", note: null, reparti: [], archiviato_il: null, ...extra }) as Articolo;
const va = (id: string, articolo_id: string, extra = {}) => ({ id, articolo_id, codice: id, colore: null, ignifugo: false, archiviato_il: null, ...extra }) as Variante;

describe("abbinamento per codice del fornitore", () => {
  it("legge dal file i codici di ogni riga", () => {
    const c = codiciPerLinea(xml);
    expect(c.get(1)).toEqual(["F-99"]);
    expect(c.get(2)).toEqual(["800", "tes-tsl-320"]);
    expect(c.has(3)).toBe(false);
    expect(codiciPerLinea("non è xml").size).toBe(0);
  });
  it("abbina per codice del fornitore, poi per il nostro; senza codice non abbina", () => {
    const varianti = [va("V1", "A", { codice_fornitore: "f-99" }), va("TES-TSL-320", "B"), va("ALTRA", "B", { codice_fornitore: "zzz" })];
    const r = abbinaRighe([riga(1), riga(2), riga(3)], codiciPerLinea(xml), varianti, [art("A"), art("B")], null);
    expect(r.map((x) => [x.variante?.id ?? null, x.come])).toEqual([["V1", "codice del fornitore"], ["TES-TSL-320", "nostro codice"], [null, null]]);
  });
  it("stesso codice su più varianti: vince quella del fornitore della fattura, altrimenti resta da scegliere", () => {
    const varianti = [va("V1", "A", { codice_fornitore: "F-99" }), va("V2", "B", { codice_fornitore: "F-99" }), va("VX", "A", { codice_fornitore: "F-99", archiviato_il: "2026-01-01" })];
    const articoli = [art("A", { fornitore_id: "forn1" }), art("B", { fornitore_id: "forn2" })];
    expect(abbinaRighe([riga(1)], codiciPerLinea(xml), varianti, articoli, "forn2")[0].variante?.id).toBe("V2");
    const dubbia = abbinaRighe([riga(1)], codiciPerLinea(xml), varianti, articoli, null)[0];
    expect(dubbia.variante).toBeNull();
    expect(dubbia.dubbio).toBe(true);
  });
  it("prepara le righe del DDT: articolo col nostro codice se abbinata, libera col codice del fornitore se no", () => {
    const varianti = [va("V1", "A", { codice_fornitore: "F-99", colore: "Rosso" })];
    const abbinate = abbinaRighe([riga(1), riga(2), riga(3, { quantita: null })], codiciPerLinea(xml), varianti, [art("A")], null);
    const righe = righeDdtDaFattura(abbinate, [art("A")], [{ id: "iva22", percentuale: 22, natura: null }]);
    expect(righe[0]).toMatchObject({ tipo_riga: "articolo", variante_id: "V1", codice: "V1", descrizione: "Art A — Rosso", um: "m", quantita: 2, prezzo_unitario: 5, aliquota_id: "iva22" });
    expect(righe[1]).toMatchObject({ tipo_riga: "libera", variante_id: null, descrizione: "riga 2" });
    expect(righe[1].dettagli).toContain("800, tes-tsl-320");
    expect(righe[2]).toMatchObject({ tipo_riga: "libera", quantita: 1, dettagli: null });
  });
});
