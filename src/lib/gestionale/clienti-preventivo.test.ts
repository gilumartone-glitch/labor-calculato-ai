import { beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ from: vi.fn(), query: {} as Record<string, ReturnType<typeof vi.fn>> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mock.from } }));
import { cercaClientiPreventivo } from "./documenti";

beforeEach(() => {
  mock.query = Object.fromEntries(["select", "eq", "is", "or", "order"].map((k) => [k, vi.fn().mockImplementation(() => mock.query)]));
  mock.query.range = vi.fn().mockResolvedValue({ data: [{ id: "mexal", codice_mexal: "501.001", email: "cliente@example.it", fido: "100" }], count: 1210, error: null });
  mock.from.mockReturnValue(mock.query);
});

it("cerca clienti attivi nell'archivio unico senza caricare tutti i contatti", async () => {
  const risultato = await cercaClientiPreventivo("");
  expect(mock.from).toHaveBeenCalledWith("gest_anagrafiche");
  expect(mock.query.eq).toHaveBeenCalledWith("is_cliente", true);
  expect(mock.query.is).toHaveBeenCalledWith("archiviato_il", null);
  expect(mock.query.order.mock.calls).toEqual([["ragione_sociale"], ["id"]]);
  expect(mock.query.range).toHaveBeenCalledWith(0, 49);
  expect(risultato).toEqual({ clienti: [{ id: "mexal", codice_mexal: "501.001", email: "cliente@example.it", fido: 100 }], totale: 1210 });
});

it("cerca anche per codice Mexal ed email, quotando nomi con virgole e parentesi", async () => {
  await cercaClientiPreventivo(" Teatro, (Roma) ");
  const filtro = mock.query.or.mock.calls[0][0];
  expect(filtro).toContain('codice_mexal.ilike."%Teatro, (Roma)%"');
  expect(filtro).toContain('email.ilike."%Teatro, (Roma)%"');
});

it("non nasconde gli errori di lettura come un elenco vuoto", async () => {
  mock.query.range.mockResolvedValue({ data: null, count: null, error: { message: "Lettura negata" } });
  await expect(cercaClientiPreventivo("501")).rejects.toThrow("Lettura negata");
});