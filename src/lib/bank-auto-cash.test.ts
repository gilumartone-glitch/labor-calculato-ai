import { describe, expect, it } from "vitest";
import { automaticCashCausale } from "../../supabase/functions/_shared/bank-auto-cash-rules";

describe("automatic direct cash allowlist", () => {
  const worldline = "O/CWORLDLINE MERCHANT SERVICES IT /BENEF/ B.ORD:01005/03200/ B.DES:01005/39840/ ORD:WORLDLINE MERCHANT SERVICES ITALIA DES/BEN:TECNOFRA SOCI";
  it("registers the supplied Worldline incoming settlement as POS", () => {
    expect(automaticCashCausale({ amount: 100, description: worldline })).toBe("POS");
    expect(automaticCashCausale({ amount: 100, description: "Bonifico SEPA Italia a Vs. favore YYY27112026                WORLDLINE MERCHANT SERVICES ITALIA" })).toBe("POS");
  });
  it("does not register outgoing or zero Worldline movements as POS receipts", () => {
    expect(automaticCashCausale({ amount: -100, description: worldline })).toBeNull();
    expect(automaticCashCausale({ amount: 0, description: worldline })).toBeNull();
  });
  it("preserves manual edits and does not mistake a Worldline payment purpose for the payer", () => {
    expect(automaticCashCausale({ amount: 100, description: "INCASSO PERSONALIZZATO", counterparty_name: "WORLDLINE MERCHANT SERVICES ITALIA", manual_updated_at: "2026-12-18" })).toBeNull();
    expect(automaticCashCausale({ amount: 100, description: "ORDINANTE: MARIO ROSSI; CAUSALE: WORLDLINE MERCHANT SERVICES" })).toBeNull();
  });
  it("registers CARTA DI DEBITO", () => {
    expect(automaticCashCausale({ amount: -36.87, description: "PAGAMENTO DEBINT PDINT PAGAMENTO CARTA DI DEBITO INTERNAZIONALE 537599******0775" })).toBe("CARTA DI DEBITO");
  });
  it("registers BANCA", () => {
    expect(automaticCashCausale({ amount: -1, description: "COMM BONIFICO ISTANTANEO COIST;causale interna: CO" })).toBe("BANCA");
  });
  it("registers GOOGLE", () => {
    expect(automaticCashCausale({ amount: -10, description: "SEPA DD CORE PDDDC DA GOOGLE IRELAND LIMITED MANDATO 66372913;causale interna: PD" })).toBe("GOOGLE");
  });
  it("does not register other creditors or payment reasons", () => {
    expect(automaticCashCausale({ description: "VIACARD PDVIA;causale interna: PD" })).toBeNull();
    expect(automaticCashCausale({ description: "RIMBORSO GOOGLE", manual_updated_at: "2026-11-05" })).toBeNull();
    expect(automaticCashCausale({ description: "BANCA SELLA" })).toBeNull();
  });
  it("honors manual edits and structured names", () => {
    expect(automaticCashCausale({ description: "FATTURA", counterparty_name: "GOOGLE IRELAND LIMITED" })).toBe("GOOGLE");
    expect(automaticCashCausale({ description: "ALTRO", counterparty_name: "GOOGLE", manual_updated_at: "2026-11-05" })).toBeNull();
  });
});