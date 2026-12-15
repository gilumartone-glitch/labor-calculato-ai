import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));

import { addContabContact } from "./contabilita-contacts";

describe("addContabContact", () => {
  beforeEach(() => { rpc.mockReset(); });

  it("aggiunge il contatto senza mai riscrivere l'intera contabilità (gli stipendi non si toccano)", async () => {
    rpc.mockResolvedValue({ data: { id: "c1", type: "cliente", name: "TEATRO STABILE DI TORINO", createdAt: "2026-12-14T14:34:11.235Z" }, error: null });
    const created = await addContabContact({ name: "  TEATRO STABILE DI TORINO ", type: "cliente" });
    expect(created).toMatchObject({ id: "c1", type: "cliente", name: "TEATRO STABILE DI TORINO" });
    const called = rpc.mock.calls.map((c) => c[0]);
    expect(called).toEqual(["add_contabilita_contact"]);
    expect(called).not.toContain("save_contabilita_state_public");
    expect(rpc.mock.calls[0][1]).toMatchObject({ _key: "main", _name: "TEATRO STABILE DI TORINO", _type: "cliente" });
  });

  it("segnala l'errore invece di fingere il salvataggio", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "Non autorizzato" } });
    await expect(addContabContact({ name: "X", type: "fornitore" })).rejects.toMatchObject({ message: "Non autorizzato" });
  });
});
