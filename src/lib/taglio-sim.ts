/**
 * Simulatore del tempo di taglio: dal disegno (DXF o SVG) al tempo macchina, per il pantografo
 * CNC e per il laser.
 *
 * Tre passi, tutti senza letture né scritture:
 *  1. `leggiDxf` / `leggiSvg` trasformano il file in tratti (spezzate di punti, in millimetri);
 *  2. `componiContorni` unisce i tratti che si toccano: un contorno = un ingresso della macchina;
 *  3. `stimaTaglio` applica i parametri della macchina per materiale e spessore.
 *
 * Le velocità di partenza sono volutamente medio-basse: una stima prudente sbaglia a favore
 * dell'officina. Vanno corrette con tagli veri cronometrati (Parametri del taglio).
 */

export type Punto = { x: number; y: number };
export type Tratto = { punti: Punto[]; chiuso: boolean };

export type Contorno = {
  punti: Punto[];
  chiuso: boolean;
  /** lunghezza in mm */
  lunghezza: number;
  /** cambi di direzione bruschi, dove la macchina deve rallentare */
  angoli: number;
};

export type Disegno = {
  tratti: Tratto[];
  /** cose del file che non sono state lette: l'utente deve saperlo, il tempo ne risente */
  avvisi: string[];
  /** unità dichiarata dal file, se c'è */
  unita: Unita | null;
};

export type Unita = "mm" | "cm" | "m" | "in";
export const MM_PER: Record<Unita, number> = { mm: 1, cm: 10, m: 1000, in: 25.4 };

// ---------------------------------------------------------------------------------------------
// geometria di base

const dist = (a: Punto, b: Punto) => Math.hypot(b.x - a.x, b.y - a.y);

export function lunghezzaDi(punti: Punto[], chiuso: boolean): number {
  let l = 0;
  for (let i = 1; i < punti.length; i++) l += dist(punti[i - 1], punti[i]);
  if (chiuso && punti.length > 2) l += dist(punti[punti.length - 1], punti[0]);
  return l;
}

/** Arco di cerchio campionato: un punto almeno ogni 5 gradi. Angoli in radianti, verso antiorario. */
function arco(cx: number, cy: number, r: number, da: number, a: number): Punto[] {
  let ampiezza = a - da;
  while (ampiezza <= 0) ampiezza += Math.PI * 2;
  const n = Math.max(2, Math.ceil(ampiezza / (Math.PI / 36)));
  const out: Punto[] = [];
  for (let i = 0; i <= n; i++) {
    const t = da + (ampiezza * i) / n;
    out.push({ x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) });
  }
  return out;
}

/** Arco fra due vertici di una polilinea DXF, dato il «bulge» (tangente di un quarto dell'angolo). */
function arcoDaBulge(p: Punto, q: Punto, bulge: number): Punto[] {
  const corda = dist(p, q);
  if (corda === 0 || bulge === 0) return [q];
  const angolo = 4 * Math.atan(bulge);
  const r = corda / (2 * Math.sin(Math.abs(angolo) / 2));
  const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
  const h = Math.sqrt(Math.max(0, r * r - (corda / 2) ** 2)) * (Math.abs(angolo) > Math.PI ? -1 : 1);
  const nx = -(q.y - p.y) / corda, ny = (q.x - p.x) / corda;
  const segno = bulge > 0 ? 1 : -1;
  const cx = mx + nx * h * segno, cy = my + ny * h * segno;
  const a0 = Math.atan2(p.y - cy, p.x - cx);
  const n = Math.max(2, Math.ceil(Math.abs(angolo) / (Math.PI / 36)));
  const out: Punto[] = [];
  for (let i = 1; i <= n; i++) {
    const t = a0 + (angolo * i) / n;
    out.push({ x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) });
  }
  out[out.length - 1] = q;
  return out;
}

// ---------------------------------------------------------------------------------------------
// DXF

type Coppia = { codice: number; valore: string };

function coppieDxf(testo: string): Coppia[] {
  const righe = testo.split(/\r\n|\r|\n/);
  const out: Coppia[] = [];
  for (let i = 0; i + 1 < righe.length; i += 2) {
    const codice = parseInt(righe[i].trim(), 10);
    if (Number.isNaN(codice)) continue;
    out.push({ codice, valore: righe[i + 1].trim() });
  }
  return out;
}

const UNITA_DXF: Record<number, Unita> = { 1: "in", 4: "mm", 5: "cm", 6: "m" };

/** Valutazione di una B-spline (de Boor) in `t`. */
function deBoor(grado: number, nodi: number[], controllo: Punto[], t: number): Punto {
  const n = controllo.length - 1;
  let k = grado;
  while (k < n && t >= nodi[k + 1]) k++;
  const d: Punto[] = [];
  for (let j = 0; j <= grado; j++) d.push({ ...controllo[j + k - grado] });
  for (let r = 1; r <= grado; r++) {
    for (let j = grado; j >= r; j--) {
      const i = j + k - grado;
      const den = nodi[i + grado - r + 1] - nodi[i];
      const a = den === 0 ? 0 : (t - nodi[i]) / den;
      d[j] = { x: (1 - a) * d[j - 1].x + a * d[j].x, y: (1 - a) * d[j - 1].y + a * d[j].y };
    }
  }
  return d[grado];
}

export function leggiDxf(testo: string): Disegno {
  const c = coppieDxf(testo);
  const avvisi: string[] = [];
  const tratti: Tratto[] = [];
  let unita: Unita | null = null;

  // unità dichiarata nell'intestazione
  for (let i = 0; i + 1 < c.length; i++) {
    if (c[i].codice === 9 && c[i].valore === "$INSUNITS") {
      unita = UNITA_DXF[parseInt(c[i + 1].valore, 10)] ?? null;
      break;
    }
  }

  // solo la sezione ENTITIES: i blocchi sono definizioni, non disegno
  let inizio = c.findIndex((p, i) => p.codice === 2 && p.valore === "ENTITIES" && i > 0 && c[i - 1].valore === "SECTION");
  if (inizio < 0) inizio = -1; // file senza sezioni: si legge tutto
  let fine = c.length;
  if (inizio >= 0) {
    const f = c.findIndex((p, i) => i > inizio && p.codice === 0 && p.valore === "ENDSEC");
    if (f > 0) fine = f;
  }

  // spezza in entità
  const entita: { tipo: string; campi: Coppia[] }[] = [];
  for (let i = inizio + 1; i < fine; i++) {
    if (c[i].codice === 0) entita.push({ tipo: c[i].valore.toUpperCase(), campi: [] });
    else if (entita.length) entita[entita.length - 1].campi.push(c[i]);
  }

  const num = (campi: Coppia[], codice: number, predefinito = 0) => {
    const f = campi.find((p) => p.codice === codice);
    const v = f ? parseFloat(f.valore) : NaN;
    return Number.isFinite(v) ? v : predefinito;
  };
  const tutti = (campi: Coppia[], codice: number) => campi.filter((p) => p.codice === codice).map((p) => parseFloat(p.valore));
  const saltati = new Map<string, number>();

  for (let e = 0; e < entita.length; e++) {
    const { tipo, campi } = entita[e];
    if (tipo === "LINE") {
      tratti.push({ punti: [{ x: num(campi, 10), y: num(campi, 20) }, { x: num(campi, 11), y: num(campi, 21) }], chiuso: false });
    } else if (tipo === "CIRCLE") {
      const p = arco(num(campi, 10), num(campi, 20), num(campi, 40), 0, Math.PI * 2);
      p.pop();
      tratti.push({ punti: p, chiuso: true });
    } else if (tipo === "ARC") {
      const rad = Math.PI / 180;
      tratti.push({ punti: arco(num(campi, 10), num(campi, 20), num(campi, 40), num(campi, 50) * rad, num(campi, 51) * rad), chiuso: false });
    } else if (tipo === "LWPOLYLINE") {
      const chiuso = (num(campi, 70) & 1) === 1;
      const vertici: { p: Punto; bulge: number }[] = [];
      for (const f of campi) {
        if (f.codice === 10) vertici.push({ p: { x: parseFloat(f.valore), y: 0 }, bulge: 0 });
        else if (f.codice === 20 && vertici.length) vertici[vertici.length - 1].p.y = parseFloat(f.valore);
        else if (f.codice === 42 && vertici.length) vertici[vertici.length - 1].bulge = parseFloat(f.valore);
      }
      const t = polilineaConBulge(vertici, chiuso);
      if (t) tratti.push(t);
    } else if (tipo === "POLYLINE") {
      const chiuso = (num(campi, 70) & 1) === 1;
      const vertici: { p: Punto; bulge: number }[] = [];
      while (e + 1 < entita.length && entita[e + 1].tipo === "VERTEX") {
        e++;
        vertici.push({ p: { x: num(entita[e].campi, 10), y: num(entita[e].campi, 20) }, bulge: num(entita[e].campi, 42) });
      }
      const t = polilineaConBulge(vertici, chiuso);
      if (t) tratti.push(t);
    } else if (tipo === "ELLIPSE") {
      const cx = num(campi, 10), cy = num(campi, 20);
      const ax = num(campi, 11), ay = num(campi, 21);
      const rapporto = num(campi, 40, 1);
      const da = num(campi, 41, 0), a = num(campi, 42, Math.PI * 2);
      const maggiore = Math.hypot(ax, ay), rot = Math.atan2(ay, ax);
      let amp = a - da;
      while (amp <= 0) amp += Math.PI * 2;
      const intera = Math.abs(amp - Math.PI * 2) < 1e-6;
      const n = Math.max(8, Math.ceil(amp / (Math.PI / 36)));
      const p: Punto[] = [];
      for (let i = 0; i <= n; i++) {
        const t = da + (amp * i) / n;
        const x = maggiore * Math.cos(t), y = maggiore * rapporto * Math.sin(t);
        p.push({ x: cx + x * Math.cos(rot) - y * Math.sin(rot), y: cy + x * Math.sin(rot) + y * Math.cos(rot) });
      }
      if (intera) p.pop();
      tratti.push({ punti: p, chiuso: intera });
    } else if (tipo === "SPLINE") {
      const grado = Math.max(1, Math.round(num(campi, 71, 3)));
      const nodi = tutti(campi, 40);
      const xs = tutti(campi, 10), ys = tutti(campi, 20);
      const controllo = xs.map((x, i) => ({ x, y: ys[i] ?? 0 }));
      const fx = tutti(campi, 11), fy = tutti(campi, 21);
      let p: Punto[] = [];
      if (controllo.length > grado && nodi.length >= controllo.length + grado + 1) {
        const t0 = nodi[grado], t1 = nodi[controllo.length];
        const n = Math.max(16, controllo.length * 8);
        for (let i = 0; i <= n; i++) {
          const t = i === n ? t1 - 1e-9 * (t1 - t0) : t0 + ((t1 - t0) * i) / n;
          p.push(deBoor(grado, nodi, controllo, t));
        }
      } else if (fx.length > 1) {
        p = fx.map((x, i) => ({ x, y: fy[i] ?? 0 }));
      } else {
        p = controllo;
      }
      if (p.length > 1) {
        const chiuso = (num(campi, 70) & 1) === 1 || dist(p[0], p[p.length - 1]) < 1e-6;
        if (chiuso && dist(p[0], p[p.length - 1]) < 1e-6) p.pop();
        tratti.push({ punti: p, chiuso });
      }
    } else if (!["VERTEX", "SEQEND", "ENDSEC", "EOF", "SECTION"].includes(tipo)) {
      saltati.set(tipo, (saltati.get(tipo) ?? 0) + 1);
    }
  }

  const NOMI: Record<string, string> = {
    INSERT: "blocchi inseriti (vanno esplosi prima di esportare)",
    TEXT: "testi (vanno convertiti in tracciati)",
    MTEXT: "testi (vanno convertiti in tracciati)",
    HATCH: "campiture",
    DIMENSION: "quote",
    POINT: "punti",
  };
  for (const [tipo, quanti] of saltati) {
    // quote, punti e campiture non si tagliano: non serve allarmare
    if (["DIMENSION", "POINT", "HATCH", "VIEWPORT", "ATTDEF", "ATTRIB"].includes(tipo)) continue;
    avvisi.push(`${quanti} ${NOMI[tipo] ?? `elementi «${tipo}»`} non letti: il tempo non li comprende.`);
  }
  if (tratti.length === 0) avvisi.push("Nel file non ho trovato linee da tagliare.");
  return { tratti, avvisi, unita };
}

function polilineaConBulge(vertici: { p: Punto; bulge: number }[], chiuso: boolean): Tratto | null {
  if (vertici.length < 2) return null;
  const punti: Punto[] = [vertici[0].p];
  const fino = chiuso ? vertici.length : vertici.length - 1;
  for (let i = 0; i < fino; i++) {
    const a = vertici[i], b = vertici[(i + 1) % vertici.length];
    punti.push(...arcoDaBulge(a.p, b.p, a.bulge));
  }
  if (chiuso) punti.pop(); // l'ultimo coincide col primo
  return { punti, chiuso };
}

// ---------------------------------------------------------------------------------------------
// SVG

type Matrice = [number, number, number, number, number, number];
const IDENTITA: Matrice = [1, 0, 0, 1, 0, 0];
const per = (m: Matrice, n: Matrice): Matrice => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const applica = (m: Matrice, p: Punto): Punto => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });

function matriceDa(attributo: string | null): Matrice {
  let m = IDENTITA;
  if (!attributo) return m;
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g;
  let t: RegExpExecArray | null;
  while ((t = re.exec(attributo))) {
    const a = t[2].split(/[\s,]+/).filter(Boolean).map(Number);
    let n: Matrice = IDENTITA;
    if (t[1] === "matrix" && a.length === 6) n = a as Matrice;
    else if (t[1] === "translate") n = [1, 0, 0, 1, a[0] ?? 0, a[1] ?? 0];
    else if (t[1] === "scale") n = [a[0] ?? 1, 0, 0, a[1] ?? a[0] ?? 1, 0, 0];
    else if (t[1] === "rotate") {
      const r = ((a[0] ?? 0) * Math.PI) / 180, cx = a[1] ?? 0, cy = a[2] ?? 0;
      const cos = Math.cos(r), sin = Math.sin(r);
      n = [cos, sin, -sin, cos, cx - cos * cx + sin * cy, cy - sin * cx - cos * cy];
    } else if (t[1] === "skewX") n = [1, 0, Math.tan(((a[0] ?? 0) * Math.PI) / 180), 1, 0, 0];
    else if (t[1] === "skewY") n = [1, Math.tan(((a[0] ?? 0) * Math.PI) / 180), 0, 1, 0, 0];
    m = per(m, n);
  }
  return m;
}

const cubica = (p0: Punto, p1: Punto, p2: Punto, p3: Punto, n = 16): Punto[] => {
  const out: Punto[] = [];
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push({
      x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
      y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
    });
  }
  return out;
};

/** Arco ellittico dell'SVG (da punto a punto) in spezzata. */
function arcoSvg(p0: Punto, rx: number, ry: number, rotGradi: number, grande: boolean, orario: boolean, p1: Punto): Punto[] {
  if (rx === 0 || ry === 0) return [p1];
  rx = Math.abs(rx); ry = Math.abs(ry);
  const phi = (rotGradi * Math.PI) / 180, cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (p0.x - p1.x) / 2, dy = (p0.y - p1.y) / 2;
  const x1 = cos * dx + sin * dy, y1 = -sin * dx + cos * dy;
  const l = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l); }
  const numr = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  const k = (grande === orario ? -1 : 1) * Math.sqrt(Math.max(0, numr / (den || 1)));
  const cxp = (k * rx * y1) / ry, cyp = (-k * ry * x1) / rx;
  const cx = cos * cxp - sin * cyp + (p0.x + p1.x) / 2, cy = sin * cxp + cos * cyp + (p0.y + p1.y) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t0 = ang(1, 0, (x1 - cxp) / rx, (y1 - cyp) / ry);
  let dt = ang((x1 - cxp) / rx, (y1 - cyp) / ry, (-x1 - cxp) / rx, (-y1 - cyp) / ry);
  if (!orario && dt > 0) dt -= Math.PI * 2;
  if (orario && dt < 0) dt += Math.PI * 2;
  const n = Math.max(2, Math.ceil(Math.abs(dt) / (Math.PI / 36)));
  const out: Punto[] = [];
  for (let i = 1; i <= n; i++) {
    const t = t0 + (dt * i) / n;
    const x = rx * Math.cos(t), y = ry * Math.sin(t);
    out.push({ x: cos * x - sin * y + cx, y: sin * x + cos * y + cy });
  }
  out[out.length - 1] = p1;
  return out;
}

/** Il contenuto di `d` di un tracciato SVG in tratti. */
export function trattiDaPath(d: string): Tratto[] {
  const pezzi = d.match(/[MmLlHhVvCcSsQqTtAaZz]|-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [];
  const tratti: Tratto[] = [];
  let i = 0, cmd = "", cur: Punto = { x: 0, y: 0 }, inizio: Punto = { x: 0, y: 0 };
  let punti: Punto[] = [];
  let ctrl: Punto | null = null; // ultimo punto di controllo, per S e T
  const n = () => parseFloat(pezzi[i++]);
  const chiudi = (chiuso: boolean) => {
    if (punti.length > 1) {
      if (chiuso && dist(punti[0], punti[punti.length - 1]) < 1e-9) punti.pop();
      tratti.push({ punti, chiuso });
    }
    punti = [];
  };
  while (i < pezzi.length) {
    if (/[A-Za-z]/.test(pezzi[i])) cmd = pezzi[i++];
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    const p = (x: number, y: number): Punto => (rel ? { x: cur.x + x, y: cur.y + y } : { x, y });
    if (C === "Z") { chiudi(true); cur = inizio; ctrl = null; continue; }
    if (i >= pezzi.length) break;
    if (C === "M") {
      chiudi(false);
      cur = p(n(), n()); inizio = cur; punti = [cur]; ctrl = null;
      cmd = rel ? "l" : "L"; // le coppie successive sono linee
    } else if (C === "L") { cur = p(n(), n()); punti.push(cur); ctrl = null; }
    else if (C === "H") { const x = n(); cur = { x: rel ? cur.x + x : x, y: cur.y }; punti.push(cur); ctrl = null; }
    else if (C === "V") { const y = n(); cur = { x: cur.x, y: rel ? cur.y + y : y }; punti.push(cur); ctrl = null; }
    else if (C === "C") {
      const a = p(n(), n()), b = p(n(), n()), f = p(n(), n());
      punti.push(...cubica(cur, a, b, f)); ctrl = b; cur = f;
    } else if (C === "S") {
      const a: Punto = ctrl ? { x: 2 * cur.x - ctrl.x, y: 2 * cur.y - ctrl.y } : cur;
      const b = p(n(), n()), f = p(n(), n());
      punti.push(...cubica(cur, a, b, f)); ctrl = b; cur = f;
    } else if (C === "Q" || C === "T") {
      const q: Punto = C === "Q" ? p(n(), n()) : ctrl ? { x: 2 * cur.x - ctrl.x, y: 2 * cur.y - ctrl.y } : cur;
      const f = p(n(), n());
      // quadratica come cubica equivalente
      const a = { x: cur.x + (2 / 3) * (q.x - cur.x), y: cur.y + (2 / 3) * (q.y - cur.y) };
      const b = { x: f.x + (2 / 3) * (q.x - f.x), y: f.y + (2 / 3) * (q.y - f.y) };
      punti.push(...cubica(cur, a, b, f)); ctrl = q; cur = f;
    } else if (C === "A") {
      const rx = n(), ry = n(), rot = n(), grande = n() !== 0, orario = n() !== 0;
      const f = p(n(), n());
      punti.push(...arcoSvg(cur, rx, ry, rot, grande, orario, f)); cur = f; ctrl = null;
    } else { i++; }
  }
  chiudi(false);
  return tratti;
}

const lunghezzaCss = (v: string | null): { valore: number; mm: number | null } | null => {
  if (!v) return null;
  const m = /^\s*(-?[\d.]+(?:e[-+]?\d+)?)\s*(mm|cm|in|pt|pc|px|m)?\s*$/i.exec(v);
  if (!m) return null;
  const n = parseFloat(m[1]);
  const mmPer: Record<string, number> = { mm: 1, cm: 10, m: 1000, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, px: 25.4 / 96 };
  return { valore: n, mm: n * (mmPer[(m[2] ?? "px").toLowerCase()] ?? 25.4 / 96) };
};

/** Legge un SVG. I punti escono già in millimetri (dalla larghezza dichiarata, altrimenti 96 punti per pollice). */
export function leggiSvg(testo: string): Disegno {
  const avvisi: string[] = [];
  const doc = new DOMParser().parseFromString(testo, "image/svg+xml");
  const radice = doc.documentElement;
  if (!radice || radice.nodeName.toLowerCase() !== "svg") {
    return { tratti: [], avvisi: ["Il file non è un SVG leggibile."], unita: null };
  }
  // scala: millimetri per unità del disegno
  let scala = 25.4 / 96;
  const vb = (radice.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
  const larghezza = lunghezzaCss(radice.getAttribute("width"));
  if (vb.length === 4 && vb[2] > 0 && larghezza?.mm) scala = larghezza.mm / vb[2];
  else if (vb.length === 4 && !larghezza) avvisi.push("L'SVG non dichiara la larghezza: ho assunto 96 punti per pollice. Controlla le misure qui sotto.");

  const tratti: Tratto[] = [];
  let testi = 0;
  const num = (el: Element, nome: string) => parseFloat(el.getAttribute(nome) ?? "0") || 0;
  const visita = (el: Element, m: Matrice) => {
    const nome = el.nodeName.toLowerCase();
    if (["defs", "clippath", "mask", "pattern", "symbol", "marker", "metadata", "style", "title", "desc"].includes(nome)) return;
    const qui = per(m, matriceDa(el.getAttribute("transform")));
    let locali: Tratto[] = [];
    if (nome === "path") locali = trattiDaPath(el.getAttribute("d") ?? "");
    else if (nome === "line") locali = [{ punti: [{ x: num(el, "x1"), y: num(el, "y1") }, { x: num(el, "x2"), y: num(el, "y2") }], chiuso: false }];
    else if (nome === "rect") {
      const x = num(el, "x"), y = num(el, "y"), w = num(el, "width"), h = num(el, "height");
      if (w > 0 && h > 0) locali = [{ punti: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], chiuso: true }];
    } else if (nome === "circle" || nome === "ellipse") {
      const cx = num(el, "cx"), cy = num(el, "cy");
      const rx = nome === "circle" ? num(el, "r") : num(el, "rx"), ry = nome === "circle" ? num(el, "r") : num(el, "ry");
      if (rx > 0 && ry > 0) {
        const p: Punto[] = [];
        for (let i = 0; i < 72; i++) p.push({ x: cx + rx * Math.cos((i * Math.PI) / 36), y: cy + ry * Math.sin((i * Math.PI) / 36) });
        locali = [{ punti: p, chiuso: true }];
      }
    } else if (nome === "polyline" || nome === "polygon") {
      const v = (el.getAttribute("points") ?? "").split(/[\s,]+/).filter(Boolean).map(Number);
      const p: Punto[] = [];
      for (let i = 0; i + 1 < v.length; i += 2) p.push({ x: v[i], y: v[i + 1] });
      if (p.length > 1) locali = [{ punti: p, chiuso: nome === "polygon" }];
    } else if (nome === "text") testi++;
    else if (nome === "image") avvisi.push("Il file contiene un'immagine: non è un tracciato e non si può tagliare.");
    for (const t of locali) tratti.push({ chiuso: t.chiuso, punti: t.punti.map((p) => { const q = applica(qui, p); return { x: q.x * scala, y: q.y * scala }; }) });
    for (const figlio of Array.from(el.children)) visita(figlio, qui);
  };
  visita(radice, IDENTITA);
  if (testi) avvisi.push(`${testi} testi non letti: vanno convertiti in tracciati.`);
  if (tratti.length === 0) avvisi.push("Nel file non ho trovato linee da tagliare.");
  return { tratti, avvisi: [...new Set(avvisi)], unita: "mm" };
}

// ---------------------------------------------------------------------------------------------
// dai tratti ai contorni

/** Angolo oltre il quale la macchina deve rallentare davvero. */
const ANGOLO_BRUSCO = (30 * Math.PI) / 180;

function contaAngoli(punti: Punto[], chiuso: boolean): number {
  const n = punti.length;
  if (n < 3) return 0;
  let angoli = 0;
  const da = chiuso ? 0 : 1, a = chiuso ? n : n - 1;
  for (let i = da; i < a; i++) {
    const p = punti[(i - 1 + n) % n], q = punti[i], r = punti[(i + 1) % n];
    const a1 = Math.atan2(q.y - p.y, q.x - p.x), a2 = Math.atan2(r.y - q.y, r.x - q.x);
    let d = Math.abs(a2 - a1);
    if (d > Math.PI) d = Math.PI * 2 - d;
    if (d > ANGOLO_BRUSCO) angoli++;
  }
  return angoli;
}

/**
 * Unisce i tratti aperti che si toccano agli estremi (un rettangolo disegnato con quattro linee
 * è un contorno solo, non quattro ingressi) e scala tutto in millimetri.
 */
export function componiContorni(tratti: Tratto[], mmPerUnita = 1, tolleranzaMm = 0.05): Contorno[] {
  const scalati = tratti
    .map((t) => ({ chiuso: t.chiuso, punti: t.punti.map((p) => ({ x: p.x * mmPerUnita, y: p.y * mmPerUnita })) }))
    .filter((t) => t.punti.length > 1);
  const chiave = (p: Punto) => `${Math.round(p.x / (tolleranzaMm * 2))}|${Math.round(p.y / (tolleranzaMm * 2))}`;

  const finiti: Tratto[] = scalati.filter((t) => t.chiuso);
  const aperti = scalati.filter((t) => !t.chiuso);
  const usato = new Array(aperti.length).fill(false);
  const estremi = new Map<string, number[]>();
  const segna = (k: string, i: number) => { const l = estremi.get(k); if (l) l.push(i); else estremi.set(k, [i]); };
  aperti.forEach((t, i) => { segna(chiave(t.punti[0]), i); segna(chiave(t.punti[t.punti.length - 1]), i); });
  const vicino = (p: Punto, escluso: number): number => {
    // la griglia può dividere due punti vicini: si guardano anche le celle intorno
    const gx = Math.round(p.x / (tolleranzaMm * 2)), gy = Math.round(p.y / (tolleranzaMm * 2));
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const i of estremi.get(`${gx + dx}|${gy + dy}`) ?? []) {
        if (usato[i] || i === escluso) continue;
        const t = aperti[i].punti;
        if (dist(t[0], p) <= tolleranzaMm || dist(t[t.length - 1], p) <= tolleranzaMm) return i;
      }
    }
    return -1;
  };

  for (let i = 0; i < aperti.length; i++) {
    if (usato[i]) continue;
    usato[i] = true;
    let punti = [...aperti[i].punti];
    // allunga in coda, poi in testa
    for (let giro = 0; giro < 2; giro++) {
      for (;;) {
        const j = vicino(punti[punti.length - 1], i);
        if (j < 0) break;
        usato[j] = true;
        const t = aperti[j].punti;
        const dritto = dist(t[0], punti[punti.length - 1]) <= tolleranzaMm;
        punti.push(...(dritto ? t.slice(1) : [...t].reverse().slice(1)));
      }
      punti = punti.reverse();
    }
    const chiuso = punti.length > 2 && dist(punti[0], punti[punti.length - 1]) <= tolleranzaMm;
    if (chiuso) punti.pop();
    finiti.push({ punti, chiuso });
  }

  return finiti
    .map((t) => ({ punti: t.punti, chiuso: t.chiuso, lunghezza: lunghezzaDi(t.punti, t.chiuso), angoli: contaAngoli(t.punti, t.chiuso) }))
    .filter((c) => c.lunghezza > 0);
}

export type Misure = {
  contorni: number;
  chiusi: number;
  /** mm */
  lunghezza: number;
  angoli: number;
  /** spostamenti a vuoto fra un contorno e l'altro, mm */
  vuoto: number;
  /** ingombro in mm */
  larghezza: number;
  altezza: number;
};

export function misura(contorni: Contorno[]): Misure {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const c of contorni) for (const p of c.punti) {
    if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
  }
  if (!contorni.length) return { contorni: 0, chiusi: 0, lunghezza: 0, angoli: 0, vuoto: 0, larghezza: 0, altezza: 0 };
  // spostamenti a vuoto: dall'angolo della lastra, sempre al contorno più vicino
  let vuoto = 0;
  let qui: Punto = { x: minX, y: minY };
  const resta = contorni.map((c) => ({ inizio: c.punti[0], fine: c.chiuso ? c.punti[0] : c.punti[c.punti.length - 1] }));
  while (resta.length) {
    let migliore = 0, d = Infinity;
    for (let i = 0; i < resta.length; i++) {
      const di = dist(qui, resta[i].inizio);
      if (di < d) { d = di; migliore = i; }
    }
    vuoto += d;
    qui = resta[migliore].fine;
    resta.splice(migliore, 1);
  }
  return {
    contorni: contorni.length,
    chiusi: contorni.filter((c) => c.chiuso).length,
    lunghezza: contorni.reduce((s, c) => s + c.lunghezza, 0),
    angoli: contorni.reduce((s, c) => s + c.angoli, 0),
    vuoto,
    larghezza: maxX - minX,
    altezza: maxY - minY,
  };
}

// ---------------------------------------------------------------------------------------------
// parametri e stima

export type MaterialeTaglio = {
  id: string;
  nome: string;
  /** pantografo: null = non si lavora */
  cnc: { avanzamento: number; passata: number; affondo: number; spessoreMax: number } | null;
  /** laser: velocità in mm/min per spessore; null = non si taglia */
  laser: { punti: { spessore: number; velocita: number }[]; sfondamento: number } | null;
  /** perché una macchina non va bene: si mostra all'utente */
  notaCnc?: string;
  notaLaser?: string;
};

export type ParametriTaglio = {
  versione: number;
  cnc: { nome: string; rapido: number; accelerazione: number; risalita: number; attrezzaggioMin: number; /** €/ora macchina */ tariffaOra: number };
  laser: { nome: string; rapido: number; accelerazione: number; attrezzaggioMin: number; tariffaOra: number };
  /** margine di prudenza sul tempo di lavoro, % */
  prudenza: number;
  materiali: MaterialeTaglio[];
};

const L = (...p: [number, number][]) => p.map(([spessore, velocita]) => ({ spessore, velocita }));

/**
 * Valori di partenza, medio-bassi di proposito. Avanzamenti in mm/min, passata e spessori in mm,
 * sfondamento e risalita in secondi, accelerazione in mm/s². Il laser è pensato come un CO2 di
 * media potenza: se la macchina è diversa i suoi numeri vanno rifatti.
 */
export const PARAMETRI_TAGLIO_DEFAULT: ParametriTaglio = {
  versione: 1,
  cnc: { nome: "CNC Protek Unico", rapido: 15000, accelerazione: 600, risalita: 3, attrezzaggioMin: 10, tariffaOra: 60 },
  laser: { nome: "Laser", rapido: 12000, accelerazione: 2500, attrezzaggioMin: 5, tariffaOra: 60 },
  prudenza: 15,
  materiali: [
    { id: "mdf", nome: "MDF", cnc: { avanzamento: 3500, passata: 6, affondo: 800, spessoreMax: 40 }, laser: { punti: L([3, 800], [6, 300], [9, 130]), sfondamento: 1.5 } },
    { id: "multistrato", nome: "Multistrato / compensato", cnc: { avanzamento: 3000, passata: 6, affondo: 800, spessoreMax: 40 }, laser: { punti: L([3, 900], [6, 350], [9, 150]), sfondamento: 1.5 } },
    { id: "truciolare", nome: "Truciolare / OSB", cnc: { avanzamento: 3000, passata: 6, affondo: 800, spessoreMax: 40 }, laser: null, notaLaser: "Colle e densità irregolari: al laser brucia male." },
    { id: "massello", nome: "Legno massello", cnc: { avanzamento: 2500, passata: 5, affondo: 600, spessoreMax: 50 }, laser: { punti: L([3, 700], [6, 280], [10, 110]), sfondamento: 2 } },
    { id: "pvc-espanso", nome: "PVC espanso (Forex)", cnc: { avanzamento: 4500, passata: 10, affondo: 1200, spessoreMax: 30 }, laser: null, notaLaser: "Il PVC al laser sviluppa cloro: non si taglia." },
    { id: "plexiglass", nome: "Plexiglass (PMMA)", cnc: { avanzamento: 2000, passata: 4, affondo: 500, spessoreMax: 30 }, laser: { punti: L([3, 1000], [5, 500], [8, 250], [10, 160], [15, 80]), sfondamento: 1 } },
    { id: "policarbonato", nome: "Policarbonato", cnc: { avanzamento: 2000, passata: 4, affondo: 500, spessoreMax: 20 }, laser: null, notaLaser: "Al laser ingiallisce e fa fumo: si lavora col pantografo." },
    { id: "dibond", nome: "Alluminio composito (Dibond)", cnc: { avanzamento: 2500, passata: 4, affondo: 500, spessoreMax: 6 }, laser: null, notaLaser: "Le pelli d'alluminio non si tagliano con un laser CO2." },
    { id: "alluminio", nome: "Alluminio", cnc: { avanzamento: 1000, passata: 1, affondo: 200, spessoreMax: 10 }, laser: null, notaLaser: "Non si taglia con un laser CO2." },
    { id: "polistirene", nome: "Polistirene / polistirolo", cnc: { avanzamento: 5000, passata: 50, affondo: 1500, spessoreMax: 100 }, laser: null, notaLaser: "Al laser fonde e prende fuoco." },
    { id: "cartone", nome: "Cartone / cartoncino", cnc: null, notaCnc: "Troppo leggero per la fresa: si strappa.", laser: { punti: L([1, 2500], [3, 1500], [5, 800]), sfondamento: 0.3 } },
    { id: "tessuto", nome: "Tessuto / feltro", cnc: null, notaCnc: "Non si lavora col pantografo.", laser: { punti: L([1, 2500], [3, 1200]), sfondamento: 0.2 } },
  ],
};

const numero = (v: unknown, predefinito: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : predefinito);

/** Rimette in forma i parametri salvati: campi mancanti o rovinati tornano al valore di partenza. */
export function idrataParametriTaglio(raw: unknown): ParametriTaglio {
  const d = PARAMETRI_TAGLIO_DEFAULT;
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Partial<ParametriTaglio>;
  const materiali = Array.isArray(r.materiali) && r.materiali.length
    ? r.materiali
        .filter((m): m is MaterialeTaglio => !!m && typeof m === "object" && typeof m.id === "string")
        .map((m) => ({
          id: m.id,
          nome: typeof m.nome === "string" && m.nome.trim() ? m.nome : m.id,
          cnc: m.cnc && typeof m.cnc === "object"
            ? { avanzamento: numero(m.cnc.avanzamento, 2000), passata: numero(m.cnc.passata, 4) || 4, affondo: numero(m.cnc.affondo, 500) || 500, spessoreMax: numero(m.cnc.spessoreMax, 40) }
            : null,
          laser: m.laser && typeof m.laser === "object" && Array.isArray(m.laser.punti)
            ? {
                punti: m.laser.punti
                  .filter((p) => p && numero(p.spessore, 0) > 0 && numero(p.velocita, 0) > 0)
                  .sort((a, b) => a.spessore - b.spessore),
                sfondamento: numero(m.laser.sfondamento, 1),
              }
            : null,
          notaCnc: typeof m.notaCnc === "string" ? m.notaCnc : undefined,
          notaLaser: typeof m.notaLaser === "string" ? m.notaLaser : undefined,
        }))
        .map((m) => ({ ...m, laser: m.laser && m.laser.punti.length ? m.laser : null }))
    : d.materiali;
  return {
    versione: 1,
    cnc: {
      nome: typeof r.cnc?.nome === "string" ? r.cnc.nome : d.cnc.nome,
      rapido: numero(r.cnc?.rapido, d.cnc.rapido) || d.cnc.rapido,
      accelerazione: numero(r.cnc?.accelerazione, d.cnc.accelerazione) || d.cnc.accelerazione,
      risalita: numero(r.cnc?.risalita, d.cnc.risalita),
      attrezzaggioMin: numero(r.cnc?.attrezzaggioMin, d.cnc.attrezzaggioMin),
      tariffaOra: numero(r.cnc?.tariffaOra, d.cnc.tariffaOra),
    },
    laser: {
      nome: typeof r.laser?.nome === "string" ? r.laser.nome : d.laser.nome,
      rapido: numero(r.laser?.rapido, d.laser.rapido) || d.laser.rapido,
      accelerazione: numero(r.laser?.accelerazione, d.laser.accelerazione) || d.laser.accelerazione,
      attrezzaggioMin: numero(r.laser?.attrezzaggioMin, d.laser.attrezzaggioMin),
      tariffaOra: numero(r.laser?.tariffaOra, d.laser.tariffaOra),
    },
    prudenza: numero(r.prudenza, d.prudenza),
    materiali,
  };
}

/**
 * Velocità del laser a uno spessore: fra due punti della tabella si interpola (in scala
 * logaritmica, perché la velocità cala molto più in fretta dello spessore). Sotto il primo punto
 * vale il primo, oltre l'ultimo non si taglia.
 */
export function velocitaLaser(punti: { spessore: number; velocita: number }[], spessore: number): number | null {
  const p = [...punti].sort((a, b) => a.spessore - b.spessore);
  if (!p.length || spessore <= 0) return null;
  if (spessore <= p[0].spessore) return p[0].velocita;
  if (spessore > p[p.length - 1].spessore) return null;
  for (let i = 1; i < p.length; i++) {
    if (spessore <= p[i].spessore) {
      if (spessore === p[i].spessore) return p[i].velocita;
      const t = (Math.log(spessore) - Math.log(p[i - 1].spessore)) / (Math.log(p[i].spessore) - Math.log(p[i - 1].spessore));
      return Math.exp(Math.log(p[i - 1].velocita) + t * (Math.log(p[i].velocita) - Math.log(p[i - 1].velocita)));
    }
  }
  return null;
}

export type StimaMacchina = {
  macchina: "cnc" | "laser";
  nome: string;
  fattibile: boolean;
  /** se non è fattibile, perché */
  motivo?: string;
  /** passate per contorno (il laser ne fa una) */
  passate: number;
  /** velocità di taglio usata, mm/min */
  velocita: number;
  /** secondi, per UN pezzo */
  taglio: number;
  ingressi: number;
  angoli: number;
  vuoto: number;
  prudenza: number;
  /** secondi per un pezzo, tutto compreso tranne l'attrezzaggio */
  perPezzo: number;
  /** secondi, una volta per lavoro */
  attrezzaggio: number;
  /** secondi per tutti i pezzi, attrezzaggio compreso */
  totale: number;
};

const nonFattibile = (macchina: "cnc" | "laser", nome: string, motivo: string): StimaMacchina => ({
  macchina, nome, fattibile: false, motivo, passate: 0, velocita: 0, taglio: 0, ingressi: 0, angoli: 0, vuoto: 0, prudenza: 0, perPezzo: 0, attrezzaggio: 0, totale: 0,
});

export function stimaTaglio(m: Misure, materiale: MaterialeTaglio, spessore: number, pezzi: number, p: ParametriTaglio): { cnc: StimaMacchina; laser: StimaMacchina } {
  const n = Math.max(1, Math.floor(pezzi) || 1);
  const chiudi = (s: Omit<StimaMacchina, "prudenza" | "perPezzo" | "totale" | "fattibile">): StimaMacchina => {
    const lavoro = s.taglio + s.ingressi + s.angoli + s.vuoto;
    const prudenza = (lavoro * p.prudenza) / 100;
    const perPezzo = lavoro + prudenza;
    return { ...s, fattibile: true, prudenza, perPezzo, totale: s.attrezzaggio + perPezzo * n };
  };

  let cnc: StimaMacchina;
  if (m.lunghezza <= 0 || spessore <= 0) cnc = nonFattibile("cnc", p.cnc.nome, "Mancano il disegno o lo spessore.");
  else if (!materiale.cnc) cnc = nonFattibile("cnc", p.cnc.nome, materiale.notaCnc || "Questo materiale non si lavora col pantografo.");
  else if (materiale.cnc.spessoreMax > 0 && spessore > materiale.cnc.spessoreMax) cnc = nonFattibile("cnc", p.cnc.nome, `Oltre lo spessore massimo (${materiale.cnc.spessoreMax} mm).`);
  else {
    const c = materiale.cnc;
    const passate = Math.max(1, Math.ceil(spessore / c.passata - 1e-9));
    const v = c.avanzamento / 60; // mm/s
    cnc = chiudi({
      macchina: "cnc", nome: p.cnc.nome, passate, velocita: c.avanzamento,
      taglio: (m.lunghezza * passate) / v,
      // a ogni contorno: discesa nel materiale a ogni passata, più salita e posizionamento
      ingressi: m.contorni * ((spessore / (c.affondo / 60)) + p.cnc.risalita),
      // a ogni angolo la fresa frena e riparte: si perde circa velocità / accelerazione
      angoli: m.angoli * passate * (v / p.cnc.accelerazione),
      vuoto: m.vuoto / (p.cnc.rapido / 60),
      attrezzaggio: p.cnc.attrezzaggioMin * 60,
    });
  }

  let laser: StimaMacchina;
  if (m.lunghezza <= 0 || spessore <= 0) laser = nonFattibile("laser", p.laser.nome, "Mancano il disegno o lo spessore.");
  else if (!materiale.laser) laser = nonFattibile("laser", p.laser.nome, materiale.notaLaser || "Questo materiale non si taglia al laser.");
  else {
    const vel = velocitaLaser(materiale.laser.punti, spessore);
    if (vel == null) {
      const max = Math.max(...materiale.laser.punti.map((x) => x.spessore));
      laser = nonFattibile("laser", p.laser.nome, `Oltre lo spessore massimo (${max} mm).`);
    } else {
      const v = vel / 60;
      laser = chiudi({
        macchina: "laser", nome: p.laser.nome, passate: 1, velocita: vel,
        taglio: m.lunghezza / v,
        ingressi: m.contorni * materiale.laser.sfondamento,
        angoli: m.angoli * (v / p.laser.accelerazione),
        vuoto: m.vuoto / (p.laser.rapido / 60),
        attrezzaggio: p.laser.attrezzaggioMin * 60,
      });
    }
  }
  return { cnc, laser };
}

/** «1 h 12 min», «8 min 30 s», «45 s». */
export function durata(secondi: number): string {
  const s = Math.round(secondi);
  if (s < 60) return `${s} s`;
  const h = Math.floor(s / 3600), min = Math.floor((s % 3600) / 60), sec = s % 60;
  if (h > 0) return `${h} h ${String(min).padStart(2, "0")} min`;
  return sec ? `${min} min ${String(sec).padStart(2, "0")} s` : `${min} min`;
}

/** Riconosce il tipo di file dal nome e dal contenuto. */
export function tipoFile(nome: string, testo: string): "dxf" | "svg" | null {
  const n = nome.toLowerCase();
  if (n.endsWith(".svg") || /<svg[\s>]/i.test(testo.slice(0, 2000))) return "svg";
  if (n.endsWith(".dxf") || /^\s*0\s*\r?\n\s*SECTION/i.test(testo)) return "dxf";
  return null;
}

// ---------------------------------------------------------------------------------------------
// immagini (JPG, PNG): dai punti dell'immagine ai contorni
//
// Un'immagine non ha linee né misure: si decide quali punti sono «disegno» (più scuri di una
// soglia), se ne ricavano i contorni e la misura vera la dà l'utente. È una stima da preventivo:
// per tagliare, il file va comunque vettorializzato.

export type Immagine = { w: number; h: number; /** RGBA, 4 valori per punto */ dati: Uint8ClampedArray | Uint8Array | number[] };
/** «pieno»: sagome piene, si taglia lungo il bordo. «linee»: disegno a tratto, si taglia lungo la linea. */
export type ModoImmagine = "pieno" | "linee";

const luminanza = (d: Immagine["dati"], i: number) => {
  const a = d[i + 3] / 255;
  // il trasparente vale come bianco
  return (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) * a + 255 * (1 - a);
};

/** Soglia che separa meglio chiari e scuri (metodo di Otsu). */
export function sogliaAutomatica(im: Immagine): number {
  const isto = new Array(256).fill(0);
  const n = im.w * im.h;
  for (let p = 0; p < n; p++) isto[Math.min(255, Math.max(0, Math.round(luminanza(im.dati, p * 4))))]++;
  let somma = 0;
  for (let i = 0; i < 256; i++) somma += i * isto[i];
  let sommaB = 0, pesoB = 0, migliore = 0, soglia = 128;
  for (let i = 0; i < 256; i++) {
    pesoB += isto[i];
    if (!pesoB) continue;
    const pesoF = n - pesoB;
    if (!pesoF) break;
    sommaB += i * isto[i];
    const mB = sommaB / pesoB, mF = (somma - sommaB) / pesoF;
    const fra = pesoB * pesoF * (mB - mF) ** 2;
    if (fra > migliore) { migliore = fra; soglia = i; }
  }
  return soglia;
}

/** 1 dove c'è disegno (più scuro della soglia; al contrario se `inverti`). */
export function binarizza(im: Immagine, soglia: number, inverti = false): Uint8Array {
  const out = new Uint8Array(im.w * im.h);
  for (let p = 0; p < out.length; p++) {
    const scuro = luminanza(im.dati, p * 4) <= soglia;
    out[p] = scuro !== inverti ? 1 : 0;
  }
  return out;
}

function distanzaDaSegmento(p: Punto, a: Punto, b: Punto): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Toglie i punti che non spostano la linea più di `eps` (Douglas-Peucker): via la scaletta dei punti dell'immagine. */
export function semplifica(punti: Punto[], eps: number, chiuso = false): Punto[] {
  if (punti.length < 3) return punti;
  const aperta = (da: number, a: number, tieni: boolean[]) => {
    const pila: [number, number][] = [[da, a]];
    while (pila.length) {
      const [i, j] = pila.pop()!;
      let max = 0, k = -1;
      for (let x = i + 1; x < j; x++) {
        const d = distanzaDaSegmento(punti[x], punti[i], punti[j]);
        if (d > max) { max = d; k = x; }
      }
      if (k >= 0 && max > eps) { tieni[k] = true; pila.push([i, k], [k, j]); }
    }
  };
  const tieni = new Array(punti.length).fill(false);
  if (!chiuso) {
    tieni[0] = tieni[punti.length - 1] = true;
    aperta(0, punti.length - 1, tieni);
    return punti.filter((_, i) => tieni[i]);
  }
  // chiuso: si spezza nel punto più lontano dal primo e si semplificano le due metà
  let lontano = 0, max = 0;
  for (let i = 1; i < punti.length; i++) { const d = dist(punti[0], punti[i]); if (d > max) { max = d; lontano = i; } }
  const giro = [...punti, punti[0]];
  const t2 = new Array(giro.length).fill(false);
  t2[0] = t2[lontano] = t2[giro.length - 1] = true;
  const salva = punti; // `aperta` legge `punti`: si lavora sul giro chiuso
  punti = giro;
  aperta(0, lontano, t2);
  aperta(lontano, giro.length - 1, t2);
  punti = salva;
  const out = giro.filter((_, i) => t2[i]);
  out.pop();
  return out;
}

/** I bordi fra disegno e sfondo, come anelli chiusi (in punti dell'immagine). */
export function bordi(bin: Uint8Array, w: number, h: number): Tratto[] {
  const W = w + 1;
  const c = (x: number, y: number) => (x >= 0 && y >= 0 && x < w && y < h ? bin[y * w + x] : 0);
  // da ogni vertice della griglia partono al massimo due lati di bordo
  const esce = new Int32Array(W * (h + 1) * 2).fill(-1);
  const aggiungi = (da: number, a: number) => { if (esce[da * 2] < 0) esce[da * 2] = a; else esce[da * 2 + 1] = a; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!bin[y * w + x]) continue;
    const v00 = y * W + x, v10 = v00 + 1, v01 = v00 + W, v11 = v01 + 1;
    if (!c(x, y - 1)) aggiungi(v00, v10);
    if (!c(x + 1, y)) aggiungi(v10, v11);
    if (!c(x, y + 1)) aggiungi(v11, v01);
    if (!c(x - 1, y)) aggiungi(v01, v00);
  }
  const tratti: Tratto[] = [];
  const pt = (v: number): Punto => ({ x: v % W, y: Math.floor(v / W) });
  for (let v = 0; v < W * (h + 1); v++) {
    while (esce[v * 2] >= 0 || esce[v * 2 + 1] >= 0) {
      const punti: Punto[] = [];
      let qui = v, prima = -1;
      for (;;) {
        punti.push(pt(qui));
        const a = esce[qui * 2], b = esce[qui * 2 + 1];
        let slot = a >= 0 ? 0 : 1;
        if (a >= 0 && b >= 0 && prima >= 0) {
          // due uscite (due macchie che si toccano di spigolo): si gira sempre dalla stessa parte
          const p0 = pt(prima), p1 = pt(qui), pa = pt(a);
          const giro = (p1.x - p0.x) * (pa.y - p1.y) - (p1.y - p0.y) * (pa.x - p1.x);
          slot = giro > 0 ? 0 : 1;
        }
        const dopo = esce[qui * 2 + slot];
        if (dopo < 0) break;
        esce[qui * 2 + slot] = -1;
        prima = qui;
        qui = dopo;
        if (qui === v) break;
      }
      if (punti.length >= 4) tratti.push({ punti, chiuso: true });
    }
  }
  return tratti;
}

/** Riduce il disegno a linee larghe un punto (Zhang-Suen). Modifica e restituisce una copia. */
export function assottiglia(origine: Uint8Array, w: number, h: number): Uint8Array {
  const b = Uint8Array.from(origine);
  const g = (x: number, y: number) => (x >= 0 && y >= 0 && x < w && y < h ? b[y * w + x] : 0);
  let cambiato = true;
  const via: number[] = [];
  while (cambiato) {
    cambiato = false;
    for (let passo = 0; passo < 2; passo++) {
      via.length = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (!b[y * w + x]) continue;
        const p2 = g(x, y - 1), p3 = g(x + 1, y - 1), p4 = g(x + 1, y), p5 = g(x + 1, y + 1);
        const p6 = g(x, y + 1), p7 = g(x - 1, y + 1), p8 = g(x - 1, y), p9 = g(x - 1, y - 1);
        const vicini = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
        if (vicini < 2 || vicini > 6) continue;
        const s = [p2, p3, p4, p5, p6, p7, p8, p9, p2];
        let salti = 0;
        for (let i = 0; i < 8; i++) if (!s[i] && s[i + 1]) salti++;
        if (salti !== 1) continue;
        if (passo === 0 ? (p2 * p4 * p6 === 0 && p4 * p6 * p8 === 0) : (p2 * p4 * p8 === 0 && p2 * p6 * p8 === 0)) via.push(y * w + x);
      }
      for (const i of via) b[i] = 0;
      if (via.length) cambiato = true;
    }
  }
  return b;
}

/** Le linee di un disegno già assottigliato, come spezzate (in punti dell'immagine). */
export function lineeDaScheletro(s: Uint8Array, w: number, h: number): Tratto[] {
  const DX = [0, 1, 1, 1, 0, -1, -1, -1], DY = [-1, -1, 0, 1, 1, 1, 0, -1];
  const g = (x: number, y: number) => (x >= 0 && y >= 0 && x < w && y < h ? s[y * w + x] : 0);
  // vicini di un punto; un vicino in diagonale non conta se ci si arriva anche di lato (evita i triangolini)
  const vicini = (i: number): number[] => {
    const x = i % w, y = Math.floor(i / w), out: number[] = [];
    for (let d = 0; d < 8; d++) {
      const nx = x + DX[d], ny = y + DY[d];
      if (!g(nx, ny)) continue;
      if (d % 2 === 1 && (g(x + DX[d], y) || g(x, y + DY[d]))) continue;
      out.push(ny * w + nx);
    }
    return out;
  };
  const grado = new Uint8Array(w * h);
  for (let i = 0; i < s.length; i++) if (s[i]) grado[i] = vicini(i).length;
  const nodo = (i: number) => grado[i] !== 2;
  const visto = new Uint8Array(w * h);
  const fatti = new Set<string>();
  const pt = (i: number): Punto => ({ x: (i % w) + 0.5, y: Math.floor(i / w) + 0.5 });
  const tratti: Tratto[] = [];

  for (let i = 0; i < s.length; i++) {
    if (!s[i] || !nodo(i)) continue;
    if (grado[i] === 0) continue; // un punto isolato non è una linea
    for (const primo of vicini(i)) {
      if (!nodo(primo) && visto[primo]) continue;
      const chiave = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
      if (nodo(primo)) {
        if (fatti.has(chiave(i, primo))) continue;
        fatti.add(chiave(i, primo));
        tratti.push({ punti: [pt(i), pt(primo)], chiuso: false });
        continue;
      }
      const punti = [pt(i)];
      let prima = i, qui = primo;
      while (!nodo(qui)) {
        visto[qui] = 1;
        punti.push(pt(qui));
        const v = vicini(qui);
        const dopo = v[0] === prima ? v[1] : v[0];
        prima = qui; qui = dopo;
      }
      punti.push(pt(qui));
      tratti.push({ punti, chiuso: false });
    }
  }
  // quello che resta sono anelli senza incroci
  for (let i = 0; i < s.length; i++) {
    if (!s[i] || nodo(i) || visto[i]) continue;
    const punti: Punto[] = [];
    let prima = -1, qui = i;
    while (!visto[qui]) {
      visto[qui] = 1;
      punti.push(pt(qui));
      const v = vicini(qui);
      const dopo = v[0] === prima ? v[1] : v[0];
      prima = qui; qui = dopo;
      if (qui === undefined) break;
    }
    if (punti.length > 2) tratti.push({ punti, chiuso: true });
  }
  return tratti;
}

/**
 * Dall'immagine ai tratti, in punti dell'immagine (la misura vera si applica dopo, con la scala).
 * `larghezzaPunti` è l'ingombro del disegno trovato: serve a ricavare i millimetri per punto.
 */
export function tracciaImmagine(im: Immagine, opzioni: { soglia: number; inverti?: boolean; modo: ModoImmagine }): Disegno & { larghezzaPunti: number; copertura: number } {
  const bin = binarizza(im, opzioni.soglia, opzioni.inverti);
  let pieni = 0;
  for (let i = 0; i < bin.length; i++) pieni += bin[i];
  const copertura = bin.length ? pieni / bin.length : 0;
  const avvisi: string[] = [];
  const grezzi = opzioni.modo === "linee" ? lineeDaScheletro(assottiglia(bin, im.w, im.h), im.w, im.h) : bordi(bin, im.w, im.h);
  // via i puntini (grana del JPG) e la scaletta dei punti
  const minimo = Math.max(6, Math.max(im.w, im.h) * 0.006);
  const tratti = grezzi
    .map((t) => ({ chiuso: t.chiuso, punti: semplifica(t.punti, 1.2, t.chiuso) }))
    .filter((t) => t.punti.length > 1 && lunghezzaDi(t.punti, t.chiuso) >= minimo);
  let minX = Infinity, maxX = -Infinity;
  for (const t of tratti) for (const p of t.punti) { if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x; }
  if (!tratti.length) avvisi.push("Nell'immagine non ho trovato contorni: prova a spostare la soglia o a invertire chiaro e scuro.");
  else if (tratti.length > 400) avvisi.push(`Ho trovato ${tratti.length} contorni: probabilmente è una foto o un'immagine sfumata, e il tempo non è affidabile.`);
  if (copertura > 0.6) avvisi.push("Più di metà dell'immagine risulta «disegno»: forse va invertito chiaro e scuro.");
  return { tratti, avvisi, unita: null, larghezzaPunti: tratti.length ? maxX - minX : 0, copertura };
}

/** Sagoma piena o disegno a linee? Le linee coprono poca superficie rispetto al loro ingombro. */
export function modoProbabile(im: Immagine, soglia: number, inverti = false): ModoImmagine {
  const bin = binarizza(im, soglia, inverti);
  let pieni = 0, minX = im.w, maxX = -1, minY = im.h, maxY = -1;
  for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) {
    if (!bin[y * im.w + x]) continue;
    pieni++;
    if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  if (!pieni) return "pieno";
  const ingombro = (maxX - minX + 1) * (maxY - minY + 1);
  return pieni / ingombro < 0.12 ? "linee" : "pieno";
}

export const ESTENSIONI_IMMAGINE = [".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif"];
export const eImmagine = (nome: string, tipoMime = "") =>
  tipoMime.startsWith("image/") && !tipoMime.includes("svg") ? true : ESTENSIONI_IMMAGINE.some((e) => nome.toLowerCase().endsWith(e));

// ---------------------------------------------------------------------------------------------
// il file di taglio salvato sul pezzo: quello che serve per ridisegnarlo e per dire quanti pezzi

export type FileTaglio = {
  id: string;
  /** nome del file caricato */
  nome: string;
  /** quanti pezzi si tagliano da questo file */
  pezzi: number;
  /** ingombro in mm */
  larghezzaMm: number;
  altezzaMm: number;
  /** metri di taglio di un pezzo */
  lunghezzaM: number;
  materiale: string;
  spessoreMm: number;
  /** tempo stimato per tutti i pezzi, in secondi; null se quella macchina non lo fa */
  tempoCncSec: number | null;
  tempoLaserSec: number | null;
  /** vero se i tempi li ha scritti l'utente al posto del calcolo */
  tempoAMano?: boolean;
  /** la macchina il cui tempo va nel prezzo del pezzo; null = solo il disegno */
  macchina?: "cnc" | "laser" | null;
  /** il tempo di quella macchina, diviso: così cambiando i pezzi si ricalcola */
  secAttrezzaggio?: number;
  secPerPezzo?: number;
  /** €/ora della macchina al momento del salvataggio */
  tariffaOra?: number;
  /** il disegno alleggerito: spezzate [x0, y0, x1, y1, …] in mm dall'angolo in alto a sinistra, z = 1 se chiusa */
  linee: { p: number[]; z: 0 | 1 }[];
};

/** Punti massimi del disegno salvato: abbastanza per riconoscerlo, pochi per non appesantire i documenti. */
const PUNTI_MAX = 1200;

/**
 * Alleggerisce i contorni per salvarli col pezzo. `ySale` = nel file la y cresce verso l'alto (DXF):
 * si capovolge, così il disegno salvato è sempre «come si vede».
 */
export function lineeLeggere(contorni: Contorno[], ySale: boolean): { linee: FileTaglio["linee"]; larghezzaMm: number; altezzaMm: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const c of contorni) for (const p of c.punti) {
    if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
  }
  if (!contorni.length) return { linee: [], larghezzaMm: 0, altezzaMm: 0 };
  const w = maxX - minX, h = maxY - minY;
  let eps = Math.max(w, h) / 600;
  let ridotti: { punti: Punto[]; chiuso: boolean }[] = [];
  for (let giro = 0; giro < 8; giro++) {
    ridotti = contorni.map((c) => ({ chiuso: c.chiuso, punti: semplifica(c.punti, eps, c.chiuso) }));
    if (ridotti.reduce((s, c) => s + c.punti.length, 0) <= PUNTI_MAX) break;
    eps *= 1.8;
  }
  const r = (n: number) => Math.round(n * 10) / 10;
  return {
    larghezzaMm: r(w), altezzaMm: r(h),
    linee: ridotti.map((c) => ({ z: c.chiuso ? 1 : 0, p: c.punti.flatMap((p) => [r(p.x - minX), r(ySale ? maxY - p.y : p.y - minY)]) })),
  };
}

/** Il tracciato SVG di un file di taglio salvato. */
export function tracciatoSvg(linee: FileTaglio["linee"]): string {
  return linee.map((l) => {
    let d = "";
    for (let i = 0; i + 1 < l.p.length; i += 2) d += `${i ? "L" : "M"}${l.p[i]} ${l.p[i + 1]}`;
    return d + (l.z ? "Z" : "");
  }).join("");
}

/** I file di taglio di un pezzo, ripuliti: quelli rovinati o senza disegno si scartano. */
export function fileTaglioValidi(raw: unknown): FileTaglio[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((f): f is FileTaglio =>
    !!f && typeof f === "object" && typeof (f as FileTaglio).nome === "string" && Array.isArray((f as FileTaglio).linee) && (f as FileTaglio).linee.length > 0,
  ).map((f) => ({ ...f, pezzi: Math.max(1, Math.floor(Number(f.pezzi)) || 1) }));
}

// ---------------------------------------------------------------------------------------------
// ritaglio: simulare solo una parte del disegno

export type Rettangolo = { x0: number; y0: number; x1: number; y1: number };

export function ingombro(contorni: { punti: Punto[] }[]): Rettangolo | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of contorni) for (const p of c.punti) {
    if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
  }
  return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null;
}

/** La parte del segmento a→b che sta nel rettangolo (Liang-Barsky); null se è tutto fuori. */
function tagliaSegmento(a: Punto, b: Punto, r: Rettangolo): [Punto, Punto] | null {
  const dx = b.x - a.x, dy = b.y - a.y;
  let t0 = 0, t1 = 1;
  const prove: [number, number][] = [[-dx, a.x - r.x0], [dx, r.x1 - a.x], [-dy, a.y - r.y0], [dy, r.y1 - a.y]];
  for (const [p, q] of prove) {
    if (p === 0) { if (q < 0) return null; continue; }
    const t = q / p;
    if (p < 0) { if (t > t1) return null; if (t > t0) t0 = t; }
    else { if (t < t0) return null; if (t < t1) t1 = t; }
  }
  return [{ x: a.x + t0 * dx, y: a.y + t0 * dy }, { x: a.x + t1 * dx, y: a.y + t1 * dy }];
}

/**
 * Tiene solo quello che cade nel rettangolo: i contorni tutti dentro restano com'erano, quelli a
 * cavallo vengono tagliati sul bordo (e diventano aperti), quelli fuori spariscono.
 */
export function ritaglia(contorni: { punti: Punto[]; chiuso: boolean }[], area: Rettangolo): Tratto[] {
  const r = { x0: Math.min(area.x0, area.x1), y0: Math.min(area.y0, area.y1), x1: Math.max(area.x0, area.x1), y1: Math.max(area.y0, area.y1) };
  const dentro = (p: Punto) => p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1;
  const out: Tratto[] = [];
  for (const c of contorni) {
    if (c.punti.every(dentro)) { out.push({ punti: c.punti, chiuso: c.chiuso }); continue; }
    const giro = c.chiuso ? [...c.punti, c.punti[0]] : c.punti;
    let corrente: Punto[] = [];
    const chiudi = () => { if (corrente.length > 1) out.push({ punti: corrente, chiuso: false }); corrente = []; };
    for (let i = 1; i < giro.length; i++) {
      const pezzo = tagliaSegmento(giro[i - 1], giro[i], r);
      if (!pezzo || dist(pezzo[0], pezzo[1]) === 0) { chiudi(); continue; }
      if (corrente.length && dist(corrente[corrente.length - 1], pezzo[0]) > 1e-9) chiudi();
      if (!corrente.length) corrente.push(pezzo[0]);
      corrente.push(pezzo[1]);
      if (dist(pezzo[1], giro[i]) > 1e-9) chiudi(); // il segmento esce dal rettangolo
    }
    chiudi();
  }
  return out;
}
