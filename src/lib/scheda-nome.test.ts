import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { nomeConCliente, nomeScheda, preventivoNelNome } from "./scheda-nome";

describe("nome della scheda dal cliente e dal preventivo", () => {
  it("cliente da solo, poi col numero del preventivo", () => {
    expect(nomeScheda("  MONICA   PARISE ")).toBe("MONICA PARISE");
    expect(nomeScheda("MONICA PARISE", "3091/2026")).toBe("MONICA PARISE · Prev. 3091/2026");
    expect(nomeScheda("", "3091/2026")).toBe("Progetto · Prev. 3091/2026");
  });
  it("il numero si rilegge dal nome", () => {
    expect(preventivoNelNome("MONICA PARISE · Prev. 3091/2026")).toBe("3091/2026");
    expect(preventivoNelNome("MONICA PARISE")).toBeNull();
    expect(preventivoNelNome("+39 334 581 2852")).toBeNull();
  });
  it("cambiando cliente il numero di preventivo resta", () => {
    expect(nomeConCliente("Progetto 12", "PRINCIPIO ATTIVO TEATRO")).toBe("PRINCIPIO ATTIVO TEATRO");
    expect(nomeConCliente("MONICA PARISE · Prev. 3091/2026", "TEATRO BELLINI")).toBe("TEATRO BELLINI · Prev. 3091/2026");
  });
  it("un nome troppo lungo accorcia il cliente, mai il numero", () => {
    const nome = nomeScheda("A".repeat(200), "3091/2026");
    expect(nome.length).toBeLessThanOrEqual(90);
    expect(nome.endsWith(" · Prev. 3091/2026")).toBe(true);
  });
});
