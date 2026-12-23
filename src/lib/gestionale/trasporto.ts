/**
 * La riga del trasporto (la spedizione col corriere) in un documento.
 * Nel database è una riga come le altre — così imponibile, IVA, scadenze e fattura elettronica non cambiano —
 * ma si riconosce dal codice `TRASPORTO`: sul documento stampato non sta fra le descrizioni, sta in una
 * sezione «Trasporto» sotto le righe. Si riconoscono anche le righe «Spedizione con corriere …» scritte
 * prima che esistesse il codice.
 */
export const CODICE_TRASPORTO = "TRASPORTO";
/** Chiave del reparto «Spedizione» nel riepilogo di Progettazione (e del suo carrello in `salesCarts`). */
export const REPARTO_SPEDIZIONE = "spedizione";

type RigaMinima = { tipo_riga: string; codice: string | null; descrizione: string };

export const eTrasporto = (r: RigaMinima): boolean =>
  r.tipo_riga !== "nota" && ((r.codice ?? "").trim().toUpperCase() === CODICE_TRASPORTO || /^spedizione con corriere/i.test(r.descrizione.trim()));
