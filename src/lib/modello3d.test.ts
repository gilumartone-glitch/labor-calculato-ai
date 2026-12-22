import { describe, expect, it } from "vitest";
import { campione, leggiModello, misuraModello, scalaDubbia, scalaModello } from "./modello3d";

/** Un parallelepipedo a×b×c con un vertice in (ox, oy, oz), facce rivolte in fuori. */
const scatola = (a: number, b: number, c: number, ox = 0, oy = 0, oz = 0): number[] => {
  const p = (x: number, y: number, z: number) => [ox + x * a, oy + y * b, oz + z * c];
  const q = (v: number[][]) => [...v[0], ...v[1], ...v[2], ...v[0], ...v[2], ...v[3]];
  return [
    ...q([p(0, 0, 0), p(0, 1, 0), p(1, 1, 0), p(1, 0, 0)]), // sotto
    ...q([p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1)]), // sopra
    ...q([p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1)]),
    ...q([p(1, 0, 0), p(1, 1, 0), p(1, 1, 1), p(1, 0, 1)]),
    ...q([p(1, 1, 0), p(0, 1, 0), p(0, 1, 1), p(1, 1, 1)]),
    ...q([p(0, 1, 0), p(0, 0, 0), p(0, 0, 1), p(0, 1, 1)]),
  ];
};
const stlBin = (v: number[]): ArrayBuffer => {
  const n = v.length / 9;
  const buf = new ArrayBuffer(84 + n * 50);
  const d = new DataView(buf);
  d.setUint32(80, n, true);
  for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) d.setFloat32(84 + i * 50 + 12 + k * 4, v[i * 9 + k], true);
  return buf;
};
const testo = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;

describe("misure di un modello 3D", () => {
  it("di una scatola dà volume, superficie e ingombro esatti", () => {
    const m = misuraModello(Float32Array.from(scatola(20, 30, 40)));
    expect(m.volume).toBeCloseTo(24000, 3);
    expect(m.area).toBeCloseTo(2 * (20 * 30 + 20 * 40 + 30 * 40), 3);
    expect(m.ingombro).toEqual([20, 30, 40]);
    expect(m.chiuso).toBe(true);
    expect(m.sottoSbalzi).toBe(0); // la faccia di sotto è appoggiata al piano: non è uno sbalzo
    expect(m.areaOrizzontale).toBeCloseTo(2 * 20 * 30, 3); // sopra e sotto; i quattro fianchi sono pareti
  });

  it("il volume non dipende da dove sta il modello", () => {
    const m = misuraModello(Float32Array.from(scatola(20, 30, 40, 5000, -3000, 800)));
    expect(m.volume).toBeCloseTo(24000, 0);
    expect(m.chiuso).toBe(true);
  });

  it("con l'asse y in alto l'altezza è quella lungo y", () => {
    const m = misuraModello(Float32Array.from(scatola(20, 30, 40)), "y");
    expect(m.ingombro).toEqual([20, 40, 30]);
    expect(m.volume).toBeCloseTo(24000, 3);
    expect(m.areaOrizzontale).toBeCloseTo(2 * 20 * 40, 3);
  });

  it("un tavolo: sotto il piano ci sono gli sbalzi, fino a terra", () => {
    // piano 100×100×10 a quota 50, una gamba 20×20×50 al centro
    const m = misuraModello(Float32Array.from([...scatola(100, 100, 10, 0, 0, 50), ...scatola(20, 20, 50, 40, 40, 0)]));
    expect(m.areaSbalzi).toBeCloseTo(100 * 100, 3); // tutta la faccia di sotto del piano
    expect(m.sottoSbalzi).toBeCloseTo(100 * 100 * 50, 0);
  });

  it("una superficie aperta non è chiusa", () => {
    const senzaCoperchio = scatola(10, 10, 10).slice(0, 18).concat(scatola(10, 10, 10).slice(36));
    expect(misuraModello(Float32Array.from(senzaCoperchio)).chiuso).toBe(false);
    expect(misuraModello(new Float32Array(0)).triangoli).toBe(0);
  });
});

describe("lettura dei file", () => {
  it("STL binario", () => {
    const tri = leggiModello(stlBin(scatola(1, 2, 3)), "pezzo.STL")!;
    expect(tri.length).toBe(12 * 9);
    expect(misuraModello(tri).volume).toBeCloseTo(6, 5);
  });

  it("STL di testo", () => {
    const v = scatola(1, 2, 3);
    let s = "solid pezzo\n";
    for (let i = 0; i < v.length; i += 9) s += `facet normal 0 0 0\n outer loop\n  vertex ${v[i]} ${v[i + 1]} ${v[i + 2]}\n  vertex ${v[i + 3]} ${v[i + 4]} ${v[i + 5]}\n  vertex ${v[i + 6]} ${v[i + 7]} ${v[i + 8]}\n endloop\nendfacet\n`;
    expect(misuraModello(leggiModello(testo(s + "endsolid"), "pezzo.stl")!).volume).toBeCloseTo(6, 5);
  });

  it("OBJ, anche con facce a quattro lati e riferimenti a texture", () => {
    const s = "v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nv 0 0 1\nv 1 0 1\nv 1 1 1\nv 0 1 1\n"
      + "f 1/1 4/1 3/1 2/1\nf 5 6 7 8\nf 1 2 6 5\nf 2 3 7 6\nf 3 4 8 7\nf 4 1 5 8\n";
    const m = misuraModello(leggiModello(testo(s), "cubo.obj")!);
    expect(m.volume).toBeCloseTo(1, 6);
    expect(m.chiuso).toBe(true);
  });

  it("rifiuta gli altri file e quelli vuoti", () => {
    expect(leggiModello(testo("ciao"), "modello.glb")).toBeNull();
    expect(leggiModello(testo("solid vuoto\nendsolid"), "vuoto.stl")).toBeNull();
    expect(leggiModello(new ArrayBuffer(10), "rotto.stl")).toBeNull();
  });
});

describe("scala e campione", () => {
  it("porta il modello alla misura scritta, partendo dall'altezza", () => {
    expect(scalaModello([1, 0.5, 2], [0, 0, 200])).toEqual({ scala: 100, daMisura: 2, discordi: false });
    expect(scalaModello([1, 0.5, 2], [300, 0, 0])).toEqual({ scala: 300, daMisura: 0, discordi: false });
  });
  it("senza misure il file vale in millimetri", () => {
    expect(scalaModello([120, 90, 200], [0, 0, 0])).toEqual({ scala: 1, daMisura: null, discordi: false });
  });
  it("segnala se un'altra misura scritta non torna con le proporzioni del modello", () => {
    expect(scalaModello([1, 0.5, 2], [100, 0, 200]).discordi).toBe(false);
    expect(scalaModello([1, 0.5, 2], [150, 0, 200]).discordi).toBe(true);
  });
  it("riconosce un file che non è in scala vera", () => {
    expect(scalaDubbia([0.45, 0.45, 0.03])).toBe(true); // modello «unitario»
    expect(scalaDubbia([450000, 450000, 30000])).toBe(true); // in micron, o in scala sbagliata
    expect(scalaDubbia([450, 450, 30])).toBe(false);
    expect(scalaDubbia([8, 6, 5])).toBe(false);
    expect(scalaDubbia([])).toBe(true);
  });

  it("il campione tiene triangoli interi", () => {
    const tri = Float32Array.from(scatola(1, 1, 1));
    expect(campione(tri, 100)).toBe(tri);
    const c = campione(tri, 5);
    expect(c.length % 9).toBe(0);
    expect(c.length / 9).toBeLessThanOrEqual(5);
    expect(Array.from(c.subarray(0, 9))).toEqual(Array.from(tri.subarray(0, 9)));
  });
});
