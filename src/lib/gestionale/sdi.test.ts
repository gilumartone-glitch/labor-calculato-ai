import { describe, expect, it } from "vitest";
import { invioCorrente, siPuoInviare, type InvioSdi } from "./sdi";

const invio = (p: Partial<InvioSdi>): InvioSdi => ({ id: "1", ambiente: "produzione", documento_id: "d", autofattura_id: null, nome_file: "IT1_1.xml", uuid_esterno: "u", stato: "inviata", messaggio: null, notifiche: [], inviata_il: "2027-01-10T10:00:00Z", aggiornata_il: "2027-01-10T10:00:00Z", ...p });

describe("invio allo SDI", () => {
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
