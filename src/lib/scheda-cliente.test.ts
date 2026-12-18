import { beforeEach, describe, expect, it } from "vitest";
import { clienteDaStato, leggiClienteScheda, scriviClienteScheda, statoConCliente } from "./scheda-cliente";

describe("cliente della scheda di Progettazione", () => {
  beforeEach(() => localStorage.clear());

  it("legge solo un cliente completo di id e nome", () => {
    expect(clienteDaStato({ cliente: { id: "a1", nome: "Teatro San Carlo" } })).toEqual({ id: "a1", nome: "Teatro San Carlo" });
    expect(clienteDaStato({ cliente: { id: "a1", nome: " " } })).toBeNull();
    expect(clienteDaStato({ cliente: "Teatro" })).toBeNull();
    expect(clienteDaStato({})).toBeNull();
    expect(clienteDaStato(null)).toBeNull();
  });

  it("mette e toglie il cliente senza toccare il resto della scheda", () => {
    const stato = { jobName: "Sipario", salesCarts: { danza: [{ id: "x" }] } };
    const con = statoConCliente(stato, { id: "a1", nome: "Teatro San Carlo" });
    expect(con).toEqual({ ...stato, cliente: { id: "a1", nome: "Teatro San Carlo" } });
    expect(statoConCliente(con, null)).toEqual(stato);
  });

  it("il cliente scritto sulla scheda aperta si rilegge, e il resto dello stato resta", () => {
    localStorage.setItem("officina:state", JSON.stringify({ jobName: "Sipario" }));
    scriviClienteScheda({ id: "a1", nome: "Teatro San Carlo" });
    expect(leggiClienteScheda()).toEqual({ id: "a1", nome: "Teatro San Carlo" });
    expect(JSON.parse(localStorage.getItem("officina:state")!).jobName).toBe("Sipario");
    scriviClienteScheda(null);
    expect(leggiClienteScheda()).toBeNull();
    expect(JSON.parse(localStorage.getItem("officina:state")!)).toEqual({ jobName: "Sipario" });
  });
});
