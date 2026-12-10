/** Never expose the provider's raw error description: it can contain credentials. */
export function codiceAccessoAruba(dati: unknown): string {
  if (!dati || typeof dati !== "object" || !("error" in dati)) return "non_specificato";
  const codice = dati.error;
  return typeof codice === "string" && ["invalid_grant", "invalid_client", "invalid_request", "unauthorized_client", "unsupported_grant_type", "access_denied"].includes(codice)
    ? codice : "non_specificato";
}