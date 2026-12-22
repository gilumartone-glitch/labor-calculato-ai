/**
 * Dal file di un modello 3D (STL o OBJ) alle sue misure vere: volume, superficie, ingombro,
 * sbalzi. Qui non si stima niente: sono somme sui triangoli del modello. Nessuna lettura o
 * scrittura, nessuna dipendenza.
 *
 * Le misure escono nelle unità del file. La scala in millimetri la decide chi chiama, perché i
 * modelli generati da un'immagine (Tripo e simili) non hanno una misura vera.
 */

/** Triangoli del modello: 9 numeri per triangolo (x, y, z dei tre vertici). */
export type Triangoli = Float32Array;
export type AsseSu = "z" | "y";

const ASCII = new TextDecoder("utf-8");

function stlBinario(buf: ArrayBuffer): Triangoli | null {
  if (buf.byteLength < 84) return null;
  const v = new DataView(buf);
  const n = v.getUint32(80, true);
  if (n === 0 || 84 + n * 50 > buf.byteLength) return null;
  const tri = new Float32Array(n * 9);
  for (let i = 0; i < n; i++) {
    const o = 84 + i * 50 + 12; // i primi 12 byte sono la normale: si ricalcola dai vertici
    for (let k = 0; k < 9; k++) tri[i * 9 + k] = v.getFloat32(o + k * 4, true);
  }
  return tri;
}

function stlTesto(testo: string): Triangoli | null {
  const numeri: number[] = [];
  const re = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(testo))) numeri.push(Number(m[1]), Number(m[2]), Number(m[3]));
  const n = Math.floor(numeri.length / 9);
  return n > 0 ? Float32Array.from(numeri.slice(0, n * 9)) : null;
}

function obj(testo: string): Triangoli | null {
  const v: number[] = [];
  const tri: number[] = [];
  for (const riga of testo.split(/\r?\n/)) {
    if (riga.startsWith("v ")) {
      const p = riga.trim().split(/\s+/);
      v.push(Number(p[1]), Number(p[2]), Number(p[3]));
    } else if (riga.startsWith("f ")) {
      // «f 1/2/3 4/5/6 …»: conta solo l'indice del vertice; gli indici negativi partono dalla fine
      const ind = riga.trim().split(/\s+/).slice(1).map((x) => {
        const i = parseInt(x, 10);
        return i < 0 ? v.length / 3 + i : i - 1;
      });
      // le facce con più di tre lati si aprono a ventaglio
      for (let k = 1; k + 1 < ind.length; k++) {
        for (const i of [ind[0], ind[k], ind[k + 1]]) tri.push(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]);
      }
    }
  }
  return tri.length >= 9 && tri.every(Number.isFinite) ? Float32Array.from(tri) : null;
}

/** Legge un modello STL (binario o di testo) oppure OBJ. Null se il file non è uno di questi o è vuoto. */
export function leggiModello(buf: ArrayBuffer, nome: string): Triangoli | null {
  const n = nome.toLowerCase();
  if (n.endsWith(".obj")) return obj(ASCII.decode(buf));
  if (!n.endsWith(".stl")) return null;
  // un STL di testo comincia con «solid», ma anche certi binari: decide la lunghezza dichiarata
  const binario = stlBinario(buf);
  if (binario) return binario;
  return stlTesto(ASCII.decode(buf));
}

export type MisureModello = {
  triangoli: number;
  /** nelle unità del file, al cubo */
  volume: number;
  /** nelle unità del file, al quadrato */
  area: number;
  /** ingombro nelle unità del file: larghezza (x), profondità (y), altezza (lungo l'asse verticale) */
  ingombro: [number, number, number];
  /** vero se la superficie è chiusa: solo allora il volume è affidabile */
  chiuso: boolean;
  /** volume d'aria sotto le parti a sbalzo (oltre 45°), fino al piano: lì andrebbero i supporti */
  sottoSbalzi: number;
  /** superficie rivolta in giù oltre i 45° e staccata dal piano */
  areaSbalzi: number;
  /** superficie quasi orizzontale (entro 45° dal piano), sopra e sotto: lì la stampa mette le chiusure, altrove le pareti */
  areaOrizzontale: number;
};

/**
 * Misura il modello. `su` è l'asse verticale del file: «z» per i file fatti per la stampa,
 * «y» per molti modelli esportati dai programmi di grafica. Conta per l'altezza e per gli sbalzi.
 */
export function misuraModello(tri: Triangoli, su: AsseSu = "z"): MisureModello {
  const n = Math.floor(tri.length / 9);
  // con l'asse y in alto si gira il modello: (x, y, z) → (x, −z, y)
  const X = (i: number) => tri[i];
  const Y = su === "z" ? (i: number) => tri[i + 1] : (i: number) => -tri[i + 2];
  const Z = su === "z" ? (i: number) => tri[i + 2] : (i: number) => tri[i + 1];

  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < n * 9; i += 3) {
    const x = X(i), y = Y(i), z = Z(i);
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  if (n === 0) return { triangoli: 0, volume: 0, area: 0, ingombro: [0, 0, 0], chiuso: false, sottoSbalzi: 0, areaSbalzi: 0, areaOrizzontale: 0 };
  // i conti si fanno attorno al centro: con modelli lontani dall'origine i numeri piccoli si perderebbero
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, cz = (minZ + maxZ) / 2;
  const alto = maxZ - minZ;
  let volume6 = 0, area = 0, sx = 0, sy = 0, sz = 0, sottoSbalzi = 0, areaSbalzi = 0, areaOrizzontale = 0;
  for (let t = 0; t < n; t++) {
    const i = t * 9;
    const ax = X(i) - cx, ay = Y(i) - cy, az = Z(i) - cz;
    const bx = X(i + 3) - cx, by = Y(i + 3) - cy, bz = Z(i + 3) - cz;
    const dx = X(i + 6) - cx, dy = Y(i + 6) - cy, dz = Z(i + 6) - cz;
    // prodotto vettoriale dei due lati: direzione = normale, lunghezza = doppio dell'area
    const ux = bx - ax, uy = by - ay, uz = bz - az, wx = dx - ax, wy = dy - ay, wz = dz - az;
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const doppia = Math.hypot(nx, ny, nz);
    if (doppia === 0) continue;
    area += doppia / 2;
    if (Math.abs(nz) / doppia > Math.SQRT1_2) areaOrizzontale += doppia / 2;
    sx += nx; sy += ny; sz += nz;
    volume6 += ax * (by * dz - bz * dy) - ay * (bx * dz - bz * dx) + az * (bx * dy - by * dx);
    // sbalzo: faccia rivolta in giù più di 45° dalla verticale, e non appoggiata sul piano
    const quota = (az + bz + dz) / 3 + cz - minZ;
    if (nz / doppia < -Math.SQRT1_2 && quota > alto * 0.01) {
      const proiettata = -nz / 2;
      areaSbalzi += proiettata;
      sottoSbalzi += proiettata * quota;
    }
  }
  // in una superficie chiusa le facce si compensano: la somma delle normali pesate per l'area è zero
  const chiuso = area > 0 && Math.hypot(sx, sy, sz) / 2 < area * 1e-3;
  return { triangoli: n, volume: Math.abs(volume6) / 6, area, ingombro: [maxX - minX, maxY - minY, alto], chiuso, sottoSbalzi, areaSbalzi, areaOrizzontale };
}

/**
 * Di quanto ingrandire il modello per portarlo alle misure scritte (in mm): larghezza, profondità,
 * altezza, zero = non scritta. Vale la prima misura scritta partendo dall'altezza, che è quella che
 * si conosce più spesso. `discordi` segnala se un'altra misura scritta non torna con quella scala
 * (il pezzo voluto non ha le proporzioni del modello). Senza misure scritte la scala è 1: il file è in mm.
 */
export function scalaModello(ingombro: [number, number, number], misureMm: number[]): { scala: number; daMisura: number | null; discordi: boolean } {
  const ordine = [2, 0, 1];
  const guida = ordine.find((i) => misureMm[i] > 0 && ingombro[i] > 0);
  if (guida === undefined) return { scala: 1, daMisura: null, discordi: false };
  const scala = misureMm[guida] / ingombro[guida];
  const discordi = ordine.some((i) => i !== guida && misureMm[i] > 0 && ingombro[i] > 0 && Math.abs(ingombro[i] * scala - misureMm[i]) > misureMm[i] * 0.05 + 1);
  return { scala, daMisura: guida, discordi };
}

/**
 * Vero se le misure in millimetri non possono essere quelle di un pezzo da stampare: il file non è in
 * scala vera (succede coi modelli generati da un'immagine). Sotto i 5 mm o sopra i 3 metri sul lato lungo.
 */
export function scalaDubbia(ingombroMm: number[]): boolean {
  const lato = Math.max(0, ...ingombroMm);
  return lato < 5 || lato > 3000;
}

/** Riduce i triangoli a un numero che si disegna in fretta, prendendone uno ogni tanti. */
export function campione(tri: Triangoli, massimo: number): Triangoli {
  const n = Math.floor(tri.length / 9);
  if (n <= massimo) return tri;
  const passo = Math.ceil(n / massimo);
  const out = new Float32Array(Math.ceil(n / passo) * 9);
  let k = 0;
  for (let t = 0; t < n; t += passo) { out.set(tri.subarray(t * 9, t * 9 + 9), k); k += 9; }
  return out.subarray(0, k);
}
