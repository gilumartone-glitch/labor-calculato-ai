import { describe, expect, it } from "vitest";
import { ascoltaIndietro, contatoreEsc, passoInterno } from "./indietro";

describe("indietro di un passo", () => {
  it("se nessuna pagina ha passi interni si torna alla pagina precedente", () => {
    expect(passoInterno()).toBe(false);
  });
  it("la pagina che fa il passo al suo interno ferma la richiesta; quando non ne ha più la lascia passare", () => {
    let passi = 2;
    const via = ascoltaIndietro(() => (passi > 0 ? (passi--, true) : false));
    expect(passoInterno()).toBe(true);
    expect(passoInterno()).toBe(true);
    expect(passoInterno()).toBe(false);
    via();
  });
  it("tre Esc di fila portano all'Hub; se ci si ferma si ricomincia a contare", () => {
    const esc = contatoreEsc(1000);
    expect([esc(0), esc(300), esc(600)]).toEqual([false, false, true]);
    expect([esc(5000), esc(5300), esc(9000), esc(9100), esc(9200)]).toEqual([false, false, false, false, true]);
  });
});
