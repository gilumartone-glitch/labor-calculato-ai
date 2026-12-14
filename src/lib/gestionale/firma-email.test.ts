import { describe, expect, it, vi, beforeEach } from "vitest";
const mocks = vi.hoisted(() => ({ like: vi.fn(), upsert: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ select: () => ({ like: mocks.like }), upsert: mocks.upsert }) } }));
import { cambiaFirma, firmaPredefinita, leggiFirmeEmail, salvaFirmaEmail } from "./firma-email";

const originale = "Buongiorno,\nin allegato il preventivo.\n\nCordiali saluti\nAzienda\nTel. 123";
describe("firme delle caselle", () => {
  beforeEach(() => vi.resetAllMocks());
  it("salva separatamente la firma di ciascuna casella e conserva le righe", async () => {
    mocks.upsert.mockResolvedValue({ error: null });
    await salvaFirmaEmail(" Commerciale@example.it ", " Mario Rossi\nTecnofra\nTel. 123 ");
    expect(mocks.upsert).toHaveBeenCalledWith({ chiave: "email_firma:commerciale@example.it", valore: "Mario Rossi\nTecnofra\nTel. 123", descrizione: "Firma delle email della casella" }, { onConflict: "chiave" });
  });
  it("rilegge le firme salvate e distingue i mittenti", async () => {
    mocks.like.mockResolvedValue({ data: [{ chiave: "email_firma:a@example.it", valore: "Mario" }, { chiave: "email_firma:b@example.it", valore: "Anna" }], error: null });
    expect(await leggiFirmeEmail()).toEqual({ "a@example.it": "Mario", "b@example.it": "Anna" });
  });
  it("sostituisce la chiusura automatica con la firma configurata", () => {
    expect(cambiaFirma(originale, firmaPredefinita(originale), "Mario\nTecnofra")).toBe("Buongiorno,\nin allegato il preventivo.\n\nMario\nTecnofra");
  });
  it("cambiare mittente sostituisce la firma, senza duplicarla", () => {
    const prima = cambiaFirma(originale, firmaPredefinita(originale), "Mario\nTecnofra");
    expect(cambiaFirma(prima, "Mario\nTecnofra", "Anna\nTecnofra")).toBe("Buongiorno,\nin allegato il preventivo.\n\nAnna\nTecnofra");
    expect(cambiaFirma(prima, "Mario\nTecnofra", "Mario\nTecnofra")).toBe(prima);
  });
  it("la casella senza firma mantiene la chiusura esistente", () => {
    const defaultFirma = firmaPredefinita(originale);
    expect(cambiaFirma(originale, defaultFirma, defaultFirma)).toBe(originale);
  });
  it("preserva le modifiche manuali alla firma", () => {
    expect(cambiaFirma("Testo\n\nMario modificato", "Mario", "Anna")).toBe("Testo\n\nMario modificato");
  });
  it("propaga il fallimento del salvataggio invece di confermare una firma non salvata", async () => {
    mocks.upsert.mockResolvedValue({ error: { message: "Non autorizzato" } });
    await expect(salvaFirmaEmail("a@example.it", "Mario")).rejects.toThrow("Non autorizzato");
  });
});