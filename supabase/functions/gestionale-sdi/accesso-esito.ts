/** Never expose the provider's raw error description: it can contain credentials. */
export function codiceAccessoAruba(dati: unknown): string {
  if (!dati || typeof dati !== "object" || !("error" in dati)) return "non_specificato";
  const codice = dati.error;
  return typeof codice === "string" && ["invalid_grant", "invalid_client", "invalid_request", "unauthorized_client", "unsupported_grant_type", "access_denied"].includes(codice)
    ? codice : "non_specificato";
}
/** Hints about the saved credentials that reveal neither value: only whether they contain characters a copy-paste can add. */
export function avvisiCredenzialiAruba(utente: string, password: string): string[] {
  const invisibili = /[\u00A0\u200B-\u200D\u2060\uFEFF]/;
  const avvisi: string[] = [];
  if (password !== password.trim()) avvisi.push("la password salvata ha uno spazio all'inizio o alla fine");
  if (invisibili.test(password) || invisibili.test(utente)) avvisi.push("i dati salvati contengono un carattere invisibile, tipico di un copia-incolla");
  if (utente !== utente.toUpperCase()) avvisi.push("il nome utente salvato contiene lettere minuscole");
  return avvisi;
}
