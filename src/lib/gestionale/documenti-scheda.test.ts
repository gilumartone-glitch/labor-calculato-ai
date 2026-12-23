import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { documentiCorrenti, numeroConData, type DocumentoScheda } from "./da-progettazione";

const doc = (p: Partial<DocumentoScheda>): DocumentoScheda => ({ id: "x", tipo: "preventivo", numero: null, anno: null, serie: "", data: "2026-12-23", stato: "bozza", imponibile: 0, anagrafica_id: null, ragione_sociale: null, ...p } as DocumentoScheda);

describe("documenti della scheda", () => {
  it("numero e data vanno sempre insieme", () => {
    expect(numeroConData(doc({ numero: 12, anno: 2026 }))).toBe("12/2026 del 23/12/2026");
    expect(numeroConData(doc({}))).toBe("");
  });
  it("conta il documento col numero, anche se dopo è nata una bozza", () => {
    const docs = [doc({ id: "b", stato: "bozza" }), doc({ id: "a", numero: 12, anno: 2026, stato: "confermato" }), doc({ id: "o", tipo: "ordine", numero: 5, anno: 2026, stato: "confermato" })];
    const c = documentiCorrenti(docs);
    expect(c.preventivo?.id).toBe("a");
    expect(c.ordine?.id).toBe("o");
    expect(documentiCorrenti([doc({ id: "b" })])).toEqual({ preventivo: expect.objectContaining({ id: "b" }), ordine: null });
    expect(documentiCorrenti([])).toEqual({ preventivo: null, ordine: null });
  });
});
