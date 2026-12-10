/** Un dato aziendale mancante blocca l'operazione, non è un guasto del servizio. */
export class ErroreConfigurazioneSdi extends Error {
  readonly codice = "azienda_partita_iva_mancante";
}

export function partitaIvaSdi(valore: unknown): string {
  const fiscale = typeof valore === "string"
    ? valore.replace(/[\s.]+/g, "").toUpperCase().replace(/^IT/, "")
    : "";
  if (!/^\d{11}$/.test(fiscale)) {
    throw new ErroreConfigurazioneSdi("Partita IVA dell'azienda mancante o non valida: compila Impostazioni › Dati azienda e salva prima di riprovare.");
  }
  return fiscale;
}

export function partitaIvaDaImpostazioni(valore: unknown): string {
  let dati = valore;
  if (typeof dati === "string") {
    try { dati = JSON.parse(dati); } catch { dati = null; }
  }
  return partitaIvaSdi(dati && typeof dati === "object" && "partita_iva" in dati ? dati.partita_iva : null);
}

export function esitoConfigurazioneSdi(e: ErroreConfigurazioneSdi) {
  return { ok: false, codice: e.codice, error: e.message };
}