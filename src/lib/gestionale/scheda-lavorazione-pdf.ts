/**
 * Scheda di lavorazione per la produzione: lo stesso documento (di solito la conferma d'ordine) visto da chi lo realizza.
 * Senza prezzi. Per ogni pezzo il disegno grande con i lati lavorati, le lavorazioni lato per lato, le copie da fare
 * e le caselle da spuntare; poi i materiali e le altre voci da preparare.
 */
import { FONT_PDF, preparaFontPdf } from "./font-pdf";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { testoLatino, type DatiAzienda } from "./fattura-pa";
import { leggiSchede, type SchedaTecnica } from "./scheda-tecnica";
import { disegnaPezzo, testoScheda } from "./scheda-pdf";
import { piePagina, STILE_PDF, titoloStampa, type DatiStampa } from "./stampa-pdf";

const { INCHIOSTRO, GRIGIO, FONDO, MARGINE, LARGHEZZA } = STILE_PDF;
const t = (s: string | null | undefined, max = 300) => testoLatino(s, max);
const dataIt = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");
const quantita = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 3 });
const FONDO_PAGINA = 297 - 18;
const LARG_DISEGNO = 96; const ALT_DISEGNO = 70;
const FASI = ["Taglio", "Confezione", "Controllo"];

export const nomeFileSchedaLavorazione = (d: Pick<DatiStampa, "tipo" | "numero" | "anno" | "serie" | "data" | "accompagnatoria" | "cliente">): string =>
  `Scheda_lavorazione_${titoloStampa(d)}${d.cliente.ragione_sociale ? `_${d.cliente.ragione_sociale}` : ""}`
    .normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 110) + ".pdf";

/** Quanti pezzi (con le copie) e quante altre voci contiene la scheda: serve anche per decidere se ha senso stamparla. */
export function contenutoScheda(righe: DatiStampa["righe"]): { pezzi: number; copie: number; altre: number } {
  let pezzi = 0; let copie = 0; let altre = 0;
  for (const r of righe) {
    const schede = leggiSchede(r.schede_tecniche);
    if (schede.length > 0) { pezzi += schede.length; copie += schede.reduce((s, x) => s + (x.quantita > 0 ? x.quantita : 1), 0); }
    else if (r.tipo_riga !== "nota" && r.descrizione.trim() !== "Arrotondamento") altre++;
  }
  return { pezzi, copie, altre };
}

export async function creaPdfSchedaLavorazione(_azienda: DatiAzienda, d: DatiStampa): Promise<jsPDF> {
  const doc = new jsPDF({ putOnlyUsedFonts: true, unit: "mm", format: "a4" });
  await preparaFontPdf(doc);
  let y = MARGINE;
  const stile = (peso: "normal" | "bold" | "italic", corpo: number, colore: [number, number, number] = INCHIOSTRO) => {
    doc.setFont(FONT_PDF, peso); doc.setFontSize(corpo); doc.setTextColor(...colore);
  };

  // «Conferma d'ordine n. 7/2027 del 12/01/2027»: in laboratorio la dicitura «fattura proforma» non serve
  const titolo = t(titoloStampa(d).replace(/\s*\/\s*FATTURA PROFORMA/i, ""), 70);

  /* ---- Testata ---- */
  doc.setFillColor(...INCHIOSTRO); doc.rect(MARGINE, y, LARGHEZZA, 12, "F");
  stile("bold", 14, [255, 255, 255]);
  doc.text("SCHEDA DI LAVORAZIONE", MARGINE + 3, y + 8.2);
  stile("normal", 9.5, [255, 255, 255]);
  doc.text(titolo, MARGINE + LARGHEZZA - 3, y + 8, { align: "right" });
  y += 17;

  const consegna = dataIt(d.consegna_prevista);
  const voci: [string, string][] = ([
    ["Cliente", t(d.cliente.ragione_sociale, 90)],
    ["Produzione", t(d.produzione, 90)],
    ["Lavoro", t(d.oggetto, 120)],
    ["Ordine del cliente", [t(d.ordine_cliente_tipo, 20), t(d.riferimento_esterno, 40), d.data_esterna ? `del ${dataIt(d.data_esterna)}` : ""].filter(Boolean).join(" ")],
    ["Destinazione", t(d.destinazione, 160)],
  ] as [string, string][]).filter(([, v]) => v);
  const xConsegna = MARGINE + LARGHEZZA - 52;
  const yInizio = y;
  for (const [nome, valore] of voci) {
    stile("normal", 7.5, GRIGIO); doc.text(nome.toUpperCase(), MARGINE, y);
    stile(nome === "Cliente" || nome === "Produzione" ? "bold" : "normal", 10.5);
    const righe = doc.splitTextToSize(valore, xConsegna - MARGINE - 34) as string[];
    doc.text(righe, MARGINE + 32, y);
    y += Math.max(1, righe.length) * 4.6 + 1.2;
  }
  // la consegna è la cosa che in laboratorio si cerca per prima
  doc.setDrawColor(...INCHIOSTRO); doc.setLineWidth(0.5); doc.rect(xConsegna, yInizio - 4, 52, 17);
  stile("normal", 7.5, GRIGIO); doc.text("CONSEGNA PREVISTA", xConsegna + 26, yInizio, { align: "center" });
  stile("bold", 15); doc.text(consegna || "da definire", xConsegna + 26, yInizio + 8.5, { align: "center" });
  y = Math.max(y, yInizio + 16) + 2;

  const conto = contenutoScheda(d.righe);
  stile("normal", 9, GRIGIO);
  doc.text([conto.pezzi > 0 ? `${conto.pezzi} ${conto.pezzi === 1 ? "pezzo" : "pezzi"} diversi, ${quantita(conto.copie)} da realizzare in tutto` : "Nessun pezzo con disegno", conto.altre > 0 ? `${conto.altre} ${conto.altre === 1 ? "altra voce" : "altre voci"}` : ""].filter(Boolean).join("  ·  "), MARGINE, y);
  y += 5;

  if (d.note?.trim()) {
    const righe = doc.splitTextToSize(`Note: ${t(d.note, 900)}`, LARGHEZZA - 6) as string[];
    const alto = righe.length * 4.4 + 4;
    doc.setFillColor(...FONDO); doc.rect(MARGINE, y, LARGHEZZA, alto, "F");
    stile("normal", 9.5); doc.text(righe, MARGINE + 3, y + 5);
    y += alto + 4;
  }

  /* ---- Pezzi ---- */
  const fascia = (nome: string, spazio = 12) => {
    if (y + spazio > FONDO_PAGINA) { doc.addPage(); y = MARGINE; }
    doc.setFillColor(...INCHIOSTRO); doc.rect(MARGINE, y, LARGHEZZA, 7, "F");
    stile("bold", 9.5, [255, 255, 255]); doc.text(nome, MARGINE + 3, y + 4.9);
    y += 10;
  };
  const xTesto = MARGINE + LARG_DISEGNO + 5; const largTesto = LARGHEZZA - LARG_DISEGNO - 5;
  const pezzi: SchedaTecnica[] = d.righe.flatMap((r) => leggiSchede(r.schede_tecniche));
  if (pezzi.length > 0) fascia("PEZZI DA REALIZZARE");
  pezzi.forEach((s, i) => {
    const altoTesto = 16 + testoScheda(doc, s, xTesto, 0, largTesto, false);
    const alto = Math.max(ALT_DISEGNO, altoTesto) + 13;
    if (y + alto > FONDO_PAGINA) { doc.addPage(); y = MARGINE; }
    disegnaPezzo(doc, s, MARGINE, y, LARG_DISEGNO, ALT_DISEGNO);
    stile("normal", 7.5, GRIGIO);
    doc.text(t(`PEZZO ${i + 1} DI ${pezzi.length}${s.reparto ? ` - ${s.reparto}` : ""}`, 80).toUpperCase(), xTesto, y + 3);
    // le copie da fare, in grande
    const copie = s.quantita > 0 ? s.quantita : 1;
    stile("bold", 16); doc.text(`${quantita(copie)} pz`, MARGINE + LARGHEZZA, y + 5, { align: "right" });
    testoScheda(doc, { ...s, quantita: 1 }, xTesto, y + 10.5, largTesto, true);
    // caselle da spuntare e firma
    const yCaselle = y + Math.max(ALT_DISEGNO, altoTesto) + 7;
    let xc = MARGINE;
    doc.setDrawColor(...INCHIOSTRO); doc.setLineWidth(0.3);
    for (const f of FASI) {
      doc.rect(xc, yCaselle - 3.4, 4, 4);
      stile("normal", 9); doc.text(f, xc + 5.5, yCaselle);
      xc += 5.5 + doc.getTextWidth(f) + 7;
    }
    stile("normal", 9, GRIGIO); doc.text("Operatore", xc + 4, yCaselle);
    doc.setDrawColor(...GRIGIO); doc.setLineWidth(0.2); doc.line(xc + 22, yCaselle + 0.6, MARGINE + LARGHEZZA, yCaselle + 0.6);
    y += alto;
    doc.setDrawColor(205, 212, 214); doc.setLineWidth(0.15); doc.line(MARGINE, y - 3, MARGINE + LARGHEZZA, y - 3);
  });

  /* ---- Materiali e altre voci (senza prezzi) ---- */
  const altre = d.righe.filter((r) => leggiSchede(r.schede_tecniche).length === 0 && r.descrizione.trim() !== "Arrotondamento");
  if (altre.some((r) => r.tipo_riga !== "nota")) {
    y += 2;
    fascia("MATERIALI E ALTRE VOCI DA PREPARARE", 40);
    autoTable(doc, {
      startY: y - 2,
      margin: { left: MARGINE, right: MARGINE, bottom: 18 },
      head: [["", "Descrizione", "UM", "Q.tà"]],
      body: altre.map((r) => {
        const nota = r.tipo_riga === "nota";
        const dettagli = (r.dettagli ?? "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean).map((x) => `   ${t(x)}`);
        return ["", [t(r.descrizione), ...dettagli].join("\n"), nota ? "" : t(r.um, 8), nota ? "" : quantita(r.quantita)];
      }),
      theme: "plain",
      styles: { font: FONT_PDF, fontSize: 9.5, textColor: INCHIOSTRO, cellPadding: { top: 1.8, bottom: 1.8, left: 2, right: 2 }, lineColor: [205, 212, 214], lineWidth: { bottom: 0.15 } as never, valign: "top" },
      headStyles: { fontSize: 7.5, textColor: GRIGIO, fontStyle: "normal" },
      columnStyles: { 0: { cellWidth: 9 }, 2: { cellWidth: 16, halign: "center" }, 3: { cellWidth: 22, halign: "right", fontStyle: "bold" } },
      didParseCell: (c) => { if (c.section === "body" && altre[c.row.index]?.tipo_riga === "nota") { c.cell.styles.fontStyle = "bold"; c.cell.styles.fontSize = 8.5; c.cell.styles.textColor = GRIGIO; } },
      didDrawCell: (c) => {
        if (c.section === "body" && c.column.index === 0 && altre[c.row.index]?.tipo_riga !== "nota") {
          doc.setDrawColor(...INCHIOSTRO); doc.setLineWidth(0.3); doc.rect(c.cell.x + 2.2, c.cell.y + 1.6, 4, 4);
        }
      },
    });
  }

  piePagina(doc, "Scheda di lavorazione - uso interno, senza prezzi", titolo);
  return doc;
}
