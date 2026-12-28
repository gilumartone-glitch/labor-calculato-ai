import { beforeEach, describe, expect, it, vi } from "vitest";
import { invioCorrente, provaSdi, siPuoInviare, type InvioSdi } from "./sdi";
import { avvisiCredenzialiAruba, codiceAccessoAruba } from "../../../supabase/functions/gestionale-sdi/accesso-esito";
import { ErroreConfigurazioneSdi, esitoConfigurazioneSdi, partitaIvaDaImpostazioni, partitaIvaSdi } from "../../../supabase/functions/gestionale-sdi/azienda-config";
import { intermediarioAttivo, intermediarioDellInvio } from "../../../supabase/functions/gestionale-sdi/intermediario";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));

const invio = (p: Partial<InvioSdi>): InvioSdi => ({ id: "1", ambiente: "produzione", documento_id: "d", autofattura_id: null, nome_file: "IT1_1.xml", uuid_esterno: "u", stato: "inviata", messaggio: null, notifiche: [], inviata_il: "2027-01-10T10:00:00Z", aggiornata_il: "2027-01-10T10:00:00Z", ...p });

describe("invio allo SDI", () => {
  it("usa solo Openapi per le nuove operazioni anche con una vecchia scelta Aruba", () => {
    for (const precedente of [undefined, null, "aruba", "openapi"]) expect(intermediarioAttivo(precedente)).toBe("openapi");
  });
  it("mantiene il provider originale per aggiornare gli invii storici", () => {
    expect(intermediarioDellInvio("IT01234567890_1.xml")).toBe("aruba");
    expect(intermediarioDellInvio("IT01234567890_1.xml.p7m")).toBe("aruba");
    expect(intermediarioDellInvio("abc-123-uuid")).toBe("openapi");
  });
  beforeEach(() => invoke.mockReset());
  it("distingue i codici noti di rifiuto senza restituire dettagli riservati", () => {
    expect(codiceAccessoAruba({ error: "invalid_grant", error_description: "dettaglio riservato" })).toBe("invalid_grant");
    expect(codiceAccessoAruba({ error: "unsupported_grant_type" })).toBe("unsupported_grant_type");
    expect(codiceAccessoAruba({ error: "valore riservato", error_description: "dettaglio riservato" })).toBe("non_specificato");
    expect(codiceAccessoAruba(null)).toBe("non_specificato");
  });
  it("un rifiuto previsto di Aruba non viene scambiato per accesso riuscito", async () => {
    invoke.mockResolvedValue({ data: { ok: false, codice: "aruba_accesso_rifiutato", error: "Accesso DEMO rifiutato" }, error: null });
    await expect(provaSdi()).rejects.toThrow("Accesso DEMO rifiutato");
    expect(invoke).toHaveBeenCalledTimes(1);
  });
  it("mantiene il motivo dei rifiuti HTTP delle versioni precedenti", async () => {
    invoke.mockResolvedValue({ data: null, error: { message: "HTTP 502", context: { json: async () => ({ error: "Credenziali rifiutate" }) } } });
    await expect(provaSdi()).rejects.toThrow("Credenziali rifiutate");
  });
  it("blocca la prova senza scambiarla per un successo quando mancano i dati aziendali", async () => {
    let esito;
    try { partitaIvaDaImpostazioni(null); } catch (e) {
      if (!(e instanceof ErroreConfigurazioneSdi)) throw e;
      esito = esitoConfigurazioneSdi(e);
    }
    expect(esito).toMatchObject({ ok: false, codice: "azienda_partita_iva_mancante" });
    invoke.mockResolvedValue({ data: esito, error: null });
    await expect(provaSdi()).rejects.toThrow(/Impostazioni › Dati azienda/);
    expect(invoke).toHaveBeenCalledTimes(1);
  });
  it("restituisce i dati dell'utenza solo quando la prova riesce", async () => {
    const utenza = { ambiente: "prova", descrizione: "Utenza di test", scaduta: false };
    invoke.mockResolvedValue({ data: utenza, error: null });
    await expect(provaSdi()).resolves.toEqual(utenza);
  });
  it("in produzione un documento non parte due volte", () => {
    expect(siPuoInviare([], "produzione")).toBe(true);
    for (const stato of ["inviata", "consegnata", "mancata_consegna"] as const) expect(siPuoInviare([invio({ stato })], "produzione")).toBe(false);
  });
  it("dopo uno scarto o un invio non riuscito si può rinviare", () => {
    expect(siPuoInviare([invio({ stato: "scartata" }), invio({ stato: "errore" })], "produzione")).toBe(true);
    expect(siPuoInviare([invio({ stato: "scartata" }), invio({ stato: "inviata" })], "produzione")).toBe(false);
  });
  it("le prove non bloccano l'invio vero, e in prova si può sempre riprovare", () => {
    expect(siPuoInviare([invio({ ambiente: "prova", stato: "consegnata" })], "produzione")).toBe(true);
    expect(siPuoInviare([invio({ ambiente: "prova", stato: "consegnata" })], "prova")).toBe(true);
  });
  it("mostra l'ultimo invio dell'ambiente attivo", () => {
    const tutti = [invio({ id: "a", stato: "scartata", inviata_il: "2027-01-10T10:00:00Z" }), invio({ id: "b", inviata_il: "2027-01-11T10:00:00Z" }), invio({ id: "c", ambiente: "prova", inviata_il: "2027-01-12T10:00:00Z" })];
    expect(invioCorrente(tutti, "produzione")?.id).toBe("b");
    expect(invioCorrente(tutti, "prova")?.id).toBe("c");
    expect(invioCorrente([], "prova")).toBeNull();
  });
});

describe("avvisiCredenzialiAruba", () => {
  it("segnala spazi, caratteri invisibili e minuscole senza riportare i valori", () => {
    expect(avvisiCredenzialiAruba("ARUBA123", "Segreta1")).toEqual([]);
    const avvisi = avvisiCredenzialiAruba("aruba\u200B123", " Segreta1");
    expect(avvisi).toHaveLength(3);
    expect(avvisi.join(" ")).not.toContain("Segreta1");
  });
});

describe("partita IVA SDI", () => {
  it("legge il formato salvato dalle impostazioni e normalizza il prefisso italiano", () => {
    expect(partitaIvaDaImpostazioni(JSON.stringify({ partita_iva: "IT 01234567890" }))).toBe("01234567890");
    expect(partitaIvaDaImpostazioni({ partita_iva: "01234567890" })).toBe("01234567890");
    expect(partitaIvaSdi("it 012.345.67890")).toBe("01234567890");
  });
  it("non inventa una partita IVA quando i dati sono assenti, incompleti o illeggibili", () => {
    for (const valore of [undefined, null, "", "{", "{}", '{"partita_iva":"123"}', { partita_iva: 1234567890 }]) {
      expect(() => partitaIvaDaImpostazioni(valore)).toThrow(ErroreConfigurazioneSdi);
    }
  });
});

describe("credito Openapi e nome nei messaggi", () => {
  it("avvisa solo quando il credito è noto e sotto la soglia", async () => {
    const { creditoInEsaurimento } = await import("./sdi");
    expect(creditoInEsaurimento(null)).toBe(false);
    expect(creditoInEsaurimento({ configurato: false, credito: null, soglia: 10, errore: null })).toBe(false);
    expect(creditoInEsaurimento({ configurato: true, credito: 25, soglia: 10, errore: null })).toBe(false);
    expect(creditoInEsaurimento({ configurato: true, credito: 9.99, soglia: 10, errore: null })).toBe(true);
    expect(creditoInEsaurimento({ configurato: true, credito: 0, soglia: 10, errore: null })).toBe(true);
  });
  it("nei messaggi usa il nome breve, altrimenti la denominazione", async () => {
    const { nomeNeiMessaggi } = await import("./fattura-pa");
    expect(nomeNeiMessaggi({ denominazione: " TECNOFRA SOCIETA' A RESPONSABILITA' LIMITATA SEMPLIFICATA ", nome_breve: " Tecnofra Srls " })).toBe("Tecnofra Srls");
    expect(nomeNeiMessaggi({ denominazione: "TECNOFRA SRLS", nome_breve: "  " })).toBe("TECNOFRA SRLS");
    expect(nomeNeiMessaggi({ denominazione: "TECNOFRA SRLS" })).toBe("TECNOFRA SRLS");
  });
});

describe("registrazione delle fatture ricevute", () => {
  it("conta solo quelle fatte adesso", async () => {
    const { contaRegistrazioni } = await import("./sdi");
    expect(contaRegistrazioni([
      { esito: "registrata", gia: false }, { esito: "registrata", gia: true }, { esito: "da_controllare", gia: false },
      { esito: "ignorata", gia: false }, { esito: "fuori_periodo" }, { esito: "da_associare", gia: false }, { esito: "da_associare", gia: true }, { esito: "registrata", gia: false, automatica: true, ddt: 2 },
    ])).toEqual({ registrate: 2, daControllare: 1, daAssociare: 1, associateDaSole: 1 });
    expect(contaRegistrazioni([])).toEqual({ registrate: 0, daControllare: 0, daAssociare: 0, associateDaSole: 0 });
  });
});
