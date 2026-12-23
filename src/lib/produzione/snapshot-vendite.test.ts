import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { inferProdDeptsFromSnapshot } from "./snapshot";
import { inferProdTasksFromSnapshot } from "./prodTasks";

// Il Riepilogo generale passa i reparti coi totali; le vendite stanno sul reparto «Vendite» (chiave magazzino), senza carrelli.
const vendita = { key: "magazzino", label: "Vendite", totals: { total: 556 }, vendite: [{ nome: "Poliestere", quantita: 40, prezzo: 13.9 }] };
const vuoto = (key: string) => ({ key, label: key, totals: { total: 0 }, state: { pieces: [], materials: [] } });

describe("una scheda di sola vendita va pianificata come le altre", () => {
  it("dal Riepilogo generale la vendita genera la lavorazione di magazzino", () => {
    const snap: any = { source: "summary", departments: [vuoto("tappezzeria"), vuoto("stampa"), vendita] };
    expect(inferProdDeptsFromSnapshot(snap)).toEqual(["magazzino"]);
    expect(inferProdTasksFromSnapshot(snap, (d) => d).map((t) => t.dept)).toEqual(["magazzino"]);
  });
  it("senza righe di vendita il magazzino non compare", () => {
    const snap: any = { source: "summary", departments: [vuoto("tappezzeria"), { ...vendita, vendite: [] }] };
    expect(inferProdDeptsFromSnapshot(snap)).toEqual([]);
  });
  it("coi carrelli della scheda funziona come prima", () => {
    const snap: any = { source: "summary", departments: [{ key: "magazzino", label: "Vendite", totals: { total: 10 } }], salesCarts: { tessuti: [{ name: "x", qty: 1 }] } };
    expect(inferProdDeptsFromSnapshot(snap)).toEqual(["magazzino"]);
  });
});
