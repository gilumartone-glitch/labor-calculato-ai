/**
 * Disegno tecnico e lavorazioni di un pezzo nel PDF dei documenti: lo stesso disegno di Progettazione
 * (sagoma in proporzione, quote di base e altezza, lati lavorati evidenziati con il colore della lavorazione),
 * tracciato in vettoriale.
 */
import { FONT_PDF } from "./font-pdf";
import type jsPDF from "jspdf";
import type { PerimeterSide } from "@/components/calculator/types";
import { testoLatino } from "./fattura-pa";
import { areaPerimetro, caratteristicheScheda, coloreRgb, lavorazioniPerLato, lavorazioniVisibili, misureScheda, type SchedaTecnica } from "./scheda-tecnica";

type Rgb = [number, number, number];
const INCHIOSTRO: Rgb = [18, 46, 54];
const GRIGIO: Rgb = [110, 120, 124];
const CHIARO: Rgb = [205, 212, 214];
const numero = (n: number) => (Number.isFinite(n) ? n.toLocaleString("it-IT", { maximumFractionDigits: 2 }) : "-");
const t = (s: string | null | undefined, max = 300) => testoLatino(s, max);

/** Freccia piena con la punta in (x, y), rivolta nella direzione (dx, dy) unitaria. */
function punta(doc: jsPDF, x: number, y: number, dx: number, dy: number): void {
  const l = 1.7; const m = 0.55;
  doc.triangle(x, y, x - dx * l - dy * m, y - dy * l + dx * m, x - dx * l + dy * m, y - dy * l - dx * m, "F");
}

/** Il disegno dentro il riquadro (x, y, larghezza, altezza), in millimetri. */
export function disegnaPezzo(doc: jsPDF, s: SchedaTecnica, x: number, y: number, larghezza: number, altezza: number): void {
  if (s.foto) {
    // prodotto mostrato con la sua immagine (stampa 3D): dentro il riquadro, in proporzione
    doc.setDrawColor(...CHIARO); doc.setLineWidth(0.2); doc.setFillColor(255, 255, 255);
    doc.rect(x, y, larghezza, altezza, "FD");
    try {
      const im = doc.getImageProperties(s.foto);
      const k = Math.min((larghezza - 3) / im.width, (altezza - 3) / im.height);
      doc.addImage(s.foto, im.fileType || "JPEG", x + (larghezza - im.width * k) / 2, y + (altezza - im.height * k) / 2, im.width * k, im.height * k);
    } catch { /* immagine illeggibile: resta il riquadro vuoto, il documento esce lo stesso */ }
    return;
  }
  const piede = 5;
  doc.setDrawColor(...CHIARO); doc.setLineWidth(0.2); doc.setFillColor(250, 251, 251);
  doc.rect(x, y, larghezza, altezza, "FD");
  doc.line(x, y + altezza - piede, x + larghezza, y + altezza - piede);
  const { area, perimetro } = areaPerimetro(s);
  doc.setFont(FONT_PDF, "normal"); doc.setFontSize(6.5); doc.setTextColor(...GRIGIO);
  doc.text(`AREA ${numero(area)} m2`, x + 2, y + altezza - 1.6);
  doc.text(`PERIMETRO ${numero(perimetro)} m`, x + larghezza - 2, y + altezza - 1.6, { align: "right" });

  if (!(s.larghezza > 0) || !(s.altezza > 0)) {
    doc.text("misure non indicate", x + larghezza / 2, y + (altezza - piede) / 2, { align: "center" });
    return;
  }
  // spazio per le quote (sotto e a destra) e per i lati lavorati
  const padSx = 9; const padDx = 15; const padSu = 8; const padGiu = 13;
  const dentroW = larghezza - padSx - padDx; const dentroH = altezza - piede - padSu - padGiu;
  const rapporto = s.larghezza / s.altezza;
  let w = dentroW; let h = w / rapporto;
  if (h > dentroH) { h = dentroH; w = h * rapporto; }
  w = Math.max(w, 3); h = Math.max(h, 3);
  const px = x + padSx + (dentroW - w) / 2; const py = y + padSu + (dentroH - h) / 2;

  // diagonali di riferimento
  doc.setDrawColor(...CHIARO); doc.setLineWidth(0.15); doc.setLineDashPattern([0.8, 1.1], 0);
  doc.line(px, py, px + w, py + h); doc.line(px + w, py, px, py + h);
  doc.setLineDashPattern([], 0);

  // sagoma
  doc.setDrawColor(...INCHIOSTRO); doc.setLineWidth(0.45); doc.setFillColor(243, 246, 246);
  if (s.forma === "triangle") doc.triangle(px + w / 2, py, px + w, py + h, px, py + h, "FD");
  else if (s.forma === "trapezoid") {
    const minore = w * (s.baseMinore && s.larghezza > 0 ? Math.min(1, s.baseMinore / s.larghezza) : 0.6);
    const rientro = (w - minore) / 2;
    doc.lines([[w, 0], [-rientro, h], [-minore, 0]], px, py, [1, 1], "FD", true);
  } else doc.rect(px, py, w, h, "FD");

  // lati lavorati: un tratto colorato per lavorazione, affiancati verso l'esterno
  const perLato: Record<PerimeterSide, { nome: string; colore: Rgb }[]> = { top: [], bottom: [], left: [], right: [] };
  for (const l of lavorazioniVisibili(s)) for (const lato of l.lati) perLato[lato].push({ nome: l.nome, colore: coloreRgb(l.colore) });
  const SPESSORE = 0.9; const PASSO = 1.3;
  doc.setLineCap("butt");
  (Object.keys(perLato) as PerimeterSide[]).forEach((lato) => {
    perLato[lato].forEach((v, i) => {
      const o = i * PASSO;
      doc.setDrawColor(...v.colore); doc.setLineWidth(SPESSORE);
      if (lato === "top") doc.line(px, py - o, px + w, py - o);
      else if (lato === "bottom") doc.line(px, py + h + o, px + w, py + h + o);
      else if (lato === "left") doc.line(px - o, py, px - o, py + h);
      else doc.line(px + w + o, py, px + w + o, py + h);
      if (i > 0) return;
      // etichetta: solo la prima lavorazione del lato, «+N» se ce ne sono altre
      const quante = perLato[lato].length;
      const scritta = t(quante > 1 ? `${v.nome} +${quante - 1}` : v.nome, 26).toUpperCase();
      doc.setFont(FONT_PDF, "bold"); doc.setFontSize(5.5); doc.setTextColor(...v.colore);
      const lunga = doc.getTextWidth(scritta);
      // se la scritta non sta lungo il lato si lascia solo il tratto colorato: il nome è nell'elenco accanto
      if (lunga > (lato === "top" || lato === "bottom" ? w : h) - 1.5) return;
      if (lato === "top") doc.text(scritta, px + w / 2, py - (quante - 1) * PASSO - 1.4, { align: "center" });
      else if (lato === "bottom") { if (s.forma !== "trapezoid") doc.text(scritta, px + 1, py + h - 1.2); }
      else if (lato === "left") doc.text(scritta, px - (quante - 1) * PASSO - 1.3, py + h / 2 + lunga / 2, { angle: 90 });
      // a destra la scritta sta dentro la sagoma: solo sui rettangoli abbastanza larghi
      else if (w >= 14 && s.forma === "rect") doc.text(scritta, px + w - 1.2, py + h / 2 + lunga / 2, { angle: 90 });
    });
  });

  // quote: base sotto, altezza a destra
  const fuoriGiu = perLato.bottom.length * PASSO; const fuoriDx = perLato.right.length * PASSO;
  doc.setDrawColor(...INCHIOSTRO); doc.setFillColor(...INCHIOSTRO); doc.setTextColor(...INCHIOSTRO);
  const yq = py + h + fuoriGiu + 4.2;
  doc.setLineWidth(0.15);
  doc.line(px, py + h + 0.8, px, yq + 1.4); doc.line(px + w, py + h + 0.8, px + w, yq + 1.4);
  doc.setLineWidth(0.25); doc.line(px, yq, px + w, yq);
  punta(doc, px, yq, -1, 0); punta(doc, px + w, yq, 1, 0);
  doc.setFont(FONT_PDF, "bold"); doc.setFontSize(7.5);
  doc.text(`${s.forma === "trapezoid" ? "B " : ""}${numero(s.larghezza)} ${s.unita}`, px + w / 2, yq + 3.6, { align: "center" });
  if (s.forma === "trapezoid" && s.baseMinore) {
    doc.setFont(FONT_PDF, "normal"); doc.setFontSize(6.5);
    doc.text(`b ${numero(s.baseMinore)} ${s.unita}`, px + w / 2, py + h - 1.5, { align: "center" });
  }
  const xq = px + w + fuoriDx + 4.2;
  doc.setLineWidth(0.15);
  doc.line(px + w + 0.8, py, xq + 1.4, py); doc.line(px + w + 0.8, py + h, xq + 1.4, py + h);
  doc.setLineWidth(0.25); doc.line(xq, py, xq, py + h);
  punta(doc, xq, py, 0, -1); punta(doc, xq, py + h, 0, 1);
  doc.setFont(FONT_PDF, "bold"); doc.setFontSize(7.5);
  const quotaH = `${numero(s.altezza)} ${s.unita}`;
  doc.text(quotaH, xq + 3.8, py + h / 2 + doc.getTextWidth(quotaH) / 2, { angle: 90 });
}

const LARG_DISEGNO = 76; const ALT_DISEGNO = 56; const STACCO = 5;

/**
 * Il testo accanto al disegno: nome e misure del pezzo, poi le lavorazioni in forma schematica
 * (Sopra, Sotto, Sinistra, Destra, Altre), ognuna con il colore che ha nel disegno.
 * Con `scrivi` falso misura soltanto. Restituisce l'altezza occupata.
 */
export function testoScheda(doc: jsPDF, s: SchedaTecnica, x: number, y: number, larghezza: number, scrivi: boolean): number {
  let yt = y;
  const spezza = (testo: string, larg: number) => doc.splitTextToSize(t(testo, 400) || " ", larg) as string[];
  const riga = (testo: string, passo: number) => { if (scrivi) doc.text(testo, x, yt); yt += passo; };

  doc.setFont(FONT_PDF, "bold"); doc.setFontSize(10); doc.setTextColor(...INCHIOSTRO);
  for (const r of spezza(`${s.titolo.toLocaleUpperCase("it-IT")}${s.quantita > 1 ? `  x ${numero(s.quantita)}` : ""}`, larghezza)) riga(r, 4.8);
  doc.setFont(FONT_PDF, "normal"); doc.setFontSize(9);
  if (s.foto) {
    // con la foto non ci sono misure piane né lavorazioni per lato: solo materiale e misure, scritti nella nota
    for (const r of spezza(s.nota ?? "", larghezza)) riga(r, 4.3);
    return yt - y;
  }
  for (const r of spezza([misureScheda(s), ...caratteristicheScheda(s)].join("  ·  "), larghezza)) riga(r, 4.3);

  const { lati, altre, haLati } = lavorazioniPerLato(s);
  const gruppi: { nome: string; voci: { nome: string; colore: Rgb | null }[] }[] = [
    ...(haLati ? lati.map((l) => ({ nome: l.nome, voci: l.voci.map((v) => ({ nome: v.nome, colore: coloreRgb(v.colore) })) })) : []),
    ...(altre.length > 0 ? [{ nome: haLati ? "Altre" : "Lavorazioni", voci: altre.map((nome) => ({ nome, colore: null })) }] : []),
  ];
  yt += 1.2;
  doc.setFont(FONT_PDF, "normal"); doc.setFontSize(7); doc.setTextColor(...GRIGIO);
  riga(gruppi.length > 0 ? "LAVORAZIONI" : "NESSUNA LAVORAZIONE", 4.4);
  const xVoci = x + 19; const largVoci = larghezza - 19;
  for (const g of gruppi) {
    doc.setFont(FONT_PDF, "bold"); doc.setFontSize(9); doc.setTextColor(...INCHIOSTRO);
    if (scrivi) doc.text(`${g.nome}:`, x, yt);
    doc.setFont(FONT_PDF, "normal");
    if (g.voci.length === 0) { doc.setTextColor(...GRIGIO); if (scrivi) doc.text("-", xVoci, yt); yt += 4.3; continue; }
    // le voci scorrono una dopo l'altra, ognuna con il suo quadratino, e vanno a capo quando non ci stanno
    let xv = xVoci;
    g.voci.forEach((v, i) => {
      const testo = t(v.nome, 80) + (i < g.voci.length - 1 ? "," : "");
      const ingombro = (v.colore ? 3.6 : 0) + doc.getTextWidth(testo) + 2;
      if (xv > xVoci && xv + ingombro > xVoci + largVoci) { xv = xVoci; yt += 4.3; }
      if (v.colore) { if (scrivi) { doc.setFillColor(...v.colore); doc.rect(xv, yt - 2.5, 2.6, 2.6, "F"); } xv += 3.6; }
      if (scrivi) { doc.setTextColor(...INCHIOSTRO); doc.text(doc.splitTextToSize(testo, largVoci - 4)[0], xv, yt); }
      xv += doc.getTextWidth(testo) + 2;
    });
    yt += 4.3;
  }
  if (s.nota) {
    yt += 0.8;
    doc.setFont(FONT_PDF, "italic"); doc.setFontSize(8.5); doc.setTextColor(...GRIGIO);
    for (const r of spezza(s.nota, larghezza)) riga(r, 4.2);
  }
  return yt - y;
}

// i file di taglio del pezzo: riquadri affiancati, ognuno col suo disegno, il nome e i pezzi
const TAGLIO_L = 42; const TAGLIO_H = 34; const TAGLIO_STACCO = 3; const TAGLIO_TESTA = 8;
const perRiga = (larghezza: number) => Math.max(1, Math.floor((larghezza + TAGLIO_STACCO) / (TAGLIO_L + TAGLIO_STACCO)));

/** Altezza che occupano i file di taglio della scheda; zero se non ce ne sono. */
export function altezzaTagli(s: SchedaTecnica, larghezza: number): number {
  const n = s.tagli?.length ?? 0;
  return n === 0 ? 0 : TAGLIO_TESTA + Math.ceil(n / perRiga(larghezza)) * (TAGLIO_H + TAGLIO_STACCO);
}

/** Disegna i file di taglio a partire da (x, y). */
export function disegnaTagli(doc: jsPDF, s: SchedaTecnica, x: number, y: number, larghezza: number): void {
  const tagli = s.tagli ?? [];
  if (tagli.length === 0) return;
  doc.setFont(FONT_PDF, "normal"); doc.setFontSize(7); doc.setTextColor(...GRIGIO);
  doc.text("FILE DI TAGLIO", x, y + 5.6);
  const colonne = perRiga(larghezza);
  tagli.forEach((f, i) => {
    const bx = x + (i % colonne) * (TAGLIO_L + TAGLIO_STACCO);
    const by = y + TAGLIO_TESTA + Math.floor(i / colonne) * (TAGLIO_H + TAGLIO_STACCO);
    const piede = 8;
    doc.setDrawColor(...CHIARO); doc.setLineWidth(0.2); doc.setFillColor(250, 251, 251);
    doc.rect(bx, by, TAGLIO_L, TAGLIO_H, "FD");
    // il disegno, in proporzione, dentro il riquadro
    const spazioL = TAGLIO_L - 4, spazioH = TAGLIO_H - piede - 3;
    const k = Math.min(spazioL / Math.max(f.larghezzaMm, 0.1), spazioH / Math.max(f.altezzaMm, 0.1));
    const ox = bx + (TAGLIO_L - f.larghezzaMm * k) / 2, oy = by + 1.5 + (spazioH - f.altezzaMm * k) / 2;
    doc.setDrawColor(...INCHIOSTRO); doc.setLineWidth(0.18);
    for (const l of f.linee) {
      for (let j = 2; j + 1 < l.p.length; j += 2) doc.line(ox + l.p[j - 2] * k, oy + l.p[j - 1] * k, ox + l.p[j] * k, oy + l.p[j + 1] * k);
      if (l.z && l.p.length >= 6) doc.line(ox + l.p[l.p.length - 2] * k, oy + l.p[l.p.length - 1] * k, ox + l.p[0] * k, oy + l.p[1] * k);
    }
    doc.setFont(FONT_PDF, "bold"); doc.setFontSize(7.5); doc.setTextColor(...INCHIOSTRO);
    doc.text(`${f.pezzi} ${f.pezzi === 1 ? "pezzo" : "pezzi"}`, bx + 2, by + TAGLIO_H - 4.6);
    doc.setFont(FONT_PDF, "normal"); doc.setFontSize(6.5); doc.setTextColor(...GRIGIO);
    doc.text(`${numero(f.larghezzaMm)} x ${numero(f.altezzaMm)} mm`, bx + TAGLIO_L - 2, by + TAGLIO_H - 4.6, { align: "right" });
    doc.text(doc.splitTextToSize(t(f.nome, 60), TAGLIO_L - 4)[0] ?? "", bx + 2, by + TAGLIO_H - 1.6);
  });
}

/**
 * Scrive nel PDF i pezzi delle righe. Con `disegno` ogni pezzo ha il suo disegno a sinistra e le lavorazioni a destra;
 * senza (fattura) non si usa: lì le lavorazioni stanno già nel dettaglio della riga.
 * Restituisce la quota da cui proseguire.
 */
export function sezioneSchede(doc: jsPDF, gruppi: { riga: string; schede: SchedaTecnica[] }[], y: number, opzioni: { margine: number; larghezza: number; fondoPagina: number }): number {
  const { margine, larghezza, fondoPagina } = opzioni;
  const pieni = gruppi.filter((g) => g.schede.length > 0);
  if (pieni.length === 0) return y;
  const nuovaPagina = () => { doc.addPage(); y = margine; };
  if (y + 14 + ALT_DISEGNO > fondoPagina) nuovaPagina(); else y += 3;
  doc.setFillColor(...INCHIOSTRO); doc.rect(margine, y, larghezza, 7, "F");
  doc.setFont(FONT_PDF, "bold"); doc.setFontSize(9.5); doc.setTextColor(255, 255, 255);
  doc.text("DISEGNI E LAVORAZIONI", margine + 3, y + 4.9);
  y += 11;

  const xTesto = margine + LARG_DISEGNO + 5; const largTesto = larghezza - LARG_DISEGNO - 5;
  let pezzo = 0;
  for (const g of pieni) {
    for (const s of g.schede) {
      pezzo++;
      const altoTagli = altezzaTagli(s, larghezza);
      const alto = Math.max(ALT_DISEGNO, 6 + testoScheda(doc, s, xTesto, 0, largTesto, false)) + altoTagli;
      if (y + alto > fondoPagina) nuovaPagina();
      disegnaPezzo(doc, s, margine, y, LARG_DISEGNO, ALT_DISEGNO);
      doc.setFont(FONT_PDF, "normal"); doc.setFontSize(7); doc.setTextColor(...GRIGIO);
      doc.text(t(`PEZZO ${pezzo}${s.reparto ? ` - ${s.reparto}` : ""}`, 90).toUpperCase(), xTesto, y + 3);
      testoScheda(doc, s, xTesto, y + 8.2, largTesto, true);
      if (altoTagli > 0) disegnaTagli(doc, s, margine, y + alto - altoTagli, larghezza);
      y += alto + STACCO;
      doc.setDrawColor(...CHIARO); doc.setLineWidth(0.15); doc.line(margine, y - STACCO / 2, margine + larghezza, y - STACCO / 2);
    }
  }
  return y;
}
