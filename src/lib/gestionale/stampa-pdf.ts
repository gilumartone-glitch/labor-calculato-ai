/**
 * Stampa PDF dei documenti del Gestionale: preventivo, conferma d'ordine / proforma, DDT,
 * fattura (copia di cortesia), nota di credito, bolla di carico.
 * Una sola impaginazione per tutti: cambiano il titolo, le colonne e i riquadri in fondo.
 */
import { FONT_PDF, preparaFontPdf } from "./font-pdf";
import jsPDF from "jspdf";
import { eTrasporto } from "./trasporto";
import autoTable from "jspdf-autotable";
import {
  calcolaTotali, importoRiga, numeroDocumento, testoPercorso,
  type AliquotaIva, type Intestatario, type PassoPercorso, type RigaBozza, type TipoDocumento,
} from "./documenti";
import { anteprimaScadenze, type CondizionePagamento } from "./scadenzario";
import { testoLatino, type DatiAzienda, type EsigibilitaIva } from "./fattura-pa";
import { conDisegno, leggiSchede } from "./scheda-tecnica";
import { sezioneSchede } from "./scheda-pdf";
import { loghi } from "./loghi";
import { creaQr } from "./qr";
import { nomeMetodo, type PagaOnline } from "./pagamento-online";

export type DatiStampa = {
  tipo: TipoDocumento;
  numero: number | null;
  anno: number | null;
  serie: string;
  data: string;
  accompagnatoria: boolean;
  cliente: Intestatario;
  oggetto: string | null;
  produzione: string | null;
  ordine_cliente_tipo: string | null;
  riferimento_esterno: string | null;
  data_esterna: string | null;
  cig: string | null;
  cup: string | null;
  pagamento: string | null;
  validita_giorni: number | null;
  consegna_prevista: string | null;
  destinazione: string | null;
  causale_trasporto: string | null;
  aspetto_beni: string | null;
  colli: number | null;
  peso_kg: number | null;
  vettore: string | null;
  porto: string | null;
  note: string | null;
  esigibilita_iva: EsigibilitaIva;
  bollo_virtuale: boolean;
  righe: RigaBozza[];
  aliquote: AliquotaIva[];
  condizione: Pick<CondizionePagamento, "descrizione" | "rate" | "fine_mese" | "modalita"> | null;
  percorso: PassoPercorso[];
  /** Conferma d'ordine: il collegamento per pagare online (o la nota che è già stato pagato). Lo prepara `preparaPagamento`. */
  pagaOnline?: PagaOnline | null;
};

const TITOLO: Record<TipoDocumento, string> = {
  preventivo: "PREVENTIVO",
  ordine: "CONFERMA D'ORDINE / FATTURA PROFORMA",
  ddt: "DOCUMENTO DI TRASPORTO",
  fattura: "FATTURA",
  nota_credito: "NOTA DI CREDITO",
  bolla_carico: "BOLLA DI CARICO",
  fattura_fornitore: "FATTURA FORNITORE",
  nota_credito_fornitore: "NOTA DI CREDITO DEL FORNITORE",
};
const NOME_FILE: Record<TipoDocumento, string> = {
  preventivo: "Preventivo", ordine: "Conferma-ordine", ddt: "DDT", fattura: "Fattura", nota_credito: "Nota-di-credito",
  bolla_carico: "Bolla-di-carico", fattura_fornitore: "Fattura-fornitore", nota_credito_fornitore: "Nota-di-credito-fornitore",
};

const INCHIOSTRO: [number, number, number] = [18, 46, 54];
const GRIGIO: [number, number, number] = [110, 120, 124];
const FONDO: [number, number, number] = [238, 242, 243];
const MARGINE = 14;
const LARGHEZZA = 210 - MARGINE * 2;
// Indirizzi della stampa: non cambiano i dati fiscali usati nell'XML.
const INDIRIZZO_STAMPA = "Via G. Bonito 54 - 80026 - Casoria (Na)";
const SEDE_LEGALE_STAMPA = "Sede Legale Via E. De Filippo 11 - 80013 - Casalnuovo di Napoli (Na)";
const FONDO_PAGINA = 270;

const dataIt = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");
// "always": il punto delle migliaia anche a quattro cifre (1.035,00), che in italiano di norma si omette
const SEMPRE = { useGrouping: "always" } as unknown as Intl.NumberFormatOptions;
const euro = (n: number) => `${n.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2, ...SEMPRE })} €`;
const quantita = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 3 });
const prezzo = (n: number) => n.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 4, ...SEMPRE });
/** I caratteri standard del PDF non hanno virgolette tipografiche, lineette lunghe, emoji: si traducono. */
const t = (s: string | null | undefined, max = 2000) => testoLatino(s, max);
const righeDiTesto = (s: string | null | undefined): string[] => (s ?? "").split(/\r?\n/).map((r) => t(r)).filter((r, i, a) => r !== "" || (i > 0 && i < a.length - 1));

/** Titolo completo: «FATTURA ACCOMPAGNATORIA n. 12/2027 del 15/01/2027». */
export function titoloStampa(d: Pick<DatiStampa, "tipo" | "numero" | "anno" | "serie" | "data" | "accompagnatoria">): string {
  const nome = d.tipo === "fattura" && d.accompagnatoria ? "FATTURA ACCOMPAGNATORIA" : TITOLO[d.tipo];
  return d.numero == null ? `${nome} - BOZZA del ${dataIt(d.data)}` : `${nome} n. ${numeroDocumento(d)} del ${dataIt(d.data)}`;
}

/** Nome del file: «Preventivo_45-2026_Teatro-Prova-srl.pdf». */
export function nomeFilePdf(d: Pick<DatiStampa, "tipo" | "numero" | "anno" | "serie" | "cliente">): string {
  const numero = d.numero == null ? "bozza" : numeroDocumento(d).replace(/\//g, "-");
  const cliente = t(d.cliente.ragione_sociale, 60).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return [NOME_FILE[d.tipo], numero, cliente].filter(Boolean).join("_") + ".pdf";
}

/** I riferimenti stampati su ogni documento: gli stessi dati che vanno in fattura elettronica. */
export function riferimentiStampa(d: DatiStampa): [string, string][] {
  const ordine = [t(d.ordine_cliente_tipo), t(d.riferimento_esterno)].filter(Boolean).join(" ");
  const passivo = d.tipo === "bolla_carico" || d.tipo === "fattura_fornitore" || d.tipo === "nota_credito_fornitore";
  const voci: [string, string][] = [
    [passivo ? "Documento fornitore" : "Ordine cliente", ordine ? `${ordine}${d.data_esterna ? ` del ${dataIt(d.data_esterna)}` : ""}` : ""],
    ["Produzione", t(d.produzione)],
    ["CIG", t(d.cig)],
    ["CUP", t(d.cup)],
    ["Riferimenti", testoPercorso(d.percorso)],
    ["Pagamento", d.tipo === "ddt" || d.tipo === "bolla_carico" ? "" : t(d.condizione?.descrizione ?? d.pagamento)],
    ["Validità offerta", d.tipo === "preventivo" && d.validita_giorni ? `${d.validita_giorni} giorni` : ""],
    ["Consegna prevista", d.tipo === "ordine" ? dataIt(d.consegna_prevista) : ""],
  ];
  return voci.filter(([, v]) => v !== "");
}

const senzaPrezzi = (tipo: TipoDocumento) => tipo === "ddt" || tipo === "bolla_carico";
const conTrasporto = (d: Pick<DatiStampa, "tipo" | "accompagnatoria">) => d.tipo === "ddt" || (d.tipo === "fattura" && d.accompagnatoria);

/** Il simbolo di un canale (WhatsApp, Facebook, Instagram), disegnato a mano in un quadrato di lato `l` da (x, y). */
function simboloCanale(doc: jsPDF, quale: "whatsapp" | "facebook" | "instagram", x: number, y: number, l: number): void {
  const cx = x + l / 2, cy = y + l / 2, r = l / 2;
  if (quale === "facebook") {
    doc.setFillColor(24, 119, 242); doc.circle(cx, cy, r, "F");
    doc.setFont(FONT_PDF, "bold"); doc.setFontSize(l * 2.5); doc.setTextColor(255, 255, 255);
    doc.text("f", cx + l * 0.04, cy + l * 0.36, { align: "center" });
  } else if (quale === "instagram") {
    doc.setFillColor(225, 48, 108); doc.roundedRect(x, y, l, l, l * 0.28, l * 0.28, "F");
    doc.setDrawColor(255, 255, 255); doc.setLineWidth(l * 0.085);
    doc.roundedRect(x + l * 0.2, y + l * 0.2, l * 0.6, l * 0.6, l * 0.17, l * 0.17, "S");
    doc.circle(cx, cy, l * 0.155, "S");
    doc.setFillColor(255, 255, 255); doc.circle(x + l * 0.685, y + l * 0.315, l * 0.045, "F");
  } else {
    doc.setFillColor(37, 211, 102); doc.circle(cx, cy, r, "F");
    // la codina del fumetto, in basso a sinistra
    doc.triangle(x + l * 0.02, y + l * 0.98, x + l * 0.12, y + l * 0.62, x + l * 0.4, y + l * 0.9, "F");
    // la cornetta: due capi tondi uniti da un tratto curvo
    doc.setDrawColor(255, 255, 255); doc.setLineWidth(l * 0.13); doc.setLineCap("round");
    doc.line(cx - l * 0.17, cy - l * 0.2, cx - l * 0.14, cy - l * 0.02);
    doc.line(cx - l * 0.14, cy - l * 0.02, cx + l * 0.02, cy + l * 0.14);
    doc.line(cx + l * 0.02, cy + l * 0.14, cx + l * 0.2, cy + l * 0.17);
    doc.setLineCap("butt");
  }
}

/** Logo e dati dell'azienda in testa alla pagina. Restituisce la quota da cui proseguire. */
export function intestazioneAzienda(doc: jsPDF, azienda: DatiAzienda, logo?: string | null): number {
  let y = MARGINE;
  const stile = (peso: "normal" | "bold", corpo: number, colore: [number, number, number] = INCHIOSTRO) => {
    doc.setFont(FONT_PDF, peso); doc.setFontSize(corpo); doc.setTextColor(...colore);
  };
  let xAzienda = MARGINE;
  if (logo) {
    try { doc.addImage(logo, "PNG", MARGINE, y, 24, 24); xAzienda = MARGINE + 28; } catch { /* senza logo */ }
  }
  // accanto al marchio, la scritta «TECNOFRA»: centrata sull'altezza del marchio
  if (loghi.scritta) {
    try {
      const p = doc.getImageProperties(loghi.scritta);
      const larga = 46, alta = (larga * p.height) / p.width;
      doc.addImage(loghi.scritta, "PNG", xAzienda, y + (24 - alta) / 2, larga, alta);
      xAzienda += larga + 6;
    } catch { /* senza scritta */ }
  }
  const destra = MARGINE + LARGHEZZA;
  const largTesto = destra - xAzienda;
  stile("normal", 7.8, GRIGIO);
  const fiscale = [
    azienda.partita_iva.trim() ? `P.IVA ${azienda.partita_iva.trim()}` : "",
    azienda.codice_fiscale.trim() && azienda.codice_fiscale.trim() !== azienda.partita_iva.trim() ? `C.F. ${azienda.codice_fiscale.trim()}` : "",
    azienda.rea_numero.trim() ? `REA ${azienda.rea_ufficio.trim().toUpperCase()}-${azienda.rea_numero.trim()}` : "",
    azienda.capitale_sociale.trim() ? `Cap. soc. ${azienda.capitale_sociale.trim()} €` : "",
  ].filter(Boolean).join(" · ");
  const contatti = [azienda.telefono.trim() ? `Tel. ${azienda.telefono.trim()}` : "", azienda.email.trim()].filter(Boolean).join(" · ");
  const rete = [(azienda.sito ?? "").trim(), (azienda.pec ?? "").trim() ? `PEC ${(azienda.pec ?? "").trim()}` : ""].filter(Boolean).join(" · ");
  const righe = [INDIRIZZO_STAMPA, fiscale, contatti, rete]
    .filter(Boolean).flatMap((riga) => doc.splitTextToSize(riga, largTesto) as string[]);
  righe.forEach((riga, i) => doc.text(riga, destra, y + 4.6 + i * 3.7, { align: "right" }));
  // Ogni fila dei canali termina sullo stesso bordo destro del testo.
  const canali = ([["whatsapp", azienda.whatsapp], ["facebook", azienda.facebook], ["instagram", azienda.instagram]] as const)
    .map(([quale, v]) => [quale, t(v ?? "", 40)] as const).filter(([, v]) => v);
  const file: { quale: "whatsapp" | "facebook" | "instagram"; testo: string; larghezza: number }[][] = [];
  let largFila = 0;
  for (const [quale, v] of canali) {
    const testo = (doc.splitTextToSize(v, Math.max(10, largTesto - 4.2)) as string[]).join(" ");
    const larghezza = 4.2 + doc.getTextWidth(testo);
    if (!file.length || (largFila + 5 + larghezza > largTesto && file[file.length - 1].length)) {
      file.push([]); largFila = 0;
    }
    file[file.length - 1].push({ quale, testo, larghezza });
    largFila += (largFila ? 5 : 0) + larghezza;
  }
  file.forEach((fila, i) => {
    const yc = y + 4.6 + righe.length * 3.7 + 1 + i * 5;
    let x = destra - fila.reduce((somma, c) => somma + c.larghezza, 0) - (fila.length - 1) * 5;
    for (const { quale, testo, larghezza } of fila) {
      simboloCanale(doc, quale, x, yc - 2.5, 3.2);
      stile("normal", 7.8, GRIGIO);
      doc.text(testo, x + larghezza, yc, { align: "right" });
      x += larghezza + 5;
    }
  });
  // L'intestazione rimane alta almeno quanto il marchio.
  y += Math.max(28, 4.6 + righe.length * 3.7 + file.length * 5 + 3);

  return y;
}

/** Riga e numero di pagina in fondo a ogni pagina. */
export function piePagina(doc: jsPDF, sinistra: string, destra: string): void {
  const pagine = doc.getNumberOfPages();
  for (let p = 1; p <= pagine; p++) {
    doc.setPage(p);
    doc.setDrawColor(...INCHIOSTRO); doc.setLineWidth(0.3);
    doc.line(MARGINE, 273, MARGINE + LARGHEZZA, 273);
    doc.setFont(FONT_PDF, "normal"); doc.setFontSize(7.5); doc.setTextColor(...GRIGIO);
    doc.setFont(FONT_PDF, "bold");
    doc.text("Tecnofra srls", MARGINE, 277);
    doc.setFont(FONT_PDF, "normal");
    doc.text(SEDE_LEGALE_STAMPA, MARGINE, 281);
    if (sinistra) doc.text(sinistra, MARGINE, 285);
    doc.text(`${destra} · pag. ${p} di ${pagine}`, MARGINE + LARGHEZZA, 297 - 8, { align: "right" });
  }
}

/** Il blocco conclusivo resta in basso sull'ultima pagina, senza invadere la calce. */
export function posizioneTotali(doc: jsPDF, fineCorpo: number, altezza: number): number {
  const inizio = FONDO_PAGINA - altezza - 4;
  if (fineCorpo > inizio) doc.addPage();
  return inizio;
}

export const STILE_PDF = { INCHIOSTRO, GRIGIO, FONDO, MARGINE, LARGHEZZA, FONDO_PAGINA };

/** Quanto resta da pagare al cliente: il totale, o il solo imponibile con la scissione dei pagamenti. È l'importo delle scadenze e del pagamento online. */
export function daPagareDi(d: Pick<DatiStampa, "tipo" | "righe" | "aliquote" | "esigibilita_iva">): number {
  const tot = calcolaTotali(d.righe, d.aliquote);
  const split = d.esigibilita_iva === "S" && (d.tipo === "fattura" || d.tipo === "nota_credito" || d.tipo === "ordine" || d.tipo === "preventivo");
  return split ? tot.imponibile : tot.totale;
}

/** Codice QR disegnato a rettangoli, col margine chiaro che serve ai lettori. */
function disegnaQr(doc: jsPDF, testo: string, x: number, y: number, lato: number): boolean {
  let moduli: boolean[][];
  try { moduli = creaQr(testo); } catch { return false; }   // indirizzo troppo lungo: resta il collegamento scritto
  const passo = lato / (moduli.length + 4);
  doc.setFillColor(255, 255, 255); doc.rect(x, y, lato, lato, "F");
  doc.setFillColor(0, 0, 0);
  moduli.forEach((riga, r) => {
    for (let c = 0; c < riga.length; c++) {
      if (!riga[c]) continue;
      let fine = c;
      while (fine + 1 < riga.length && riga[fine + 1]) fine++;
      doc.rect(x + (c + 2) * passo, y + (r + 2) * passo, (fine - c + 1) * passo, passo * 1.02, "F");
      c = fine;
    }
  });
  return true;
}

export async function creaPdfDocumento(azienda: DatiAzienda, d: DatiStampa, logo?: string | null): Promise<jsPDF> {
  const doc = new jsPDF({ putOnlyUsedFonts: true, unit: "mm", format: "a4" });
  await preparaFontPdf(doc);
  const fondoPagina = FONDO_PAGINA;
  let y = MARGINE;
  const spazio = (serve: number) => { if (y + serve > fondoPagina) { doc.addPage(); y = MARGINE; } };
  const stile = (peso: "normal" | "bold", corpo: number, colore: [number, number, number] = INCHIOSTRO) => {
    doc.setFont(FONT_PDF, peso); doc.setFontSize(corpo); doc.setTextColor(...colore);
  };

  y = intestazioneAzienda(doc, azienda, logo);

  /* ---- Titolo ---- */
  doc.setFillColor(...INCHIOSTRO);
  doc.rect(MARGINE, y, LARGHEZZA, 9, "F");
  stile("bold", 11.5, [255, 255, 255]);
  doc.text(titoloStampa(d), MARGINE + 3, y + 6.1);
  y += 13;

  /* ---- Cliente e riferimenti, affiancati ---- */
  const c = d.cliente;
  const passivo = d.tipo === "bolla_carico" || d.tipo === "fattura_fornitore" || d.tipo === "nota_credito_fornitore";
  const colSx = MARGINE; const colDx = MARGINE + LARGHEZZA / 2 + 3; const largCol = LARGHEZZA / 2 - 3;
  const yBlocchi = y;
  stile("normal", 7.5, GRIGIO);
  doc.text(passivo ? "FORNITORE" : "SPETT.LE", colSx, y);
  let ySx = y + 5;
  stile("bold", 10.5);
  for (const riga of doc.splitTextToSize(t(c.ragione_sociale, 120) || "—", largCol)) { doc.text(riga, colSx, ySx); ySx += 4.8; }
  stile("normal", 9);
  const cliente = [
    t(c.indirizzo),
    [c.cap ?? "", t(c.citta), c.provincia ? `(${c.provincia})` : "", c.nazione && c.nazione !== "IT" ? c.nazione : ""].filter(Boolean).join(" "),
    [c.partita_iva ? `P.IVA ${c.partita_iva}` : "", c.codice_fiscale && c.codice_fiscale !== c.partita_iva ? `C.F. ${c.codice_fiscale}` : ""].filter(Boolean).join(" · "),
    [c.codice_sdi ? `Cod. destinatario ${c.codice_sdi}` : "", c.pec ? `PEC ${c.pec}` : ""].filter(Boolean).join(" · "),
  ].filter(Boolean);
  for (const voce of cliente) for (const riga of doc.splitTextToSize(voce, largCol)) { doc.text(riga, colSx, ySx); ySx += 4.3; }
  if (t(d.destinazione)) {
    ySx += 2;
    stile("normal", 7.5, GRIGIO); doc.text("DESTINAZIONE DELLA MERCE", colSx, ySx); ySx += 4.3;
    stile("normal", 9);
    for (const voce of righeDiTesto(d.destinazione)) for (const riga of doc.splitTextToSize(voce, largCol)) { doc.text(riga, colSx, ySx); ySx += 4.3; }
  }

  let yDx = yBlocchi;
  const riferimenti = riferimentiStampa(d);
  if (riferimenti.length > 0) {
    stile("normal", 7.5, GRIGIO);
    doc.text("RIFERIMENTI", colDx, yDx);
    yDx += 5;
    for (const [nome, valore] of riferimenti) {
      stile("normal", 8.5, GRIGIO); doc.text(nome, colDx, yDx);
      stile("normal", 9);
      const righe = doc.splitTextToSize(valore, largCol - 31);
      for (const riga of righe) { doc.text(riga, colDx + 31, yDx); yDx += 4.3; }
    }
  }
  y = Math.max(ySx, yDx) + 3;

  if (t(d.oggetto)) {
    stile("normal", 7.5, GRIGIO); doc.text("OGGETTO", MARGINE, y); y += 4.6;
    stile("bold", 10);
    for (const riga of doc.splitTextToSize(t(d.oggetto), LARGHEZZA)) { doc.text(riga, MARGINE, y); y += 4.8; }
    y += 2;
  }

  /* ---- Righe ---- */
  const soloQuantita = senzaPrezzi(d.tipo);
  const sconti = d.righe.some((r) => r.tipo_riga !== "nota" && r.sconto_pct > 0);
  // il trasporto non sta fra le descrizioni: ha la sua sezione sotto le righe
  const righeCorpo = d.righe.filter((r) => !eTrasporto(r));
  const trasporti = d.righe.filter(eTrasporto);
  const codici = righeCorpo.some((r) => t(r.codice));
  const ivaDi = (r: RigaBozza) => {
    const a = d.aliquote.find((x) => x.id === r.aliquota_id);
    return a ? (a.percentuale === 0 ? a.codice : `${quantita(a.percentuale)}%`) : "";
  };
  const offerta = d.tipo === "preventivo" || d.tipo === "ordine";
  const testa = [
    ...(codici ? ["Codice"] : []), "Descrizione", "UM", "Q.tà",
    // l'aliquota riga per riga serve in fattura, dove può cambiare da riga a riga;
    // nelle offerte sta solo nei totali, che dicono già imponibile, IVA e totale
    ...(soloQuantita ? [] : ["Prezzo\nunitario", ...(sconti ? ["Sc. %"] : []), "Importo\ntotale", ...(offerta ? [] : ["IVA"])]),
  ];
  const corpo = righeCorpo.map((r) => {
    const nota = r.tipo_riga === "nota";
    const descrizione = [t(r.descrizione), ...righeDiTesto(r.dettagli).map((x) => `   ${x}`)].filter(Boolean).join("\n");
    return [
      ...(codici ? [nota ? "" : t(r.codice, 20)] : []),
      descrizione,
      nota ? "" : t(r.um, 6),
      nota ? "" : quantita(r.quantita),
      ...(soloQuantita ? [] : [
        nota ? "" : prezzo(r.prezzo_unitario),
        ...(sconti ? [nota || r.sconto_pct === 0 ? "" : quantita(r.sconto_pct)] : []),
        nota ? "" : euro(importoRiga(r)),
        ...(offerta ? [] : [nota ? "" : ivaDi(r)]),
      ]),
    ];
  });
  const iDescr = codici ? 1 : 0;
  const colonne: Record<number, { halign?: "right" | "center"; cellWidth?: number }> = {};
  if (codici) colonne[0] = { cellWidth: 23 };
  colonne[iDescr + 1] = { halign: "center", cellWidth: 10 };
  colonne[iDescr + 2] = { halign: "right", cellWidth: 15 };
  if (!soloQuantita) {
    let i = iDescr + 3;
    colonne[i++] = { halign: "right", cellWidth: 19 };
    if (sconti) colonne[i++] = { halign: "right", cellWidth: 11 };
    colonne[i++] = { halign: "right", cellWidth: 24 };
    if (!offerta) colonne[i++] = { halign: "center", cellWidth: 11 };
  }
  autoTable(doc, {
    startY: y,
    margin: { left: MARGINE, right: MARGINE, bottom: 27 },
    head: [testa],
    body: corpo.length > 0 ? corpo : [testa.map((_, i) => (i === iDescr ? "Nessuna riga" : ""))],
    theme: "plain",
    styles: { font: FONT_PDF, fontSize: 9, textColor: INCHIOSTRO, cellPadding: { top: 1.8, bottom: 1.8, left: 1.5, right: 1.5 }, lineColor: [205, 212, 214], lineWidth: { bottom: 0.15 }, valign: "top" },
    headStyles: { fillColor: FONDO, fontStyle: "bold", fontSize: 8, textColor: INCHIOSTRO, lineWidth: 0 },
    columnStyles: colonne,
    didParseCell: (cella) => {
      if (cella.section === "head") cella.cell.styles.halign = colonne[cella.column.index]?.halign ?? "left";
      // le note descrittive si riconoscono dal corsivo
      if (cella.section === "body" && righeCorpo[cella.row.index]?.tipo_riga === "nota") cella.cell.styles.fontStyle = "italic";
    },
  });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 5;

  /* ---- Trasporto: la spedizione col corriere, in un riquadro suo sotto le righe ---- */
  if (trasporti.length > 0) {
    const largTesto = LARGHEZZA - (soloQuantita ? 6 : 40);
    const blocchi = trasporti.map((r) => ({
      testo: [t(r.descrizione), ...righeDiTesto(r.dettagli)].filter(Boolean).flatMap((x) => doc.splitTextToSize(x, largTesto) as string[]),
      importo: importoRiga(r),
    }));
    const alto = 7 + blocchi.reduce((s, b) => s + b.testo.length * 4.2 + 1.5, 0) + 1;
    spazio(alto + 4);
    doc.setFillColor(...FONDO); doc.rect(MARGINE, y, LARGHEZZA, alto, "F");
    stile("bold", 8); doc.text("TRASPORTO", MARGINE + 3, y + 4.6);
    let yt = y + 9.4;
    for (const b of blocchi) {
      b.testo.forEach((riga, i) => { stile(i === 0 ? "bold" : "normal", 9); doc.text(riga, MARGINE + 3, yt + i * 4.2); });
      if (!soloQuantita) { stile("bold", 9.5); doc.text(euro(b.importo), MARGINE + LARGHEZZA - 3, yt, { align: "right" }); }
      yt += b.testo.length * 4.2 + 1.5;
    }
    y += alto + 5;
  }

  /* ---- Trasporto (DDT e fattura accompagnatoria) ---- */
  if (conTrasporto(d)) {
    spazio(46);
    const celle: [string, string][] = [
      ["Causale del trasporto", t(d.causale_trasporto)], ["Aspetto dei beni", t(d.aspetto_beni)],
      ["N. colli", d.colli != null ? String(d.colli) : ""], ["Peso (kg)", d.peso_kg != null ? quantita(d.peso_kg) : ""],
      ["Porto", t(d.porto)], ["Trasporto a cura di / Vettore", t(d.vettore)],
    ];
    const largCella = LARGHEZZA / 3;
    doc.setDrawColor(190, 198, 200); doc.setLineWidth(0.2);
    celle.forEach(([nome, valore], i) => {
      const x = MARGINE + (i % 3) * largCella; const yy = y + Math.floor(i / 3) * 12;
      doc.rect(x, yy, largCella, 12);
      stile("normal", 7, GRIGIO); doc.text(nome.toUpperCase(), x + 1.5, yy + 3.6);
      stile("normal", 9.5); doc.text(doc.splitTextToSize(valore, largCella - 3)[0] ?? "", x + 1.5, yy + 9);
    });
    y += 24;
    ["Data e ora del ritiro", "Firma del conducente", "Firma del destinatario"].forEach((nome, i) => {
      const x = MARGINE + i * largCella;
      doc.rect(x, y, largCella, 16);
      stile("normal", 7, GRIGIO); doc.text(nome.toUpperCase(), x + 1.5, y + 3.6);
    });
    y += 21;
  }

  /* ---- Note ---- */
  const note = righeDiTesto(d.note);
  if (note.length > 0) {
    spazio(12);
    stile("normal", 7.5, GRIGIO); doc.text("NOTE", MARGINE, y); y += 4.6;
    stile("normal", 9);
    for (const voce of note) for (const riga of doc.splitTextToSize(voce || " ", LARGHEZZA)) { spazio(5); doc.text(riga, MARGINE, y); y += 4.3; }
  }

  /* ---- Disegni e lavorazioni dei pezzi (non in fattura e nota di credito: lì le lavorazioni sono nel dettaglio delle righe) ---- */
  if (conDisegno(d.tipo)) {
    y = sezioneSchede(doc, d.righe.map((r) => ({ riga: t(r.descrizione, 60), schede: leggiSchede(r.schede_tecniche) })), y, { margine: MARGINE, larghezza: LARGHEZZA, fondoPagina });
  }

  /* ---- Totali e scadenze ---- */
  if (!soloQuantita) {
    const tot = calcolaTotali(d.righe, d.aliquote);
    const basi = new Map<string, number>();
    for (const r of d.righe) if (r.aliquota_id && r.tipo_riga !== "nota") basi.set(r.aliquota_id, (basi.get(r.aliquota_id) ?? 0) + importoRiga(r));
    const split = d.esigibilita_iva === "S" && (d.tipo === "fattura" || d.tipo === "nota_credito" || d.tipo === "ordine" || d.tipo === "preventivo");
    const bollo = d.bollo_virtuale && (d.tipo === "fattura" || d.tipo === "nota_credito");
    const daPagare = split ? tot.imponibile : tot.totale;
    const costoTrasporto = trasporti.reduce((s, r) => s + importoRiga(r), 0);
    const voci: [string, string, boolean][] = [
      // col trasporto si dice quanto è la merce e quanto la spedizione, poi l'imponibile che li somma
      ...(trasporti.length > 0 ? [["Merce e lavorazioni", euro(Math.round((tot.imponibile - costoTrasporto) * 100) / 100), false], ["Trasporto", euro(costoTrasporto), false]] as [string, string, boolean][] : []),
      [offerta ? "Imponibile (IVA esclusa)" : "Imponibile", euro(tot.imponibile), false],
    ];
    for (const [id, base] of basi) {
      const a = d.aliquote.find((x) => x.id === id);
      if (!a) continue;
      voci.push([a.percentuale === 0 ? t(a.descrizione, 60) : `IVA ${quantita(a.percentuale)}% su ${euro(base)}`, euro(Math.round(base * a.percentuale) / 100), false]);
    }
    // righe senza aliquota in un'offerta: l'IVA va comunque dichiarata, anche se non si può calcolare
    const senzaAliquota = d.righe.filter((r) => r.tipo_riga !== "nota" && !r.aliquota_id).reduce((s, r) => s + importoRiga(r), 0);
    if (offerta && Math.abs(senzaAliquota) >= 0.005) voci.push([`+ IVA di legge su ${euro(senzaAliquota)}`, "da aggiungere", false]);
    voci.push([d.tipo === "nota_credito" ? "TOTALE NOTA DI CREDITO" : !offerta ? "TOTALE DOCUMENTO" : Math.abs(senzaAliquota) >= 0.005 ? "TOTALE" : "TOTALE IVA COMPRESA", offerta && Math.abs(senzaAliquota) >= 0.005 ? `${euro(tot.totale)} + IVA` : euro(tot.totale), true]);
    if (split) voci.push(["NETTO A PAGARE", euro(daPagare), true]);

    const xTot = MARGINE + LARGHEZZA - 84;
    const altezzaTot = voci.length * 5.4 + 4;
    const mostraScadenze = (d.tipo === "fattura" || d.tipo === "ordine") && daPagare > 0;
    const rate = mostraScadenze ? anteprimaScadenze(daPagare, d.data, d.condizione) : [];
    const largPag = LARGHEZZA - 84 - 6;
    const avvisi = [
      split ? "Operazione con scissione dei pagamenti, art. 17-ter DPR 633/72: l'IVA è versata dal cliente." : "",
      bollo ? "Imposta di bollo assolta in modo virtuale (2,00 €)." : "",
    ].filter(Boolean);
    stile("normal", 9);
    const righeIban = mostraScadenze && azienda.iban.trim()
      ? doc.splitTextToSize(`IBAN ${azienda.iban.trim()}${azienda.banca.trim() ? ` - ${t(azienda.banca)}` : ""}`, largPag).length : 0;
    stile("normal", 8, GRIGIO);
    const righeAvvisi = avvisi.reduce((n, a) => n + doc.splitTextToSize(a, largPag).length, 0);
    // pagamento online: solo sulla conferma d'ordine, sotto l'IBAN
    const online = d.tipo === "ordine" && daPagare > 0 ? d.pagaOnline ?? null : null;
    const LATO_QR = 21;
    const altezzaOnline = !online ? 0 : "url" in online ? LATO_QR + 5 : 7;
    const altezzaPagamento = 5 + (mostraScadenze ? 4.8 + rate.length * 4.4 : 0) + (righeIban ? 1 + righeIban * 4.4 : 0) + altezzaOnline + righeAvvisi * 3.9;
    y = posizioneTotali(doc, y, Math.max(altezzaTot, altezzaPagamento));
    const yTot = y;
    doc.setFillColor(...FONDO);
    doc.rect(xTot, y, 84, altezzaTot, "F");
    let yv = y + 5.6;
    for (const [nome, valore, forte] of voci) {
      stile(forte ? "bold" : "normal", forte ? 10 : 9);
      for (const riga of doc.splitTextToSize(nome, 52).slice(0, 1)) doc.text(riga, xTot + 3, yv);
      doc.text(valore, xTot + 81, yv, { align: "right" });
      yv += 5.4;
    }

    let yp = yTot + 3;
    if (mostraScadenze) {
      stile("normal", 7.5, GRIGIO); doc.text("SCADENZE DI PAGAMENTO", MARGINE, yp); yp += 4.8;
      stile("normal", 9);
      for (const r of rate) { doc.text(`${dataIt(r.data)}`, MARGINE, yp); doc.text(euro(r.importo), MARGINE + 48, yp, { align: "right" }); yp += 4.4; }
      if (azienda.iban.trim()) {
        yp += 1;
        for (const riga of doc.splitTextToSize(`IBAN ${azienda.iban.trim()}${azienda.banca.trim() ? ` - ${t(azienda.banca)}` : ""}`, largPag)) { doc.text(riga, MARGINE, yp); yp += 4.4; }
      }
    }
    if (online && "url" in online) {
      yp += 2;
      const conQr = disegnaQr(doc, online.url, MARGINE, yp, LATO_QR);
      // a schermo anche il codice è cliccabile, non solo l'indirizzo scritto accanto
      if (conQr) doc.link(MARGINE, yp, LATO_QR, LATO_QR, { url: online.url });
      const xt = MARGINE + (conQr ? LATO_QR + 3 : 0);
      const largT = largPag - (conQr ? LATO_QR + 3 : 0);
      let yt = yp + 3.6;
      stile("normal", 7.5, GRIGIO); doc.text(online.parziale ? `PAGA ONLINE L'ACCONTO DI ${euro(online.importo)}` : "PAGA ONLINE", xt, yt); yt += 4.4;
      stile("normal", 9);
      for (const riga of doc.splitTextToSize(`Con ${online.metodi}: inquadra il codice o apri il collegamento.`, largT).slice(0, 2)) { doc.text(riga, xt, yt); yt += 4.2; }
      stile("bold", 7.5);
      const scritto = online.url.replace(/^https?:\/\//, "");
      for (const riga of doc.splitTextToSize(scritto, largT).slice(0, 2)) { doc.textWithLink(riga, xt, yt, { url: online.url }); yt += 4; }
      yp += LATO_QR + 3;
    } else if (online && "pagatoIl" in online) {
      yp += 2.5;
      stile("bold", 9);
      doc.text(`Pagato online il ${dataIt(online.pagatoIl)}: ${euro(online.importo)}${online.metodo ? ` (${t(nomeMetodo(online.metodo), 30)})` : ""}`, MARGINE, yp + 1.5);
      yp += 4.5;
    }
    stile("normal", 8, GRIGIO);
    for (const a of avvisi) for (const riga of doc.splitTextToSize(a, largPag)) { doc.text(riga, MARGINE, yp + 1); yp += 3.9; }
    y = Math.max(yTot + altezzaTot, yp) + 6;
  }

  /* ---- Piè di pagina su ogni pagina ---- */
  const avvertenza: Partial<Record<TipoDocumento, string>> = {
    ordine: "Documento non valido ai fini fiscali.",
    fattura: "Copia di cortesia: l'originale è la fattura elettronica trasmessa al Sistema di Interscambio.",
    nota_credito: "Copia di cortesia: l'originale è il documento elettronico trasmesso al Sistema di Interscambio.",
  };
  piePagina(doc, avvertenza[d.tipo] ?? "", titoloStampa(d).split(" del ")[0]);
  return doc;
}
