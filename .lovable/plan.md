# Consultazione dei reparti in sola lettura

## Esito della verifica
- **PDF interno:** segnalazione superata. Il generatore attuale non stampa più la percentuale di margine nell’intestazione; le quattro prove PDF passano. Nessuna modifica necessaria.
- **Reparti in sola lettura:** problema confermato nel codice e nell’anteprima di Falegnameria, Montaggi e Progettazione. Il contenitore disabilitato blocca anche i pulsanti di consultazione.

## Regola da rispettare
Chi può solo leggere deve poter cambiare sezione, selezionare un prodotto o un elemento per consultarne i dettagli ed esportare i documenti, ma non modificare, salvare, cancellare o lanciare una lavorazione.

## Modifiche proposte
1. Separare i controlli di consultazione dai controlli di modifica, sostituendo il blocco indiscriminato dell’intera pagina con protezioni mirate.
2. In Falegnameria e Montaggi, mantenere attivi i cambi di sezione, la selezione degli elementi e PNG/PDF/anteprima di stampa; bloccare campi, aggiunte, eliminazioni, spostamenti del disegno e salvataggi.
3. Nei reparti di Progettazione, consentire la selezione dei prodotti e la consultazione delle viste; impedire modifiche ai prodotti, ai materiali, alle lavorazioni, ai listini e ai parametri, oltre ai lanci nel Flow.
4. Mantenere inalterati i permessi esistenti e le protezioni del database. Non modificare documenti già confermati, dati o impostazioni degli utenti.

## Verifiche
- Prove automatiche: la sola lettura consente selezione/consultazione ed esportazione, ma non invoca le operazioni di modifica e salvataggio; i permessi di scrittura continuano a consentirle.
- Prova nell’anteprima su Falegnameria, Montaggi e ciascun reparto di Progettazione: aprire le sezioni, consultare i dettagli ed esportare; verificare che modifiche, trascinamenti e salvataggi restino bloccati.
- Verificare anche i controlli nelle finestre aperte dalla pagina e gli eventuali salvataggi automatici.
- Segnare la seconda segnalazione come corretta solo dopo queste verifiche.

## Dettagli tecnici
- Punti già letti: DepartmentAccess, le due protezioni delle pagine in App, usePermissions.canDepartment, il contenitore dei reparti in Index, i pulsanti delle sezioni e le azioni di Falegnameria/Montaggi.
- Prima delle modifiche, censire le operazioni di DepartmentView, SubProjectBar, MagazzinoCalc e Stampa3dView, comprese le finestre e le interazioni sul disegno: eliminare soltanto il fieldset sarebbe insufficiente e riabiliterebbe azioni di modifica.
- Usare un contesto condiviso di sola lettura per propagare il vincolo ai controlli e alle azioni, con blocchi espliciti dei salvataggi e delle modifiche; mantenere separati gli stati locali di selezione e navigazione.
- Non richiede migrazioni né modifiche alle regole di autorizzazione. La pubblicazione non è inclusa in questa richiesta.
