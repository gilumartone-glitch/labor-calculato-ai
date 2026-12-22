import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { comeLuogo, controllaDestinazione, luogoDaSede, mancaNelLuogo, testoLuogo } from "./destinazioni";

const bellini = { nome: "Teatro Bellini", presso: "Ufficio tecnico", indirizzo: "Via Conte di Ruvo 14", cap: "80135", citta: "Napoli", provincia: "na", nazione: "it", telefono: null, note: null };

describe("luogo di destinazione", () => {
  it("si legge pulito, e senza la via non è un luogo", () => {
    expect(comeLuogo(bellini)).toMatchObject({ provincia: "NA", nazione: "IT", presso: "Ufficio tecnico" });
    expect(comeLuogo({ nome: "Teatro", citta: "Napoli" })).toBeNull();
    expect(comeLuogo(null)).toBeNull();
    expect(comeLuogo("via Roma")).toBeNull();
  });
  it("su una riga, come lo legge la Logistica", () => {
    expect(testoLuogo(comeLuogo(bellini)!)).toBe("Teatro Bellini · Via Conte di Ruvo 14, 80135 Napoli (NA)");
    expect(testoLuogo(comeLuogo({ indirizzo: "Rue de Rivoli 1", citta: "Paris", nazione: "FR" })!)).toBe("Rue de Rivoli 1, Paris - FR");
  });
  it("la sede del cliente vale come destinazione solo se ha la via", () => {
    const sede = { ragione_sociale: "X", indirizzo: "Via Bonito 54", cap: "80026", citta: "Casoria", provincia: "NA", nazione: "IT", telefono: null };
    expect(testoLuogo(luogoDaSede(sede)!)).toBe("Sede · Via Bonito 54, 80026 Casoria (NA)");
    expect(luogoDaSede({ ...sede, indirizzo: null })).toBeNull();
    expect(luogoDaSede(null)).toBeNull();
  });
  it("mandando al Flow: serve il luogo completo oppure «lo scelgo dopo»; col ritiro non serve", () => {
    expect(controllaDestinazione("ritiro", null, false)).toBeNull();
    expect(controllaDestinazione("corriere", null, true)).toBeNull();
    expect(controllaDestinazione("corriere", null, false)).toContain("Scegli il luogo");
    expect(controllaDestinazione("mezzo_proprio", { indirizzo: "Via Roma 1" }, false)).toContain("la città");
    expect(controllaDestinazione("corriere", bellini, false)).toBeNull();
    expect(mancaNelLuogo({})).toEqual(["l'indirizzo", "la città"]);
  });
});
