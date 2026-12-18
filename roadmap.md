# Tasks

- [x] Apply Ubuntu Bold (700) throughout app and PDFs, retaining Bold Italic. Seventeen focused tests passed; app weight checked in browser, short quote/invoice/DDT and six-page quote visually checked without overlap; existing documents and amounts unchanged.

- [x] Embed Ubuntu regular, bold, italic and bold italic in Gestionale document PDFs and project quote PDFs. 28 focused tests passed; browser-generated quote, order, DDT, invoice, credit note, loading note, statement, production sheet and labels verified; six-page quote checked visually with final totals in place. Font embedding confirmed; no customer delivery or stored documents changed.

- [x] Anchor final totals at the bottom of Gestionale documents, quote previews/internal PDFs and account statements; 29 focused tests passed. Visually checked short quote, order, invoice, credit note and all three pages of a long quote: totals on the last page, no overlap with payment details or company footer. No stored documents or amounts changed.

- [x] Quote customer picker searches the single active Gestionale/Mexal customer archive by name, VAT ID, Mexal code or email (50 results per search); shows the saved email and uses the same email-first rule in document delivery and account statements. 23 focused tests and a temporary-user browser check with intercepted reads verified selection with/without email. No customer data changed, document created or message sent.

- [x] Summary shows one removal per whole product (Sipario/Fondale), without nested work rows. Browser with temporary account confirmed whole Sipario removal at the source and Fondale preservation; 10 focused tests passed.

- [x] Distinguish piece totals (materials + work) from extra work and hide zero department categories. Source-linked removal for department items, product work and workshop rows; last sales/material line and reload checked in the browser with a temporary account and intercepted writes. 32 focused tests passed; checked sales categories, Stampa 3D reopening, workshop saves, quote/preview/PDF generation and Flow snapshot readers. No company orders changed.

- [x] Fix sales-order removal in project quotes, including the last cart line, and add direct removal in the summary. Browser verified both removal paths with intercepted writes; no real orders changed.
- [x] Add explicit confection choice in both Tappezzeria and Stampa, prefix the product in quotes (Fondale Velluto), and require selection before quote creation/preview. 33 focused tests and browser selection/reopening checks passed.

- [x] Register Worldline incoming merchant settlements directly in cash as POS through shared rules and service-only server allowlist, retaining bank dates and duplicate protection. Existing 12 Worldline receipts are already fully allocated and left unchanged; no provider refresh requested.

- [x] Falegnameria materials used: one block per sector (legno, plastica, accessori), visible remove button, add from Falegnameria archive, from Gestionale listino (owner chose both) or by hand.

- [x] Falegnameria: department margin now reaches the general summary/quote (also Montaggi, same gap), archive material fields wrap instead of hiding under the summary panel, free material/accessory lines not in the archive, Lab link kept on reload. 3 tests; browser check with writes blocked: free line 2 x 50 EUR + 30% = 130 EUR in page and Riepilogo.

- [x] Add per-piece/total cutting-minute selection in Progettazione; missing scope retains existing batch pricing. Seven focused tests passed; browser isolated real PieceCard verified 4 × 15 min at 60 EUR/h = 60 EUR versus 15 EUR batch, selection/minutes retained on reopening. No company quotes changed; full signed-in save not exercised.

- [x] Link existing cash entries to residuals carried from the previous year (Mese per mese > Residui dal 2026): grouped by origin, status read from 2026, link reduces/removes the residual without new cash, bulk close of already-settled and removal of copies are user-triggered and undoable. Stopped locally regenerated carry rows from multiplying. Nine tests and build passed; signed-in browser check not possible (backend maintenance until 15:00 UTC). No accounting rows changed: main-2027 holds 2104 carry rows for 486 origins, 258 origins now paid in 2026 (163050.32 EUR); 2027 opening cash 69322.59 is older than the current 2026 closing.

- [x] Align General/monthly/filter/chart cash calculations, including paid salaries and advances. Five tests and build passed; owner-session read-only browser verified General and December both at 253872.31 EUR, with writes intercepted. Read protected save/read RPCs and bank reconciliation paths; no records or permissions changed, frontend not published.
- [x] Compare 2026 accounting cash against existing bank snapshots without provider refresh or record changes: active BNL 991.09, Credem 126310.38, PayPal 1199.53 EUR total 128501.00 (BNL source date absent), consistent with owner's under-140000 real liquidity. No booked residual allocations through 15 December; matching cash rows have 9312.02 EUR net extra, not proven duplicates and insufficient to explain the gap.
- [x] Root cause of lost salaries: on 14 December 14:34:11 UTC adding contact TEATRO STABILE DI TORINO from a Flow launch re-saved the payroll-free shared read as the owner, emptying all 167 salary rows (January-November). Fixed with add_contabilita_contact, a save that keeps missing parts and merges salaries by id; verified on a rolled-back copy (partial save keeps 119 rows, tombstoned delete removes one) and 2 client tests.
- [x] Restored 167 January-November 2026 salary rows from the 14 December 14:34:11 UTC copy (owner approved), December rows kept; safety copy taken first. Paid salaries now 219891.56 EUR.
- [ ] Reconcile accounting/real-liquidity gap against bank snapshots 128501.00 EUR plus physical cash. Owner confirmed September-November salaries paid. Snapshot 14 December 14:34:11 UTC contains 53 missing rows, none tombstoned: September 16846.62, October 28169.77, November 21560.00 EUR paid (66576.39 total). Await explicit approval before restoring only missing rows; latest salary list changed during investigation, so validate IDs and month/name conflicts before writing. Opening 96259.60 EUR is not confirmed; exact physical cash still needed. Preserve settled values and never force balance or delete matching rows.

- [x] Apply the Laboratory order-wide 0.5 m² material/thickness minimum to department rows, summary and quote allocation; 23 focused tests passed and signed-in existing Laboratory/summary both show 82.17 EUR without editing records. Ten pre-existing sfrido tests fail in unchanged calculation code; no publication requested.

- [x] Add per-mailbox company-logo upload/removal and preview in signatures; embed the saved raster logo by CID in direct email with escaped HTML and a plain-text alternative. Focused tests, local MIME composition and signed-in browser upload/reopen/preview/removal with intercepted storage passed; email function deployed and unauthenticated request denied. No company logos changed or customer email sent; frontend not published.

- [x] Add per-mailbox plain-text signatures in Gestionale > Impostazioni > Mail using existing protected settings; verify composition, sender switching and dispatch payload in focused tests, plus signed-in browser save/reopen and quote preview with intercepted signature storage. No company signatures changed, customer emails sent, or publication requested.

- [x] Reviewed the internal PDF finding (stale: header margin already removed); restored read-only navigation, selection, material filtering and PNG/PDF export in Falegnameria, Montaggi and all six Progettazione departments. Guarded draft/catalog writes, drawing edits, Montaggi assignment actions and autosaves/close flush. Twenty tests passed; signed-in browser with simulated read-only responses verified all departments and both exports with zero data-write attempts. Permissions and records unchanged; no publication requested.

- [x] Replaced authorized confirmed quote 8 with quote 3052 at 2373.40 EUR plus 522.15 EUR VAT (2895.55 total) through existing document operations; retained technical sheets/customer/header, annulled the original after successful replacement, verified both UI states and the client PDF without margin; no customer delivery. Publication requested for the existing corrections.

- [x] Remove additional quote margin from summary, Gestionale quote conversion and both PDFs; preserve department prices and verify regression tests/UI.
- [x] Set the ordinary 2026 quote counter to 3051 so the next quote is 3052, without renumbering existing documents; database read-back verified.

- [x] Extend Nessuno / Vedi / Modifica permissions to both Progettazione and Produzione with independent controls, legacy access for unconfigured departments and database write protection; nine tests passed, temporary-user UI save/reload, read-only design, blocked draft/catalog writes and production read/write/none verified; temporary rows and permissions removed.

- [x] Show project contents in planning popups and save descriptions for manual activities; real Umbria fabric pieces/measurements verified, temporary multiline description saved and read back through calendar and editor, mobile display checked, test data removed.

- [x] Allow opening a project in Pianificazione to edit all its dates and restore Flow projects whose planning was deleted; verified the two distinct Umbria orders, temporary-project restore/date edit/save/read-back, preserved assignment IDs, and desktop/mobile display. Real Umbria projects left unchanged.

- [x] Apply unchanged Gestionale document schema, regenerate types, insert the four requested initial records and verify new tables and row counts; six tables with RLS/service grants verified, original byte-identical duplicate removed.

- [x] Restore a single daily 08:30 Europe/Rome reading for Credem, BNL and PayPal; recovery and afternoon slots removed, functions deployed, active DST-aware timer and database slot gate verified; 16 tests passed without an extra bank request. The next automatic bank response remains to be observed.

- [x] Fix Vendita · Tessuti to use each variant's catalog selling prices rather than laboratory purchase multipliers; six tests passed and signed-in Seta Tempesta 5 m at 30 €/m = 150 € verified in calculation and cart read-back. Temporary cart line removed.

- [x] Repair automatic notification dispatch: removed duplicate trigger, service-only credential and stored-notification lookup; deployed and verified automatic delivery accepted by both registered devices (sent 2, failed 0). Unauthorized request denied; three safety tests passed, temporary notifications removed.
- [x] Repair checked device registration using server public key, add one app-wide foreground listener and Hub bell/test controls; authenticated realtime receipt and mobile panel verified. Added narrow native Electron notification/click bridge; syntax and preview checks passed.
- [ ] Verify actual OS banners on desktop and mobile and new-device web-push registration: requires updated desktop installer, published frontend and physical devices granting notification permission; sandbox verified provider acceptance and in-app receipt only.

- [x] Investigate the 10 November morning BNL interruption: recorded refresh_bank failure after about 24 seconds; restored sixty-second SDK wait and safe diagnostics (exact original cause unavailable). Deployed, 15 tests passed; authenticated cache-only recovery imported 16 movements across both banks and Conti read-back verified, latest BNL booking 9 November. No additional bank refresh issued.

- [x] Automatically register existing and future booked CARTA DI DEBITO, BANCA and GOOGLE movements directly in cash, retaining dates and duplicate protection. 51 focused tests passed; signed-in CSV direct cash and repeated import verified, bank dates read back; temporary test rows removed.
- [x] Suspend Credem/BNL 15:00 refresh; retain 08:30 Europe/Rome and PayPal's existing two updates. Deployed dispatcher and obio morning-only gates, DST tests and signed-in Conti/cash GOOGLE read-back verified without bank refresh requests.

- [x] Fix missing/stale balances for Credem, BNL and PayPal; shared booked/available snapshot selection, actual PayPal balance endpoint and refresh without bank sync. Signed-in Conti reads BNL 1681.28 EUR, Credem 40266.80 EUR, PayPal 313.74 EUR; stored snapshots verified, no accounting cash totals changed.

- [x] Add atomic multi-movement / multi-competence reconciliation and bulk direct cash, with bank booking dates, amount balance and competence search; 19 tests pass, signed-in 4500 € split across four entries and bulk direct cash verified/read back with original bank dates; temporary records removed.

- [x] Simplify bank causali and direct-cash defaults: payer/recipient only for transfers, CARTA DI DEBITO for international debit-card payments; 16 tests passed including submission of both supplied examples without typing. Signed-in existing BNL label/details verified; no existing cash movements altered.

- [x] Restrict Conti, banking reads and interactive actions to gmartone@tecnofra.it; 20 tests passed, authorized UI/read verified, another account denied by server helper, scheduled imports remain active.

- [x] Enable automatic Credem, BNL and PayPal synchronization at 08:30 and 15:00 Europe/Rome; single active job 128, DST-aware dispatcher and server-only authorization.
- [x] Verify configuration and scheduled authorization: PayPal succeeds; Credem/BNL respond rate_limited after prior manual calls. Active times verified in signed-in Conti; 20 focused tests passed.

- [x] Remove obsolete accounts from Conti selectors using live provider identity; verified only BNL, current Credem and PayPal remain.
- [x] Add authorized bulk editing and deletion, preserving allocations and preventing deleted records or manual edits from being restored by sync.
- [x] Remove 712 bank movements before 24 October 2026 and enforce the inclusive starting date for every import channel; verified zero earlier records remain.
- [x] Verify bulk save/delete persistence and cutoff: 23 tests pass; signed-in UI edited/deleted two temporary rows and reimport added zero rows.

- [x] Connect Conti manual synchronization to guarded open-banking.io transaction import; 22 tests pass, 556 Credem and 36 BNL movements imported and read back through the signed-in UI. Repeated request adds zero duplicates and banks report rate_limited.

- [x] Finish deployed open-banking.io getAccounts smoke test: authenticated deployed read succeeded with 2 accounts and credentials stored securely.
- [x] Replace stale Enable account counts and controls in Conti with live open-banking.io accounts; verified 1 Credem account and 1 BNL account, retaining existing transactions and PayPal.
- [x] Replace the scheduled legacy Enable dispatcher with bank-scheduled-sync for open-banking.io and PayPal; old manual Enable code is not used by the active schedule.

- [x] Complete existing banking schema with accounts, balances, pending movements and safe synchronization logs.
- [x] Extend existing authorization/sync and CSV import with shared deduplication; preserve manual cash reconciliation.
- [x] Add account balances, filters, renewal warnings and manual synchronization to Conti and display balances separately in Generale.
- [x] Prepare inactive 07:00/14:00 Europe/Rome synchronization schedule; activate only on explicit user request and verified terms.
- [x] Run 21 focused regression tests and signed-in Conti CSV save/read-back/reimport checks; verified provider-channel deduplication with synthetic data and removed temporary records. Live provider import remains blocked pending commercial terms.

- [x] Configure Enable Banking credentials and verify the active Tecnofra application and business support for Credito Emiliano and BNL Corporate.
- [x] Add state-bound bank authorization callback and guarded booked-movement import with duplicate protection.
- [x] Explain where to find the Tecnofra application ID and downloaded private key, with secure-entry guidance.
- [x] Add safe Credem/BNL preparation flow with authenticated prerequisite assessment, official provider links, unknown costs/renewals clearly disclosed and activation blocked; verified both banks through the signed-in UI and 15 passing tests.

- [x] Use joint nesting for Tappezzeria fabric totals and choose the lowest-cost roll height.
- [x] Test shared-cut consumption and cheaper taller rolls; verify the quote flow.
- [x] Add Conti with Credem/BNL statement imports and manual full/partial reconciliation to competence or direct cash.
- [x] Activate and verify open-banking.io imports: user confirmed €3 + €1 plan, official terms verified and saved (€4/month for two accounts); business consent verified and 592 movements imported. No wallet top-up or auto-pay activated.
- [x] Activate background updates with the user's revised 08:30/15:00 Italian schedule; external bank rate limits remain enforced, no automatic immediate retries.
- [x] Test reconciliation persistence, amounts, duplicate protection and accounting read-back; verified a 1 € outgoing payment against 1.50 € competence leaves 0.50 €, plus a direct 0.50 € incoming payment, using temporary records removed afterward.
- [x] Stop the automatic carry-over of residuals into a new accounting year (owner enters them himself).
- [x] Remove the still-open `carry-` rows from `main-2027` with tombstones, keeping those with cash or advances. After maintenance, saved a safety snapshot and removed 2104 unpaid/no-advance carry rows; read-back confirms zero carry rows remain, 122 other movements and every other state field unchanged.
