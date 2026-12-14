# Email composition

- Store per-sender plain-text signatures in existing gest_impostazioni keys email_firma:<address>; InviaEmailDialog applies them before preview and dispatch, retaining manually edited text and avoiding duplicate footers, so SMTP credentials and delivery logic remain unchanged.
- Store normalized small raster signature logos in email_logo:<address> settings; SMTP reads the saved sender logo and embeds it by CID with escaped HTML plus a plain-text alternative, avoiding public storage or expiring image URLs.