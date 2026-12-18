/**
 * Stampa del preventivo di Progettazione.
 *
 * - «cliente»: lo stesso documento ufficiale del Gestionale (intestazione con i dati dell'azienda,
 *   riquadro del destinatario, righe, totali, piè di pagina), costruito dalle stesse voci che
 *   finiscono nel preventivo del Gestionale: così la stampa e il documento numerato coincidono.
 * - «interno»: foglio di lavoro con i costi reparto per reparto, con la stessa intestazione.
 */
import { FONT_PDF, preparaFontPdf } from "@/lib/gestionale/font-pdf";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { eur, num } from "@/lib/format";
import { pieceTitle } from "@/lib/confection";
import { getProductWorks } from "@/components/calculator/types";
import { DEPT_LABEL } from "@/lib/produzione/types";
import { elencoAliquote, type AliquotaIva, type Intestatario } from "@/lib/gestionale/documenti";
import { haSconti, totaliScontati } from "@/lib/sconti";
import { leggiAzienda, logoAzienda } from "@/lib/gestionale/azienda";
import { preventivoDaProgettazione, type RiepilogoProgetto } from "@/lib/gestionale/da-progettazione";
import { creaPdfDocumento, intestazioneAzienda, nomeFilePdf, piePagina, posizioneTotali, STILE_PDF, titoloStampa, type DatiStampa } from "@/lib/gestionale/stampa-pdf";
import { AZIENDA_VUOTA, type DatiAzienda } from "@/lib/gestionale/fattura-pa";

export type QuoteMode = "cliente" | "interno";
/** Il riepilogo del progetto, lo stesso che alimenta il preventivo del Gestionale. */
export type QuoteInput = RiepilogoProgetto;
export type DeptForQuote = RiepilogoProgetto["departments"][number];

const { INCHIOSTRO, GRIGIO, FONDO, MARGINE, LARGHEZZA } = STILE_PDF;
const eurStr = (n: number) => eur(n).replace(/\u00A0/g, " ");
const oggiIso = () => new Date().toISOString().slice(0, 10);

/**
 * I dati del preventivo da stampare per il cliente: righe, oggetto e IVA del progetto.
 * Se l'aliquota del progetto non è tra quelle del Gestionale si stampa lo stesso,
 * con un'aliquota costruita al momento: la stampa non tocca il database.
 */
export function datiStampaPreventivo(input: QuoteInput, aliquote: AliquotaIva[], data = oggiIso()): DatiStampa {
  const p = preventivoDaProgettazione(input, aliquote);
  let elenco = aliquote;
  let righe = p.righe;
  if (p.aliquotaMancante != null) {
    const finta: AliquotaIva = {
      id: "iva-stampa-preventivo",
      codice: `IVA ${num(p.aliquotaMancante, 1)}%`,
      descrizione: `IVA ${num(p.aliquotaMancante, 1)}%`,
      percentuale: p.aliquotaMancante,
      natura: null,
    };
    elenco = [...aliquote, finta];
    righe = righe.map((r) => (r.tipo_riga === "nota" ? r : { ...r, aliquota_id: finta.id }));
  }
  return {
    tipo: "preventivo",
    numero: null, anno: null, serie: "", data, accompagnatoria: false,
    cliente: {},
    oggetto: p.oggetto,
    produzione: null, ordine_cliente_tipo: null, riferimento_esterno: null, data_esterna: null,
    cig: null, cup: null, pagamento: null,
    validita_giorni: 30,
    consegna_prevista: null, destinazione: null, causale_trasporto: null, aspetto_beni: null,
    colli: null, peso_kg: null, vettore: null, porto: null,
    note: null,
    esigibilita_iva: "I",
    bollo_virtuale: false,
    righe,
    aliquote: elenco,
    condizione: null,
    percorso: [],
  };
}

/** Le righe di costo di un reparto per la stampa interna: vendite, materiali, pezzi, lavorazioni, trasporti. */
function righeInterne(d: DeptForQuote): string[][] {
  const righe: string[][] = [];
  for (const v of d.vendite ?? []) {
    if (!(v.quantita > 0)) continue;
    const costo = v.quantita * (Number(v.prezzo) || 0);
    righe.push([
      [v.nome || "Vendita", v.variante].filter(Boolean).join(" — "),
      `${num(v.quantita, 2)} ${v.um ?? ""}`.trim(),
      eurStr(Number(v.prezzo) || 0), eurStr(costo), eurStr(costo),
    ]);
  }
  for (const v of d.voci ?? []) {
    if (!(v.quantita > 0) || !(v.prezzo > 0)) continue;
    righe.push([v.descrizione, `${num(v.quantita, 2)} ${v.um ?? ""}`.trim(), eurStr(v.prezzo / v.quantita), eurStr(v.prezzo), eurStr(v.prezzo)]);
  }
  const st = d.state;
  if (!st) return righe;
  for (const m of st.materials ?? []) {
    const costo = m.quantity * m.unitCost;
    if (costo <= 0) continue;
    righe.push([m.name || "Materiale", `${num(m.quantity, 2)} ${m.unit || ""}`.trim(), eurStr(m.unitCost), eurStr(costo), eurStr(costo)]);
  }
  for (const p of st.pieces ?? []) {
    const copie = Number(p.quantity) || 1;
    const dim = `${num(p.width, 1)}×${num(p.height, 1)} ${p.dimUnit}`;
    righe.push([`${pieceTitle(p).toLocaleUpperCase("it-IT")} — ${dim}${p.color ? ` · ${p.color}` : ""}`, `${copie} pz`, "", "", ""]);
  }
  for (const op of st.operations ?? []) {
    const costo = op.quantity * op.rate;
    if (costo <= 0) continue;
    righe.push([op.name || "Lavorazione", `${num(op.quantity, 2)} ${op.mode === "ora" ? "h" : op.unit}`.trim(), eurStr(op.rate), eurStr(costo), eurStr(costo)]);
  }
  for (const t of st.transports ?? []) {
    const costo = t.quantity * t.unitCost;
    if (costo <= 0) continue;
    righe.push([t.description || "Trasporto", num(t.quantity, 2), eurStr(t.unitCost), eurStr(costo), eurStr(costo)]);
  }
  return righe;
}

/** Foglio interno: i costi reparto per reparto, con l'intestazione dell'azienda. */
async function pdfInterno(input: QuoteInput, azienda: DatiAzienda, logo: string | null): Promise<jsPDF> {
  const doc = new jsPDF({ putOnlyUsedFonts: true, unit: "mm", format: "a4" });
  await preparaFontPdf(doc);
  const stile = (peso: "normal" | "bold", corpo: number, colore: [number, number, number] = INCHIOSTRO) => {
    doc.setFont(FONT_PDF, peso); doc.setFontSize(corpo); doc.setTextColor(...colore);
  };
  let y = intestazioneAzienda(doc, azienda, logo);

  doc.setFillColor(...INCHIOSTRO);
  doc.rect(MARGINE, y, LARGHEZZA, 9, "F");
  stile("bold", 11.5, [255, 255, 255]);
  doc.text(`PREVENTIVO INTERNO - ${new Date().toLocaleDateString("it-IT")}`, MARGINE + 3, y + 6.1);
  y += 13;

  stile("bold", 12);
  doc.text(input.jobName || "Progetto", MARGINE, y);
  stile("normal", 8.5, GRIGIO);
  const sotto = [
    input.quantity > 1 ? `${input.quantity} pz` : "",
    input.applyVat ? `IVA ${num(input.vat, 1)}%` : "senza IVA",
  ].filter(Boolean).join(" · ");
  doc.text(sotto, MARGINE + LARGHEZZA, y, { align: "right" });
  y += 7;

  let costoTotale = 0;
  let prezzoTotale = 0;
  for (const d of input.departments) {
    const righe = righeInterne(d);
    if (righe.length === 0 && d.totals.total <= 0) continue;
    const totaleFinale = d.totals.total;
    costoTotale += d.totals.total;
    prezzoTotale += totaleFinale;
    if (y > 250) { doc.addPage(); y = MARGINE; }
    doc.setFillColor(...INCHIOSTRO);
    doc.rect(MARGINE, y, LARGHEZZA, 8, "F");
    stile("bold", 10, [255, 255, 255]);
    doc.text(d.label.toUpperCase(), MARGINE + 3, y + 5.5);
    doc.text(eurStr(totaleFinale), MARGINE + LARGHEZZA - 3, y + 5.5, { align: "right" });
    y += 8;
    autoTable(doc, {
      startY: y,
      head: [["Descrizione", "Q.tà", "€/u", "Costo", "Prezzo cliente"]],
      // un reparto può avere un totale senza voci dettagliate: il costo si mostra comunque
      body: righe.length > 0 ? righe : [["Totale del reparto", "", "", eurStr(d.totals.total), eurStr(totaleFinale)]],
      theme: "plain",
      styles: { font: FONT_PDF, fontSize: 9, textColor: INCHIOSTRO, cellPadding: { top: 1.6, bottom: 1.6, left: 1.5, right: 1.5 }, lineColor: [205, 212, 214], lineWidth: { bottom: 0.15 }, valign: "top" },
      headStyles: { fillColor: FONDO, fontStyle: "bold", fontSize: 8, textColor: INCHIOSTRO, lineWidth: 0 },
      columnStyles: { 1: { halign: "right", cellWidth: 20 }, 2: { halign: "right", cellWidth: 20 }, 3: { halign: "right", cellWidth: 24 }, 4: { halign: "right", cellWidth: 28 } },
      margin: { left: MARGINE, right: MARGINE, bottom: 27 },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 5;
  }

  /* Lavorazioni di prodotto (decorazione, assemblaggio, ignifugazione...) */
  const lavorazioni: string[][] = [];
  let costoLavorazioni = 0;
  for (const sp of input.subProjects ?? []) {
    for (const w of getProductWorks(sp)) {
      const ore = Number(w.hours) || 0;
      const tariffa = Number(w.hourlyCost) || 0;
      const costo = ore * tariffa;
      if (costo <= 0) continue;
      costoLavorazioni += costo;
      lavorazioni.push([
        `${sp.name} — ${w.name || "Lavorazione"} (${DEPT_LABEL[w.dept as keyof typeof DEPT_LABEL] ?? w.dept})`,
        `${num(ore, 1)} h`, eurStr(tariffa), eurStr(costo), eurStr(costo),
      ]);
    }
  }
  if (lavorazioni.length > 0) {
    const finale = costoLavorazioni;
    costoTotale += costoLavorazioni;
    prezzoTotale += finale;
    if (y > 240) { doc.addPage(); y = MARGINE; }
    doc.setFillColor(...INCHIOSTRO);
    doc.rect(MARGINE, y, LARGHEZZA, 8, "F");
    stile("bold", 10, [255, 255, 255]);
    doc.text("LAVORAZIONI PRODOTTO", MARGINE + 3, y + 5.5);
    doc.text(eurStr(finale), MARGINE + LARGHEZZA - 3, y + 5.5, { align: "right" });
    y += 8;
    autoTable(doc, {
      startY: y,
      head: [["Descrizione", "Ore", "€/h", "Costo", "Prezzo cliente"]],
      body: lavorazioni,
      theme: "plain",
      styles: { font: FONT_PDF, fontSize: 9, textColor: INCHIOSTRO, cellPadding: { top: 1.6, bottom: 1.6, left: 1.5, right: 1.5 }, lineColor: [205, 212, 214], lineWidth: { bottom: 0.15 }, valign: "top" },
      headStyles: { fillColor: FONDO, fontStyle: "bold", fontSize: 8, textColor: INCHIOSTRO, lineWidth: 0 },
      columnStyles: { 1: { halign: "right", cellWidth: 20 }, 2: { halign: "right", cellWidth: 20 }, 3: { halign: "right", cellWidth: 24 }, 4: { halign: "right", cellWidth: 28 } },
      margin: { left: MARGINE, right: MARGINE, bottom: 27 },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 5;
  }

  /* Totali */
  // gli stessi sconti del preventivo: per reparto e poi sul totale
  const scontati = totaliScontati(input.departments.map((d) => ({ key: d.key, totale: d.totals.total })), costoLavorazioni, input.sconti);
  const netto = haSconti(input.sconti) ? scontati.netto : prezzoTotale;
  const sconto = prezzoTotale - netto;
  const iva = input.applyVat ? netto * (input.vat / 100) : 0;
  const totale = netto + iva;
  const voci: [string, string, boolean][] = [
    ["Costo interno", eurStr(costoTotale), false],
    ...(sconto > 0.004 ? [["Prezzo pieno", eurStr(prezzoTotale), false], ["Sconti", `- ${eurStr(sconto)}`, false]] as [string, string, boolean][] : []),
    ["Imponibile", eurStr(netto), false],
    ...(input.applyVat ? [[`IVA ${num(input.vat, 1)}%`, eurStr(iva), false] as [string, string, boolean]] : []),
    ["TOTALE", eurStr(totale), true],
    ...(input.quantity > 1 ? [[`Cadauno (${input.quantity} pz)`, eurStr(totale / input.quantity), false] as [string, string, boolean]] : []),
  ];
  const altezza = voci.length * 5.4 + 4;
  y = posizioneTotali(doc, y, altezza);
  const xTot = MARGINE + LARGHEZZA - 84;
  doc.setFillColor(...FONDO);
  doc.rect(xTot, y, 84, altezza, "F");
  let yv = y + 5.6;
  for (const [nome, valore, forte] of voci) {
    stile(forte ? "bold" : "normal", forte ? 10 : 9);
    doc.text(nome, xTot + 3, yv);
    doc.text(valore, xTot + 81, yv, { align: "right" });
    yv += 5.4;
  }

  piePagina(doc, "Documento interno: non consegnare al cliente.", input.jobName || "Preventivo interno");
  return doc;
}

const nomeInterno = (input: QuoteInput) =>
  `Preventivo-interno_${(input.jobName || "progetto").replace(/[^\w-]+/g, "-").replace(/^-|-$/g, "")}.pdf`;

/**
 * Stampa il preventivo del progetto. Carica da sola i dati dell'azienda, il logo e le aliquote:
 * se qualcosa non si legge, la stampa esce comunque, con quello che c'è.
 */
export async function generateQuotePdf(input: QuoteInput, mode: QuoteMode): Promise<void> {
  // la stampa non deve restare appesa a una lettura lenta: dopo qualche secondo si stampa con quello che c'è
  const conRipiego = <T,>(p: Promise<T>, ripiego: T, ms = 4000): Promise<T> =>
    Promise.race([p.catch(() => ripiego), new Promise<T>((ok) => setTimeout(() => ok(ripiego), ms))]);
  const [azienda, logo, aliquote] = await Promise.all([
    conRipiego(leggiAzienda(), { ...AZIENDA_VUOTA }),
    conRipiego(logoAzienda(), null as string | null),
    mode === "cliente" ? conRipiego(elencoAliquote(), [] as AliquotaIva[]) : Promise.resolve([] as AliquotaIva[]),
  ]);
  if (mode === "interno") {
    (await pdfInterno(input, azienda, logo)).save(nomeInterno(input));
    return;
  }
  const dati = datiStampaPreventivo(input, aliquote);
  (await creaPdfDocumento(azienda, dati, logo)).save(nomeFilePdf(dati));
}

/**
 * Il preventivo per il cliente com'è adesso, senza numero: i byte da mostrare in anteprima
 * prima di dargli il numero. Con il cliente scelto compare anche il destinatario.
 */
export async function pdfAnteprimaCliente(input: QuoteInput, aliquote: AliquotaIva[], cliente?: Intestatario | null): Promise<{ byte: Uint8Array; nomeFile: string }> {
  const [azienda, logo] = await Promise.all([leggiAzienda().catch(() => ({ ...AZIENDA_VUOTA })), logoAzienda().catch(() => null)]);
  const dati = { ...datiStampaPreventivo(input, aliquote), cliente: cliente ?? {} };
  return { byte: new Uint8Array((await creaPdfDocumento(azienda, dati, logo)).output("arraybuffer")), nomeFile: nomeFilePdf(dati) };
}

export { titoloStampa };
