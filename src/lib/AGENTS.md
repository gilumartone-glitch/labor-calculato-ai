# Laboratory pricing

- Allocate order-wide material minimum surcharges with laboratory-minimum.ts across all department pieces before subproject filtering; use the same allocation in department cards, summary totals and quote weights so selecting a finished product cannot charge the minimum again. Preserve physical dimensions and existing work/scrap prices.

# Accounting reports

- Use accounting-totals.ts for general, monthly, filtered and chart cash totals with the same effective movement list, including existing salary virtual movements; this prevents paid salaries or advances from disappearing in one report. Never persist virtual salary rows or modify settled records to reconcile presentation differences.

# Accounting state writes

- Code outside the Contabilità page never reads the shared accounting state and saves it back: the shared read hides payroll, so writing it back as the owner erased every salary row. Change one part through its own database function (contacts: `add_contabilita_contact`). The save function also keeps parts missing from a payload and merges salary rows by id with tombstones, so only an explicit deletion removes a salary.

# Carried-over residuals

- Rows carried from the previous accounting year (`carry-<year>-<n>-<origin id>`) are handled through residui.ts: copies are grouped by origin id and compared with the origin's current state, and linking an existing cash entry only reduces or removes the residual, never adds cash. On load, locally regenerated carry rows absent from the saved year are discarded, because merging them by id multiplied every residual.
- A new accounting year no longer carries open competence rows forward automatically (owner's choice: he enters residuals himself); only closing cash, fixed expenses, rates and contacts are inherited. Existing `carry-` rows already turned into cash stay.

## Workshop department prices
- Falegnameria and Montaggi quote totals come from `workshopSalePrice` (`workshop-shared.ts`): the department margin is applied there once, because the general summary adds no margin of its own.
- Falegnameria material lines not taken from the archive carry their own `custom` name/unit/category; every reader of those lines must fall back to it instead of dropping lines without an archive item.
- Falegnameria used materials are grouped by sector (legno, plastica, accessori); rows come from the Falegnameria archive, from the Gestionale listino (`falegnameria-listino.ts`: a snapshot at purchase cost, falling back to list price, never a live link or a listino write) or typed by hand, and every row is removable. The free section is a display group (`custom.libera`) whose rows count as raw materials, not a fourth archive category. The project's material rows are edited in the Materiali tab (above the archive), not in Progetto.
- Falegnameria reaches the summary and the quote through `falegnameria-preventivo.ts`: materials by sector, one "Costo costruzione" (materials, labour, on-site assembly) or the same items one by one (`quoteMode` on the project), transport always its own line at cost (no margin), the Falegnameria margin inside every other price. Labour and assembly costs come from the page (`officina:falegnameria-costi:<draft>`) because the summary's own formulas ignore real employees and the travel calculator.
- The Falegnameria department is shown to users as "Costruzione" everywhere; the key `falegnameria` (permissions, routes, saved data) is unchanged, so never rename the key.
- On-site assembly (crew travel) is entered and priced only in Montaggi; Costruzione ignores any `trasferte` saved on older projects.
- In detail mode `quoteHidden` lists the items not printed on the quote; their amounts are gathered into one "Costo costruzione" line, so hiding never changes the total.

## Quote discounts
- Quote discounts (one percentage per department plus one on the whole quote) are saved with the draft as `sconti` and computed only in `sconti.ts`. On the Gestionale document they are visible to the customer as each line's `sconto_pct` (department and final discount combined into one percentage), and the summary uses that same combined percentage so its net equals the document's. Product works take only the final discount.

## Roll pieces: orientation, splitting and processing scrap
- On rolls, `computePieceMaterial` reports `pieceWidthM` as the dimension ACROSS the roll and `pieceHeightM` as the one along it, whatever the listino orientation (`resolveHeightOrientation`: height runs along the roll unless the product is flagged `verticalHeight`) and whether the piece was rotated. Every reader (processing scrap = panels × roll height − `pieceWidthM`, the piece card, the laboratory minimum) relies on that meaning; getting the side wrong silently mis-charges the scrap.
- A piece larger than the material is never split by the program (owner's decision): it stays not feasible with `daDividere` and `MOTIVO_DA_DIVIDERE`, the card shows a prominent "Pezzo da dividere" alert, and the person splits it (more pieces, or the «Divisibile» switch). Such a piece has no price.
- Processing scrap on rolls (the strip beside the piece) is charged only when the piece's «Addebita» switch is on. Owner's rule: charge it when no other piece can use that strip, otherwise let the order nesting reuse it. Today the switch is manual per piece; do not charge it automatically without asking.
