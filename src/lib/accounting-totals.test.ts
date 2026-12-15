import { describe, expect, it } from "vitest";
import { computeAccountingTotals, computeMovementTotals, type AccountingMovement } from "./accounting-totals";

describe("accounting report totals", () => {
  const receipt: AccountingMovement = { date: "2026-12-01", type: "entrata", status: "cassa", amount: 1000 };
  const salary: AccountingMovement = { date: "2026-12-10", type: "uscita", status: "cassa", amount: 200 };

  it("includes paid salary movements in general cash exactly as monthly cash", () => {
    const movements = [receipt, salary];
    const general = computeAccountingTotals(movements, 50, "2026-12-15");
    const monthly = computeMovementTotals(movements);
    expect(general.cashOut).toBe(200);
    expect(general.cash).toBe(850);
    expect(general.cash).toBe(50 + monthly.cashIn - monthly.cashOut);
  });

  it("counts only the advance of unpaid movements in cash", () => {
    const result = computeAccountingTotals([
      { ...receipt, status: "previsto", amount: 300, acconto: 80 },
      { ...salary, status: "previsto", amount: 200, acconto: 50 },
    ], 100, "2026-12-15");
    expect(result.cash).toBe(130);
    expect(result.expectedIn).toBe(220);
    expect(result.expectedOut).toBe(150);
    expect(result.forecast).toBe(-20);
  });

  it("ignores a stored advance on an already paid movement", () => {
    expect(computeMovementTotals([{ ...salary, acconto: 100 }]).cashOut).toBe(200);
  });

  it("excludes future paid movements only from today's cash", () => {
    const result = computeAccountingTotals([receipt, { ...salary, date: "2026-12-20" }], 50, "2026-12-15");
    expect(result.cashToday).toBe(1050);
    expect(result.cash).toBe(850);
  });

  it("preserves opening balance when no cash movement exists", () => {
    const result = computeAccountingTotals([{ ...salary, status: "previsto" }], 100, "2026-12-15");
    expect(result.cash).toBe(100);
    expect(result.forecast).toBe(-100);
  });
});