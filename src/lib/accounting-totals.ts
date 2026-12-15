/** Shared calculations for general, monthly and filtered accounting reports. */
export type AccountingMovement = {
  date: string;
  type: "entrata" | "uscita";
  status: "cassa" | "previsto";
  amount: number;
  acconto?: number;
};

export function computeMovementTotals(movements: readonly AccountingMovement[]) {
  let cashIn = 0, cashOut = 0, expectedIn = 0, expectedOut = 0;
  for (const m of movements) {
    const advance = Math.max(0, Math.min(Number(m.acconto || 0), m.amount));
    const paid = m.status === "cassa" ? m.amount : advance;
    const unpaid = m.status === "previsto" ? m.amount - advance : 0;
    if (m.type === "entrata") {
      cashIn += paid;
      expectedIn += unpaid;
    } else {
      cashOut += paid;
      expectedOut += unpaid;
    }
  }
  return { cashIn, cashOut, expectedIn, expectedOut };
}

export function computeAccountingTotals(
  movements: readonly AccountingMovement[],
  openingCash: number,
  today: string,
  fixedMonthly = 0,
) {
  const amounts = computeMovementTotals(movements);
  const utile = amounts.cashIn - amounts.cashOut;
  const cash = openingCash + utile;
  const todayAmounts = computeMovementTotals(movements.filter((m) => m.date.slice(0, 10) <= today));
  return {
    ...amounts,
    utile,
    cash,
    cashToday: openingCash + todayAmounts.cashIn - todayAmounts.cashOut,
    expected: amounts.expectedIn - amounts.expectedOut,
    forecast: cash - amounts.expectedOut,
    fixedMonthly,
  };
}