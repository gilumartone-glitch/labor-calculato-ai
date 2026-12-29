import { describe, expect, it } from "vitest";
import { giornoItaliano, movimentoStripe, saldoStripe } from "../../supabase/functions/stripe-sync/regole";

const base = { id: "txn_1", currency: "eur", created: Date.UTC(2026, 11, 20, 10, 0) / 1000 };
describe("Stripe nelle banche", () => {
  it("l'incasso entra al netto della commissione, con chi ha pagato e il riferimento", () => {
    const m = movimentoStripe({ ...base, type: "charge", amount: 12200, fee: 195, net: 12005, source: { billing_details: { name: "Mario Rossi" }, description: "Conferma d'ordine 12/2026", metadata: { codice: "abc" } } }, "2026-10-24");
    expect(m).toEqual({ data: "2026-12-20", importo: 120.05, descrizione: "INCASSO · MARIO ROSSI · CONFERMA D'ORDINE 12/2026 · RIF. ABC · COMMISSIONE 1,95 € SU 122,00 €" });
  });
  it("l'accredito sul conto è un'uscita dal saldo Stripe; il rimborso pure", () => {
    expect(movimentoStripe({ ...base, id: "txn_2", type: "payout", amount: -50000, fee: 0, net: -50000, description: "STRIPE PAYOUT" }, "2026-10-24")).toMatchObject({ importo: -500, descrizione: "ACCREDITO SUL CONTO BANCARIO · STRIPE PAYOUT" });
    expect(movimentoStripe({ ...base, id: "txn_3", type: "refund", amount: -1000, fee: 0, net: -1000, source: "re_1" }, "2026-10-24")?.importo).toBe(-10);
  });
  it("restano fuori le valute diverse dall'euro, gli importi a zero e i movimenti prima dell'avvio", () => {
    expect(movimentoStripe({ ...base, type: "charge", amount: 100, fee: 0, net: 100, currency: "usd" }, "2026-10-24")).toBeNull();
    expect(movimentoStripe({ ...base, type: "adjustment", amount: 0, fee: 0, net: 0 }, "2026-10-24")).toBeNull();
    expect(movimentoStripe({ ...base, type: "charge", amount: 100, fee: 0, net: 100, created: Date.UTC(2026, 8, 1) / 1000 }, "2026-10-24")).toBeNull();
  });
  it("la data è quella italiana: un incasso alle 23:30 UTC è del giorno dopo", () => {
    expect(giornoItaliano(Date.UTC(2026, 11, 20, 23, 30) / 1000)).toBe("2026-12-21");
  });
  it("il saldo è disponibile più in arrivo, in euro", () => {
    expect(saldoStripe({ available: [{ amount: 10050, currency: "eur" }, { amount: 999, currency: "usd" }], pending: [{ amount: 2000, currency: "eur" }] })).toBe("120.50");
    expect(saldoStripe({ available: [{ amount: 5, currency: "usd" }] })).toBeNull();
  });
});
