/**
 * Da qualunque punto di Progettazione: «portami a creare il preventivo o la conferma d'ordine».
 * La finestra sta nel Riepilogo (lì ci sono i conti della scheda): chi chiama lascia la richiesta,
 * `Index` passa al Riepilogo e `CreaPreventivoGestionaleButton` la raccoglie e si apre.
 */
const EVENTO = "officina:apri-documento-cliente";
/** Evento lanciato quando nasce o cambia un documento della scheda: la barra dei documenti si ricarica. */
export const EVENTO_DOCUMENTI_SCHEDA = "officina:documenti-scheda";
type Richiesta = { tipo: "preventivo" | "ordine" };
let inAttesa: Richiesta | null = null;

export function chiediDocumentoCliente(tipo: Richiesta["tipo"] = "preventivo"): void {
  inAttesa = { tipo };
  window.dispatchEvent(new CustomEvent(EVENTO));
}
/** La richiesta lasciata, una volta sola. */
export function prendiRichiestaDocumento(): Richiesta | null { const r = inAttesa; inAttesa = null; return r; }
export function ascoltaRichiestaDocumento(f: () => void): () => void {
  window.addEventListener(EVENTO, f);
  return () => window.removeEventListener(EVENTO, f);
}
export const avvisaDocumentiScheda = (): void => { window.dispatchEvent(new CustomEvent(EVENTO_DOCUMENTI_SCHEDA)); };

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Id della scheda di Progettazione attiva, se è una scheda salvata. */
export const schedaAttivaId = (): string | null => {
  try { const id = localStorage.getItem("officina:active-draft"); return id && RE_UUID.test(id) ? id : null; } catch { return null; }
};
