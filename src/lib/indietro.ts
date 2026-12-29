/**
 * «Indietro» di un passo solo, uguale ovunque: la freccia in basso a sinistra e il tasto Esc.
 * Una pagina che ha passi interni (il Gestionale: documento → elenco → quattro pulsanti) ascolta la richiesta e,
 * se fa lei il passo, la ferma; altrimenti si torna alla pagina precedente. Tre Esc di fila portano all'Hub.
 */
const EVENTO = "officina:indietro";

/** Vero se una pagina ha fatto il passo indietro al suo interno. */
export function passoInterno(): boolean {
  return !window.dispatchEvent(new CustomEvent(EVENTO, { cancelable: true }));
}
/** La pagina registra il suo passo interno: `f` restituisce vero se l'ha fatto. */
export function ascoltaIndietro(f: () => boolean): () => void {
  const g = (e: Event) => { if (f()) e.preventDefault(); };
  window.addEventListener(EVENTO, g);
  return () => window.removeEventListener(EVENTO, g);
}

/** Conta gli Esc ravvicinati: vero al terzo entro `entro` millisecondi dal precedente. */
export function contatoreEsc(entro = 1200): (adesso?: number) => boolean {
  let quanti = 0, ultimo = 0;
  return (adesso = Date.now()) => {
    quanti = adesso - ultimo <= entro ? quanti + 1 : 1;
    ultimo = adesso;
    if (quanti >= 3) { quanti = 0; return true; }
    return false;
  };
}

/** C'è qualcosa di aperto sopra la pagina (finestra, menu, tendina): Esc è suo. */
export const qualcosaAperto = (): boolean =>
  !!document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]');
