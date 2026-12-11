# Architecture rules

- Material-only sales resolve department catalog prices through `sale-material-pricing.ts` and `materialUnitCost` before unit conversion; manual fabric selling prices must not receive laboratory multipliers.

- Notification delivery uses one authenticated app-wide realtime listener with coalesced refresh and visible-page fallback; browser push registration must confirm persisted subscriptions and reuse the server's public VAPID key.
- Notification push dispatch has one database trigger, a service-only database-generated credential, and stored notification lookup; interactive requests may only test the signed-in user's devices, never supply recipients or content.
- Electron receives open-app OS notifications through a narrow origin-validated preload bridge; notification clicks stay inside app routes, and desktop delivery requires the updated installer.

- Bank balances use shared ISO balance selection (booked first, labelled available fallback) and PayPal reporting total balance with its source date; never derive balances from imported movement totals or erase valid snapshots when the provider omits a balance. Conti reloads provider snapshots without requesting bank synchronization.

- Bank causali use a shared presentation helper for structured payer/payee names and conservative bank-specific extraction; preserve original descriptions and import identity, and honor manual edits.
- Automatic direct cash uses the same causale helper server-side and a service-only residual batch wrapper around the shared reconciliation core; owner and schedule authorization remain separate, with locked snapshot validation and bank booking dates.

- Upholstery roll nesting compares shared cuts across all compatible heights with separate-height cuts by total cost; quote totals use `src/lib/upholstery-totals.ts` with the saved nesting settings and overrides to match the department cards.
- Time-based perimeter work uses `perimeterTimeCostPerPiece` in both piece costs and category breakdowns so department and redistributed upholstery totals include the entered batch time exactly once.

- Accounting writes, including owner and page-close saves, use the authorized merge RPC to avoid overwriting another user's hours.
- Hours merge uses stable employee/row identity, deletion tombstones, and per-day edit timestamps; cleared days remain explicit empty cells so stale copies cannot restore them.
- `src/lib/hours-sync.ts` mirrors the database hours merge and has focused regression tests.
- Monthly movement ordering uses `src/lib/movement-order.ts` and freezes row positions during entry so editing cannot relocate the active form before confirmation.- Accounting list rows (movements, fixed expenses, salaries, contacts) carry `_u` edit time; client (`src/lib/row-sync.ts`) and database list merge keep the newest copy so failed saves or stale devices cannot revert edits.
- Realtime-triggered reloads go through `src/lib/coalesce.ts` (debounced, one at a time) and store reloads are single-flight; save retries back off and never overlap, so event bursts cannot flood the small database.
- Bank statement rows and allocations live separately from accounting state; reconciliation uses a locked, idempotent authorized RPC to create dated cash movements and reduce competence residuals atomically, preserving prior advances and preventing duplicate allocations.
- Multi-movement and multi-competence reconciliation uses one ordered-lock atomic batch RPC and the shared allocation planner with sequential optimistic balances; cash dates are always assigned by the server from each bank booking date to prevent partial batches and incorrect accounting dates.
- Banking access uses the shared database authorization helper for RLS and interactive RPC/edge calls; display gates do not grant access, and server-token scheduled imports remain independent.
- Open-banking setup uses an authenticated server assessment and fails closed until a production provider adapter and verified commercial/consent evidence exist; client acknowledgements never activate synchronization or establish compatibility.
- Enable Banking credentials and session/account identifiers remain server-only; state-bound one-time callbacks bind consent to the requesting user, and statement imports require verified commercial evidence and valid business consent to avoid unauthorized reads or unknown charges.
- Bank accounts expose only masked IBANs; provider and CSV imports use the same locked storage RPC and canonical account/reference identity. Pending records cannot be allocated, and bank balances remain separate from reconciled accounting cash totals to prevent double counting.
- Bank scheduled dispatch uses a single DST-aware Europe/Rome slot dispatcher, persisted slot idempotency and a server-only token; bank-scheduled-sync invokes open-banking.io and PayPal independently, with both schedule and commercial gates required before unattended requests.
- Bank sync prerequisite failures return an HTTP-success typed blocked result with zero imports, not an error; clients show that state without throwing so expected safety gates cannot blank the preview.
- Provider replacement is gated on a deployed authenticated SDK read/decryption smoke test; diagnostic responses expose only count/masked IBANs and sanitized failure codes, never raw provider errors or keys.
- Conti displays active banking accounts through authenticated obio-accounts reads, not legacy Enable consent counts; provider credentials and account/session identifiers stay server-only, and this read does not initiate bank synchronization.
- Only scheduled obio-sync runs call the provider bank refresh (syncAll), because banks cap unattended reads per day; all providers share the same DST-aware slot gate without recovery retries, and manual runs only re-read data the provider already holds.
- Open-banking SDK sync requests (obio-sync) use the shared sixty-second timeout and allowlisted failure classification, while read-only obio-accounts and obio-test use 20 seconds; longer waiting must not add refresh retries or expose provider errors.
- Manual open-banking.io imports use obio-sync with provider-specific verified commercial terms, live business consent, a service-only run lock, stable hashed account identity, decimal-string normalization and the shared storage RPC; this does not enable scheduled synchronization.
- Bank bulk changes use the authorized manage_bank_transactions RPC with ordered row locks, optimistic updated_at checks and allocated-row protection; soft deletion and original import identity preserve tombstones and manual edits, while a storage trigger enforces the configured historical starting boundary for all import channels.

- Monthly movement keyboard dates use QuickDateInput with separator normalization and edit protection so explicit years survive confirmation and realtime refreshes.

- Flow planning date edits and restoration target the stable source_commessa_id, preserving daily assignment IDs and crews; project labels are not unique, so ambiguous calendar names require explicit order selection.

- Planning popups read linked project contents from existing snapshots; manual descriptions use a JSON-encoded notes marker to preserve multiline text and legacy notes without schema changes.

- Gestionale (`src/pages/Gestionale.tsx`, `src/components/gestionale`, `src/lib/gestionale`, tables prefixed `gest_`) replaces the external ERP: documents never hard-delete (drafts are discarded, confirmed documents are annulled), stock, payments and prima nota are append-only ledgers corrected by storno, and every state change goes through the `gest_*` RPCs, never direct table writes.
- Il preventivo per il cliente nasce sempre nel Gestionale (anche quando parte da Progettazione, con «Crea preventivo nel Gestionale»): prende il numero dal numeratore, in ordine con gli altri. La stampa di Progettazione usa lo stesso impaginato (`creaPdfDocumento`) e le stesse righe (`preventivoDaProgettazione`), ma senza numero: è un'anteprima, non un documento.
- Da Progettazione si invia in un passaggio: nel riquadro «Crea preventivo nel Gestionale» si sceglie il cliente e come mandarlo (Email, WhatsApp, Email e WhatsApp, Non inviare); «Dai il numero e invia» crea il documento numerato e apre il Gestionale con `?doc=…&invia=email|whatsapp|entrambi` (la vecchia forma `invia=1` vale come `email`). Con «entrambi» WhatsApp si apre alla chiusura del riquadro dell'email. L'invio resta sul documento del Gestionale: così parte sempre il PDF numerato, non l'anteprima.
- Dal documento del Gestionale con `design_draft_id` si torna alla scheda di Progettazione («Modifica in Progettazione» sul preventivo, «Manda al Flow» sulla conferma d'ordine confermata, da dove si lancia la commessa).
- Gestionale document chain is preventivo → conferma d'ordine/proforma → DDT → fattura (direct jumps allowed); customer order name/number/date, produzione, CIG and CUP are inherited by derived documents and must stay identical in the screen, the PDF (`stampa-pdf.ts`) and the electronic invoice (`fattura-pa.ts`).
- Conferma d'ordine commits stock without unloading it; only DDT and fattura accompagnatoria unload. Invoice due dates become `previsto` entries in the accounting state and bank reconciliation marks them paid; cash is registered from the Scadenzario.
- Gestionale is fully keyboard-driven through the single document-level handler in `src/lib/gestionale/tastiera.ts` (Enter/arrows move, F10 confirms, F2/F4/F6/F9, Esc); new screens mark their controls with `data-f10`, `data-nuovo`, `data-esc`, `data-elenco`, `data-riga` instead of adding their own key listeners.
- Roll labels carry a QR code generated in-repo (`qr.ts`, no dependency) pointing to `/gestionale?pezza=CODE`; RouteGuard remembers Gestionale deep links across login via `src/lib/dopo-accesso.ts`.
- Gestionale backups are a browser-side export of every `gest_` table into one zip with a SHA-256 fingerprint (`copia-sicurezza.ts`); `scripts/gestionale-ripristina.mjs` turns a verified copy into a single-transaction restore for a fresh database. A new `gest_` table must be added to both table lists, in dependency order.

### Gestionale — invio email e Impostazioni
- L'area «Impostazioni» del Gestionale raccoglie tutto ciò che serve per configurarlo (Mail, Dati azienda, Copia di sicurezza): le nuove impostazioni vanno lì come sotto-pagina, non in pulsanti sparsi.
- I documenti partono dalle caselle aziendali tramite la funzione `supabase/functions/gestionale-invia-email` (SMTP SiteGround). Caselle e server si configurano in Impostazioni > Mail: `gest_caselle_email` (indirizzo, nome, `documenti` che può spedire, attiva), server in `gest_impostazioni` chiave `email_smtp`.
- Le password delle caselle stanno solo in `gest_caselle_email_segreti`, cifrate dalla funzione; nessun utente ha permessi su quella tabella, non vanno mai restituite al browser, scritte nei log, nel codice o nella copia di sicurezza. I segreti `GESTIONALE_SMTP_*` sono solo una riserva per quando nell'app non c'è nessuna casella.
- Quale casella può spedire quale documento lo decide `documenti` e lo fa rispettare il server. Una casella non si cancella: si disattiva.
- Ogni invio (riuscito o no) finisce in `gest_email_inviate`, registro di sola aggiunta scritto solo dalla funzione. Non usare l'email transazionale di Lovable per i documenti.

### Gestionale — invio su WhatsApp
- WhatsApp non allega file da un collegamento: il PDF del documento si carica nel bucket PRIVATO `gest-documenti` e nel messaggio va un link firmato valido 30 giorni (`src/lib/gestionale/whatsapp.ts`). Non rendere pubblico il bucket; i file non si sostituiscono e non si cancellano (nessuna policy di UPDATE o DELETE). Il bucket e le sue due regole stanno solo in Supabase (nelle migrazioni non si può inserire in `storage.buckets`): in un database nuovo si ricreano a mano, come ricorda la testa di `scripts/gestionale-ripristina.mjs`.
- Il messaggio lo invia la persona da WhatsApp (link `wa.me`), l'app non spedisce nulla: parte dall'account aperto sul dispositivo, che deve essere quello aziendale (`NUMERO_AZIENDA`). Il numero del destinatario si legge dal telefono dell'anagrafica con `numeroInternazionale` e si può correggere a mano prima di aprire la chat.

### Gestionale — dati aziendali dalla partita IVA
- La scheda di clienti e fornitori si compila dalla partita IVA con la funzione `supabase/functions/gestionale-cerca-azienda`: Openapi (Registro imprese, a pagamento, solo Italia) se in Impostazioni > Servizi c'è la chiave, altrimenti VIES (gratuito: solo denominazione e sede).
- La chiave sta cifrata in `gest_segreti` (nessun permesso per gli utenti, RLS senza policy): mai nel codice, nei log, nella copia di sicurezza o restituita al browser. Stessa regola per ogni altra chiave di servizi esterni: va in `gest_segreti`, si inserisce da un modulo in Impostazioni.
- Ogni ricerca completa costa: non aggiungere ricerche automatiche ripetute o di massa.

### Gestionale — disegno e lavorazioni sui documenti
- I pezzi di Progettazione arrivano sulle righe dei documenti come `gest_documenti_righe.schede_tecniche` (fotografia: misure, forma, lati lavorati, lavorazioni; mai prezzi). Si crea solo in `da-progettazione.ts`; un trigger la porta alle righe derivate (preventivo → conferma d'ordine → DDT → fattura).
- Regola fissa: il disegno compare in tutti i documenti tranne fattura e nota di credito (`conDisegno`), dove restano solo le lavorazioni nel dettaglio della riga. Il disegno del PDF (`scheda-pdf.ts`) deve restare allineato a `TechnicalDrawing` di Progettazione.

### Gestionale — archivio delle fatture degli anni precedenti
- Le fatture importate da Mexal / Agenzia delle Entrate stanno in `gest_fatture_storiche`, separate dai documenti del Gestionale: non prendono numeri dai numeratori, non muovono il magazzino, non creano scadenze. Non si modificano e non si cancellano.
- Si importano dai file XML delle fatture elettroniche (anche `.p7m`, anche in zip) da Contabilità › Archivio fatture; la logica è in `src/lib/gestionale/archivio-fatture.ts`. La stessa fattura (chi l'ha emessa, tipo, data, numero) non entra due volte.
- Emessa o ricevuta si decide confrontando il file con la partita IVA di Impostazioni › Dati azienda. Il contenuto degli allegati non viene conservato.
- Mai mettere nel repository file di fatture veri o esportazioni di Mexal: il repository è pubblico.

### Gestionale — dati portati da Mexal
- Le stampe di Mexal «su Excel» sono fogli XML: si leggono con `src/lib/gestionale/mexal-export.ts` (scadenzario SCADDOC, prima nota PRNMOV), che controlla sempre il totale letto contro quello stampato.
- Le rate aperte entrano in `gest_scadenze` con `origine = 'mexal'` e `documento_id` nullo, solo tramite `gest_importa_rate_mexal`; non creano la voce in Contabilità (si collega a mano). Una rata importata per errore si annulla con `gest_annulla_rata_mexal`, non si cancella.
- Chi legge `gest_scadenze` non deve dare per scontato il documento: viste e funzioni usano LEFT JOIN su `gest_documenti`.
- Niente pagine «storico» separate: quello che arriva da Mexal si vede insieme al resto. I movimenti di cassa e banca (mastri 201, 202, 203) della prima nota di Mexal compaiono in Contabilità › Prima nota con origine `mexal` (`movimentiDaRegistrazione` in `prima-nota.ts`); le rate aperte stanno nello Scadenzario. Le importazioni si fanno da Impostazioni › Importa da Mexal.

### Gestionale — autofatture per acquisti dall'estero
- Dalla fattura confermata di un fornitore estero (nazione diversa da IT) si crea l'autofattura TD17/TD18/TD19: dati in `gest_autofatture` (solo inserimento, numero progressivo per anno dato da `gest_crea_autofattura`, una per fattura), file XML rigenerato da `creaAutofatturaXml` in `fattura-pa.ts` e validato sullo schema ufficiale. Nel file il cedente è il fornitore estero, il cessionario e trasmittente è l'azienda.

### Gestionale — invio allo SDI
- Due intermediari nello stesso codice, a scelta dell'amministratore (`sdi_intermediario` in `gest_segreti`: `aruba` predefinito, oppure `openapi`): Aruba Fatturazione Elettronica (richiede utenza Premium) e Openapi (sdi.openapi.it, a consumo, chiavi in `openapi_sdi_token[_prova]`, azienda da registrare con `registra_azienda`). Un invio registrato resta legato a chi l'ha spedito: l'identificativo è un nome di file per Aruba, un codice per Openapi. Con Openapi il file parte tale e quale; lo stato viene dalle notifiche (NS scartata, RC consegnata, MC/AT mancata consegna). Fatture, note di credito e autofatture partono dalla funzione `gestionale-sdi` (azioni `stato`, `credenziali`, `ambiente`, `prova`, `invia`, `aggiorna`, `ricevute_elenco`, `ricevute_file`). Il browser crea il file XML, la funzione lo inoltra.
- Due ambienti (DEMO e vero) con credenziali separate in `gest_segreti` (`aruba_sdi_utente[_prova]`, `aruba_sdi_password[_prova]`); quello attivo è in `aruba_sdi_ambiente` e parte da «prova». Credenziali e ambiente sono riservati all'amministratore e non tornano mai al browser.
- Aruba accetta un accesso al minuto: il gettone (30 minuti) si conserva cifrato in `aruba_sdi_sessione[_prova]` e si rinnova. Ricerche: 12 al minuto, per questo le ricevute si scaricano a gruppi di 8 con pausa.
- Prima dell'invio la funzione sostituisce `IdTrasmittente` con Aruba PEC (IT01879020517), obbligatorio con la loro firma automatica; il file scaricabile dal Gestionale resta con l'azienda come trasmittente.
- Ogni invio, anche fallito, resta in `gest_sdi_invii` (la scrive solo la funzione, non si cancella); `uuid_esterno` è il nome file assegnato da Aruba. In produzione lo stesso documento non si rinvia finché non risulta scartato o in errore.
- Stati Aruba: Scartata/Rifiutata → scartata; Errore elaborazione → errore; Non consegnata/Recapito impossibile → mancata consegna (fattura emessa); Consegnata/Accettata/Decorrenza termini → consegnata.
- Ricezione: le fatture arrivate si scaricano (solo quelle il cui nome file non è già in archivio), si leggono con `leggiFile` e si salvano in `gest_fatture_storiche`. Non creano da sole documenti, scadenze o movimenti.
- Scarico automatico: il pianificatore del database (`cron` «gestionale-sdi-ricevute», ogni ora) chiama `gest_sdi_avvia_controllo`, che dalle 7 alle 20 italiane invoca `gestionale-sdi` con la parola d'ordine di `gest_sdi_automatico` (tabella visibile solo al servizio, fuori dalla copia di sicurezza). La funzione scarica al massimo 8 file nuovi in `gest_sdi_ricevute` e scrive l'esito in `gest_sdi_controlli`. La lettura dell'XML resta nel browser: all'apertura del Gestionale `archiviaInArrivo` li mette in `gest_fatture_storiche` e li segna con `gest_sdi_segna_archiviate`. Con la parola d'ordine si può fare solo il controllo automatico.

### Progettazione — Stampa 3D
- Prezzi in `src/lib/stampa3d.ts` (con test): costo reale della macchina come il foglio di laboratorio (grammi × €/kg, ore × correttore tempo × kW × €/kWh, ore × ammortamento, attrezzaggio per lavoro, diviso (1 − incidenza fallimenti)), poi margine % per stampante e sconto quantità; preparazione/finitura a tariffa di manodopera, minimo d'ordine per stampante, progettazione 3D a parte. Le righe vanno in `salesCarts.stampa3d` del draft, quindi nel Riepilogo come Vendite senza altro margine, nel preventivo del Gestionale e nella commessa (non nella verifica materiali di magazzino). Parametri, listino materiali (€/kg, +% tempo, +% fallimenti) e prezzi della concorrenza rilevati sono condivisi in `catalogs` chiave `stampa3d:parametri:v1`; `idrataParametri3d` porta i parametri delle versioni precedenti alla 4 tenendo nomi, materiali, manodopera e prezzi rilevati.
- Parametri, listino e prezzi rilevati della Stampa 3D li vede e li salva solo il responsabile del settore `stampa_3d` (`usePermissions().isResponsabile`, cioè admin oppure `profiles.responsabile_settori`); le modifiche restano in bozza fino a «Salva». Il controllo è nell'interfaccia: la scrittura su `catalogs` segue ancora le policy generali.
- Il confronto con la concorrenza usa Claude (API Anthropic, con ricerca web limitata) nella funzione `stampa3d-concorrenza`; la chiave sta cifrata in `gest_segreti` (`anthropic_api_key`) e si inserisce da Gestionale › Impostazioni › Servizi. Il giudizio sotto/in linea/sopra lo decide il codice confrontando il prezzo con la fascia, non il modello.

### Marketing — Lavori svolti
- I lavori realizzati (spettacolo, lavorazioni, committente, foto) stanno in `marketing_lavori`; le foto nel bucket PRIVATO `lavori-svolti` (versione grande 2000 px + miniatura `-mini.jpg`, ridimensionate nel browser da `src/lib/marketing/lavori.ts`). La prima foto è la copertina.
- I bucket pubblici sono bloccati nel workspace: nel Lab le foto si mostrano con `createSignedUrls`; il sito le carica dalla funzione pubblica `lavori-foto?p=<percorso>` (senza login, cache lunga), che serve solo foto di lavori pubblicati. Non rendere pubblico il bucket.
- Il sito tecnofra.it legge solo la funzione `lavori_pubblici()` (anon): lavori pubblicati con almeno una foto, committente vuoto se `mostra_committente` è falso. Non dare agli anonimi accesso diretto alla tabella.
- La galleria del sito è lo shortcode WordPress `[tecnofra_lavori]` (snippet WPCode), nella pagina «In Scena» (`/in-scena-realizzazioni-scenografiche/`); il link a un lavoro è `#lavoro-<slug>`. Lo slug non cambia dopo il primo salvataggio.
- La pubblicazione social riusa `social-generate` (didascalia) e `social-publish` (slide 1080×1350 composte nel browser, la prima col titolo).

- Importazione una tantum della vecchia galleria Envira del sito: pulsante «Importa dal sito» (`ImportaGalleriaDialog`, elenco in `src/lib/marketing/lavoriImport.ts`). Le immagini di tecnofra.it non hanno CORS: le scarica la edge function autenticata `lavori-importa` (solo admin o Marketing in scrittura, solo URL `https://tecnofra.it/wp-content/uploads/…`).
