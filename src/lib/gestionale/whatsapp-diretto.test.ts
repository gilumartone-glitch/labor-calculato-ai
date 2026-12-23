import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { TESTO_MODELLO, leggiStato } from "./whatsapp-diretto";
import { partiPerModello } from "./whatsapp";

describe("invio diretto su WhatsApp", () => {
  it("i due pezzi del modello stanno su una riga sola e dicono che cosa si manda", () => {
    const p = partiPerModello({ tipo: "ordine", numero: 5, anno: 2026, serie: "", data_documento: "2026-12-23", oggetto: "Fondale\nnero", pagamento: "Bonifico 30 gg\nIBAN IT00" } as never, "https://flow.tecnofra.it/d/abc");
    expect(p.cosa).toBe("la conferma d'ordine n. 5/2026 del 23/12/2026 (Fondale nero)");
    expect(p.riga).toBe("Può scaricarlo anche da qui per 30 giorni: https://flow.tecnofra.it/d/abc — Bonifico 30 gg IBAN IT00");
    expect(/[\n\t]/.test(p.cosa + p.riga)).toBe(false);
  });
  it("il testo del modello ha i due segnaposto e non comincia né finisce con uno di loro", () => {
    expect(TESTO_MODELLO).toContain("{{1}}");
    expect(TESTO_MODELLO).toContain("{{2}}");
    expect(/^\{\{|\}\}$/.test(TESTO_MODELLO.trim())).toBe(false);
  });
  it("gli stati di Telnyx diventano parole chiare", () => {
    expect(leggiStato("queued")).toEqual({ testo: "in partenza", fallito: false, arrivato: false });
    expect(leggiStato("sent").arrivato).toBe(false);
    expect(leggiStato("delivered")).toEqual({ testo: "consegnato al cliente", fallito: false, arrivato: true });
    expect(leggiStato("READ").testo).toBe("letto dal cliente");
    expect(leggiStato("delivery_failed").fallito).toBe(true);
  });
});
