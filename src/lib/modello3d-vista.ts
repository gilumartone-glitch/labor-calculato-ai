import { campione, type AsseSu, type Triangoli } from "./modello3d";

/**
 * Disegna il modello visto di tre quarti, a facce ombreggiate, e lo restituisce come immagine:
 * serve da anteprima e va sul preventivo. Si disegnano prima le facce lontane, poi le vicine.
 */
export function disegnaModello(tutti: Triangoli, su: AsseSu): string {
  const tri = campione(tutti, 45000);
  const n = tri.length / 9;
  const giro = (-35 * Math.PI) / 180, inclina = (22 * Math.PI) / 180;
  const cg = Math.cos(giro), sg = Math.sin(giro), ci = Math.cos(inclina), si = Math.sin(inclina);
  // punto del modello → [orizzontale, verticale, profondità] sullo schermo
  const vista = (i: number): [number, number, number] => {
    const x = tri[i], y = su === "z" ? tri[i + 1] : -tri[i + 2], z = su === "z" ? tri[i + 2] : tri[i + 1];
    const xr = x * cg - y * sg, yr = x * sg + y * cg;
    return [xr, yr * si + z * ci, yr * ci - z * si];
  };
  const facce: { p: number[]; d: number; luce: number }[] = [];
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let t = 0; t < n; t++) {
    const a = vista(t * 9), b = vista(t * 9 + 3), c = vista(t * 9 + 6);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const l = Math.hypot(nx, ny, nz);
    // Sullo schermo gli assi sono (destra, alto, lontano): è una terna speculare rispetto a quella del
    // modello, quindi il prodotto vettoriale esce col segno opposto alla normale vera della faccia.
    if (l === 0 || nz < 0) continue; // faccia girata dall'altra parte: non si vede
    for (const q of [a, b, c]) { if (q[0] < minX) minX = q[0]; if (q[0] > maxX) maxX = q[0]; if (q[1] < minY) minY = q[1]; if (q[1] > maxY) maxY = q[1]; }
    // luce da sinistra in alto, davanti
    const luce = Math.max(0, (0.45 * nx - 0.55 * ny + 0.7 * nz) / l);
    facce.push({ p: [a[0], a[1], b[0], b[1], c[0], c[1]], d: (a[2] + b[2] + c[2]) / 3, luce });
  }
  const L = 640, A = 480, bordo = 24;
  const tela = document.createElement("canvas");
  tela.width = L; tela.height = A;
  const ctx = tela.getContext("2d");
  if (!ctx || !facce.length) return "";
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, L, A);
  const k = Math.min((L - bordo * 2) / Math.max(maxX - minX, 1e-9), (A - bordo * 2) / Math.max(maxY - minY, 1e-9));
  const ox = (L - (maxX - minX) * k) / 2, oy = (A - (maxY - minY) * k) / 2;
  facce.sort((f, g) => g.d - f.d);
  for (const f of facce) {
    const g = Math.round(70 + 165 * f.luce);
    ctx.fillStyle = ctx.strokeStyle = `rgb(${g},${g},${Math.min(255, g + 6)})`;
    ctx.beginPath();
    ctx.moveTo(ox + (f.p[0] - minX) * k, A - oy - (f.p[1] - minY) * k);
    ctx.lineTo(ox + (f.p[2] - minX) * k, A - oy - (f.p[3] - minY) * k);
    ctx.lineTo(ox + (f.p[4] - minX) * k, A - oy - (f.p[5] - minY) * k);
    ctx.closePath();
    ctx.fill();
    ctx.stroke(); // chiude le fessure fra una faccia e l'altra
  }
  return tela.toDataURL("image/jpeg", 0.85);
}
