# Laboratory pricing

- Allocate order-wide material minimum surcharges with laboratory-minimum.ts across all department pieces before subproject filtering; use the same allocation in department cards, summary totals and quote weights so selecting a finished product cannot charge the minimum again. Preserve physical dimensions and existing work/scrap prices.

# Accounting reports

- Use accounting-totals.ts for general, monthly, filtered and chart cash totals with the same effective movement list, including existing salary virtual movements; this prevents paid salaries or advances from disappearing in one report. Never persist virtual salary rows or modify settled records to reconcile presentation differences.

# Accounting state writes

- Code outside the Contabilità page never reads the shared accounting state and saves it back: the shared read hides payroll, so writing it back as the owner erased every salary row. Change one part through its own database function (contacts: `add_contabilita_contact`). The save function also keeps parts missing from a payload and merges salary rows by id with tombstones, so only an explicit deletion removes a salary.
