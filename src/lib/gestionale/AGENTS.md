# Email composition

- Store per-sender plain-text signatures in existing gest_impostazioni keys email_firma:<address>; InviaEmailDialog applies them before preview and dispatch, retaining manually edited text and avoiding duplicate footers, so SMTP credentials and delivery logic remain unchanged.