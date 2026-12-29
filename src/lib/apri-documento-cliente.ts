/**
 * Da qualunque punto di Progettazione: «portami a creare il preventivo o la conferma d'ordine».
 * La finestra sta nel Riepilogo (lì ci sono i conti della scheda): chi chiama lascia la richiesta,
 * `Index` passa al Riepilogo e `CreaPreventivoGestionaleButton` la raccoglie e si apre.
 */
const EVENTO = "officina:apri-documento-cliente";
/** Evento lanciato quando nasce o cambia un documento della scheda: la barra dei documenti si ricarica. */
export const EVENTO_DOCUMENTI_SCHEDA = "officina:documenti-scheda";
/** `perFlow`: la conferma d'ordine serve per lanciare al Flow, quindi nasce da sola (col cliente della scheda) e poi il lancio prosegue. */
type Richiesta = { tipo: "preventivo" | "ordine"; perFlow?: boolean };
let inAttesa: Richiesta | null = null;

export function chiediDocumentoCliente(tipo: Richiesta["tipo"] = "preventivo", perFlow = false): void {
  inAttesa = { tipo, perFlow };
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

/** La conferma d'ordine chiesta per il Flow ha preso il numero: chi aspettava prosegue col lancio. */
const EVENTO_ORDINE_PRONTO = "officina:ordine-pronto";
export const avvisaOrdinePronto = (numeroConData: string): void => { window.dispatchEvent(new CustomEvent(EVENTO_ORDINE_PRONTO, { detail: numeroConData })); };
export function ascoltaOrdinePronto(f: (numeroConData: string) => void): () => void {
  const g = (e: Event) => f(String((e as CustomEvent<string>).detail ?? ""));
  window.addEventListener(EVENTO_ORDINE_PRONTO, g);
  return () => window.removeEventListener(EVENTO_ORDINE_PRONTO, g);
}

/** Dal Gestionale: «apri questa scheda di Progettazione e lancia subito al Flow». Vale una volta e per due minuti. */
const CHIAVE_LANCIO = "officina:lancia-al-flow";
export function prenotaLancioFlow(draftId: string): void {
  try { sessionStorage.setItem(CHIAVE_LANCIO, JSON.stringify({ draftId, quando: Date.now() })); } catch { /* senza memoria della sessione non si prenota */ }
}
/** Vero una volta sola, se il lancio prenotato è per la scheda attiva. */
export function prendiLancioFlow(): boolean {
  try {
    const r = JSON.parse(sessionStorage.getItem(CHIAVE_LANCIO) ?? "null") as { draftId: string; quando: number } | null;
    if (!r) return false;
    if (Date.now() - r.quando > 120_000) { sessionStorage.removeItem(CHIAVE_LANCIO); return false; }
    if (r.draftId !== schedaAttivaId()) return false;
    sessionStorage.removeItem(CHIAVE_LANCIO);
    return true;
  } catch { return false; }
}
