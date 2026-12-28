/**
 * Abbinamento automatico per codice del fornitore.
 *
 * Nelle fatture elettroniche ogni riga porta i codici con cui il fornitore chiama l'articolo (CodiceArticolo).
 * Se una nostra variante ha quel codice nel campo «codice del fornitore» — o è il nostro stesso codice — la riga
 * si abbina da sola. Serve a preparare il DDT in entrata da una fattura senza cercare gli articoli uno per uno.
 * Qui solo regole, niente letture o scritture.
 */
import { piatto } from "./attributi";
import type { RigaStorica } from "./archivio-fatture";
import type { RigaBozza } from "./documenti";
import { descriviVariante, type Articolo, type Variante } from "./types";

/** Per ogni riga della fattura (NumeroLinea) i codici articolo scritti dal fornitore. */
export function codiciPerLinea(xml: string): Map<number, string[]> {
  const esito = new Map<number, string[]>();
  let doc: Document;
  try { doc = new DOMParser().parseFromString(xml, "application/xml"); } catch { return esito; }
  const figli = (el: Element, nome: string) => Array.from(el.children).filter((c) => c.localName === nome);
  for (const linea of Array.from(doc.getElementsByTagName("*")).filter((e) => e.localName === "DettaglioLinee")) {
    const n = Number(figli(linea, "NumeroLinea")[0]?.textContent ?? "");
    const codici = figli(linea, "CodiceArticolo").map((c) => (figli(c, "CodiceValore")[0]?.textContent ?? "").trim()).filter(Boolean);
    if (Number.isFinite(n) && codici.length > 0) esito.set(n, codici);
  }
  return esito;
}

const chiave = (t: string | null | undefined) => piatto(t).replace(/\s+/g, "");
export type RigaAbbinata = { riga: RigaStorica; codici: string[]; variante: Variante | null; come: "codice del fornitore" | "nostro codice" | null; dubbio: boolean };

/**
 * Abbina le righe di una fattura alle nostre varianti. Vale prima il codice del fornitore, poi il nostro codice.
 * Se più varianti hanno lo stesso codice del fornitore vince quella di un articolo di quel fornitore;
 * se restano più d'una la riga NON si abbina (`dubbio`): meglio sceglierla a mano che caricare l'articolo sbagliato.
 */
export function abbinaRighe(righe: RigaStorica[], codici: Map<number, string[]>, varianti: Variante[], articoli: Articolo[], fornitoreId: string | null): RigaAbbinata[] {
  const articoloDi = new Map(articoli.map((a) => [a.id, a]));
  const attive = varianti.filter((v) => !v.archiviato_il);
  return righe.map((riga) => {
    const suoi = (riga.numero != null ? codici.get(riga.numero) : undefined) ?? [];
    const cercati = new Set(suoi.map(chiave).filter(Boolean));
    if (cercati.size === 0) return { riga, codici: suoi, variante: null, come: null, dubbio: false };
    let trovate = attive.filter((v) => v.codice_fornitore && cercati.has(chiave(v.codice_fornitore)));
    let come: RigaAbbinata["come"] = "codice del fornitore";
    if (trovate.length > 1 && fornitoreId) { const sue = trovate.filter((v) => articoloDi.get(v.articolo_id)?.fornitore_id === fornitoreId); if (sue.length > 0) trovate = sue; }
    if (trovate.length === 0) { trovate = attive.filter((v) => cercati.has(chiave(v.codice))); come = "nostro codice"; }
    if (trovate.length === 1) return { riga, codici: suoi, variante: trovate[0], come, dubbio: false };
    return { riga, codici: suoi, variante: null, come: null, dubbio: trovate.length > 1 };
  });
}

/** Le righe del DDT in entrata da preparare: quelle abbinate diventano righe d'articolo, le altre restano libere col testo e il codice del fornitore. */
export function righeDdtDaFattura(abbinate: RigaAbbinata[], articoli: Articolo[], aliquote: { id: string; percentuale: number; natura: string | null; archiviato_il?: string | null }[]): RigaBozza[] {
  const articoloDi = new Map(articoli.map((a) => [a.id, a]));
  const aliquotaDi = (pct: number | null, natura: string | null) => aliquote.find((a) => !a.archiviato_il && Number(a.percentuale) === Number(pct ?? -1) && (Number(pct) > 0 || (a.natura ?? "") === (natura ?? "")))?.id ?? null;
  return abbinate.map(({ riga, codici, variante, dubbio }): RigaBozza => {
    const a = variante ? articoloDi.get(variante.articolo_id) : undefined;
    const comuni = { quantita: riga.quantita ?? 1, prezzo_unitario: riga.prezzo_unitario ?? 0, sconto_pct: 0, aliquota_id: aliquotaDi(riga.aliquota, riga.natura) };
    if (variante) return { tipo_riga: "articolo", variante_id: variante.id, codice: variante.codice, descrizione: [a?.nome, descriviVariante(variante)].filter(Boolean).join(" — "), dettagli: null, um: a?.um ?? riga.um, ...comuni };
    const nota = codici.length > 0 ? `Codice del fornitore: ${codici.join(", ")}${dubbio ? " — più articoli hanno questo codice: scegli quello giusto" : " — non abbinato a un nostro articolo"}` : null;
    return { tipo_riga: "libera", variante_id: null, codice: null, descrizione: riga.descrizione || "Riga della fattura", dettagli: nota, um: riga.um, ...comuni };
  });
}
