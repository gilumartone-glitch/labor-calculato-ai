import { describe, expect, it, beforeEach } from "vitest";
import { rendiRaggiungibili, vicinoInDirezione, type Riquadro } from "./tastiera-globale";

// una griglia 3 × 2 di riquadri, come le sezioni dell'Hub
const cella = (col: number, riga: number): Riquadro => ({ x: col * 300, y: riga * 200, l: 280, a: 180 });
const griglia = [cella(0, 0), cella(1, 0), cella(2, 0), cella(0, 1), cella(1, 1), cella(2, 1)];
const vicino = (da: number, dir: Parameters<typeof vicinoInDirezione>[2]) => {
  const altri = griglia.filter((_, i) => i !== da);
  const k = vicinoInDirezione(griglia[da], altri, dir);
  return k < 0 ? -1 : griglia.indexOf(altri[k]);
};

describe("tastiera globale: frecce tra riquadri", () => {
  it("→ e ← restano sulla riga", () => {
    expect(vicino(0, "destra")).toBe(1);
    expect(vicino(1, "destra")).toBe(2);
    expect(vicino(4, "sinistra")).toBe(3);
  });
  it("↓ e ↑ restano sulla colonna", () => {
    expect(vicino(1, "giu")).toBe(4);
    expect(vicino(5, "su")).toBe(2);
  });
  it("al bordo non c'è niente", () => {
    expect(vicino(2, "destra")).toBe(-1);
    expect(vicino(0, "su")).toBe(-1);
    expect(vicino(3, "sinistra")).toBe(-1);
  });
  it("se in linea non c'è nessuno prende il più vicino da quella parte", () => {
    const da: Riquadro = { x: 0, y: 0, l: 100, a: 40 };
    const sotto: Riquadro[] = [{ x: 400, y: 100, l: 100, a: 40 }, { x: 150, y: 300, l: 100, a: 40 }];
    expect(vicinoInDirezione(da, sotto, "giu")).toBe(1);
  });
  it("tra due in linea vince il più vicino", () => {
    const da: Riquadro = { x: 0, y: 0, l: 100, a: 40 };
    expect(vicinoInDirezione(da, [{ x: 400, y: 0, l: 100, a: 40 }, { x: 150, y: 5, l: 100, a: 40 }], "destra")).toBe(1);
  });
});

describe("tastiera globale: ciò che si clicca diventa raggiungibile", () => {
  beforeEach(() => { document.body.innerHTML = ""; });
  it("un riquadro cliccabile prende il Tab e il ruolo di pulsante; i comandi veri non si toccano", () => {
    document.body.innerHTML = `
      <div id="a" class="p-2 cursor-pointer">scheda</div>
      <button id="b" class="cursor-pointer">vero</button>
      <label id="c" class="cursor-pointer"><input type="checkbox" /></label>
      <button><span id="d" class="cursor-pointer">dentro un pulsante</span></button>
      <div id="e" class="cursor-pointer" tabindex="-1">già deciso</div>`;
    expect(rendiRaggiungibili()).toBe(1);
    const a = document.getElementById("a")!;
    expect(a.tabIndex).toBe(0);
    expect(a.getAttribute("role")).toBe("button");
    expect(document.getElementById("b")!.hasAttribute("data-da-tastiera")).toBe(false);
    expect(document.getElementById("d")!.hasAttribute("tabindex")).toBe(false);
    expect(document.getElementById("e")!.tabIndex).toBe(-1);
    expect(rendiRaggiungibili()).toBe(0); // rifarlo non cambia niente
  });
});
