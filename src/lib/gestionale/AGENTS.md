# Email composition

- Store per-sender plain-text signatures in existing gest_impostazioni keys email_firma:<address>; InviaEmailDialog applies them before preview and dispatch, retaining manually edited text and avoiding duplicate footers, so SMTP credentials and delivery logic remain unchanged.
- Store normalized small raster signature logos in email_logo:<address> settings; SMTP reads the saved sender logo and embeds it by CID with escaped HTML plus a plain-text alternative, avoiding public storage or expiring image URLs.
## Preview before sending
- A document is always shown (`AnteprimaPdfDialog`, pages drawn with pdf.js) before it is sent: inside the email and WhatsApp dialogs, and in Progettazione before «Dai il numero e invia» assigns the number. With email and WhatsApp together the preview is shown once (`giaVisto`). Do not add a send path that skips it.

- Il cliente della scheda di Progettazione sta nello stato della scheda come `cliente: { id, nome }` (`src/lib/scheda-cliente.ts`), scritto dalla barra delle schede e conservato da chi riscrive lo stato, come `salesCarts`: niente colonne nuove. È sempre un cliente di `gest_anagrafiche`; preventivo e invio al Flow lo propongono già scelto.
- `invia=…` vale una volta: aperto l'invio, il Gestionale lo toglie dall'indirizzo, e l'anteprima già confermata in Progettazione non si ripete (`giaVisto`). Lo stato «inviato» e la cronologia del documento si leggono da `gest_email_inviate` (`statoInvio`) e, per WhatsApp, da `gest_whatsapp_invii` (sola aggiunta: una riga a ogni apertura della chat, col numero) più i collegamenti di `gest_link_documenti` rimasti senza apertura (`cronologiaWhatsApp`); mai da uno stato a parte. WhatsApp non conferma la consegna: lo stato è «aperto», non «inviato».
