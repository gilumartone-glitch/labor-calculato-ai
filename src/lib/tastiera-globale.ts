/**
 * Tastiera in TUTTA l'applicazione (regola del titolare: si deve poter lavorare senza mai toccare il mouse).
 * Il Gestionale ha il suo gestore (`lib/gestionale/tastiera.ts`) e qui non si entra quando è aperto.
 *
 * Che cosa fa, su ogni altra pagina:
 * - frecce: da un pulsante, una scheda-riquadro o un collegamento si passa a quello vicino nella direzione della freccia;
 *   da una casella di testo ↑ ↓ portano alla casella sopra o sotto (← → restano al cursore del testo);
 * - Invio in una casella porta al campo successivo (non nelle ricerche né nei moduli che con Invio confermano);
 * - quello che si clicca ma non era raggiungibile col Tab (i riquadri con `cursor-pointer`) diventa raggiungibile, e Invio o Spazio lo aprono;
 * - Alt+1…9 le schede della pagina, Alt+H l'Hub, F1 l'elenco dei tasti.
 * Non tocca mai un tasto che la pagina ha già usato (`defaultPrevented`) né elenchi, menu, tendine e cursori, che hanno le loro frecce.
 */

export type Riquadro = { x: number; y: number; l: number; a: number };
export type Direzione = "su" | "giu" | "sinistra" | "destra";

/**
 * Sceglie tra i candidati quello più vicino nella direzione data. Conta di più restare «in linea»
 * (stessa riga per ← →, stessa colonna per ↑ ↓) che la distanza: così in una griglia non si salta in diagonale.
 */
export function vicinoInDirezione(da: Riquadro, candidati: Riquadro[], dir: Direzione): number {
  const cx = da.x + da.l / 2, cy = da.y + da.a / 2;
  let migliore = -1, punteggio = Infinity;
  candidati.forEach((c, i) => {
    const kx = c.x + c.l / 2, ky = c.y + c.a / 2;
    const dx = kx - cx, dy = ky - cy;
    const soglia = 4; // deve stare davvero oltre, non solo qualche punto più in là
    let lungo: number, traverso: number;
    if (dir === "destra") { if (dx <= soglia) return; lungo = dx; traverso = Math.abs(dy); }
    else if (dir === "sinistra") { if (dx >= -soglia) return; lungo = -dx; traverso = Math.abs(dy); }
    else if (dir === "giu") { if (dy <= soglia) return; lungo = dy; traverso = Math.abs(dx); }
    else { if (dy >= -soglia) return; lungo = -dy; traverso = Math.abs(dx); }
    // sovrapposti sull'asse traverso = in linea: nessuna penalità
    const inLinea = dir === "destra" || dir === "sinistra"
      ? c.y < da.y + da.a && c.y + c.a > da.y
      : c.x < da.x + da.l && c.x + c.l > da.x;
    const p = lungo + (inLinea ? 0 : traverso * 3 + 1000);
    if (p < punteggio) { punteggio = p; migliore = i; }
  });
  return migliore;
}

const FOCALIZZABILI = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
/** Dentro questi le frecce sono già usate da chi li ha costruiti. */
const FRECCE_PROPRIE = '[role="tablist"], [role="menu"], [role="menubar"], [role="listbox"], [role="radiogroup"], [role="slider"], [role="tree"], [role="grid"], [cmdk-root], [data-radix-popper-content-wrapper], [data-tasti-propri], [contenteditable="true"]';

const visibile = (el: HTMLElement) => {
  if (el.closest('[hidden], [aria-hidden="true"], [inert]')) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};
/** Dove si può andare: la finestra aperta in cima, se c'è, altrimenti tutta la pagina. */
export function ambito(): HTMLElement {
  const aperte = document.querySelectorAll<HTMLElement>('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]');
  return aperte.length ? aperte[aperte.length - 1] : document.body;
}
const focalizzabili = (dove: HTMLElement) => Array.from(dove.querySelectorAll<HTMLElement>(FOCALIZZABILI)).filter(visibile);
const riquadro = (el: HTMLElement): Riquadro => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, l: r.width, a: r.height }; };
const vai = (el: HTMLElement | undefined) => {
  if (!el) return false;
  el.focus();
  el.scrollIntoView({ block: "nearest", inline: "nearest" });
  if (el instanceof HTMLInputElement && /^(text|search|tel|url|email|password|number|)$/.test(el.type)) { try { el.select(); } catch { /* alcuni tipi non si selezionano */ } }
  return true;
};

const DIREZIONI: Record<string, Direzione> = { ArrowUp: "su", ArrowDown: "giu", ArrowLeft: "sinistra", ArrowRight: "destra" };
const eCasellaDiTesto = (el: HTMLElement) => el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !/^(checkbox|radio|button|submit|range|color|file)$/.test(el.type));
const eRicerca = (el: HTMLInputElement) => el.type === "search" || el.hasAttribute("data-cerca") || /^\s*cerca/i.test(el.placeholder ?? "");

/** Rende raggiungibile col Tab quello che si può solo cliccare. Restituisce quanti ne ha sistemati. */
export function rendiRaggiungibili(dove: ParentNode = document): number {
  let n = 0;
  dove.querySelectorAll<HTMLElement>('[class*="cursor-pointer"]:not(a):not(button):not(input):not(select):not(textarea):not(label):not(summary):not([tabindex]):not([role="tab"])').forEach((el) => {
    if (el.closest("label, button, a")) return; // il comando vero è quello che lo contiene
    el.tabIndex = 0;
    if (!el.hasAttribute("role")) el.setAttribute("role", "button");
    el.setAttribute("data-da-tastiera", "");
    n += 1;
  });
  return n;
}

export type Esito = "niente" | "fatto" | "guida" | "hub";

/** Il gestore unico. Restituisce che cosa ha fatto; `guida` e `hub` li esegue chi lo chiama (servono lo stato e il router). */
export function tastoGlobale(e: KeyboardEvent): Esito {
  if (e.defaultPrevented || e.isComposing) return "niente";
  if (document.querySelector("[data-gestionale]")) return "niente"; // il Gestionale fa da sé
  const target = e.target instanceof HTMLElement ? e.target : null;
  const fatto = (): Esito => { e.preventDefault(); return "fatto"; };

  if (e.key === "F1" && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); return "guida"; }
  if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === "h" || e.key === "H" || e.code === "KeyH")) { e.preventDefault(); return "hub"; }

  const dove = ambito();
  // Alt+numero: le schede della pagina
  const cifra = /^[1-9]$/.test(e.key) ? e.key : /^(Digit|Numpad)[1-9]$/.test(e.code) ? e.code.slice(-1) : null;
  if (e.altKey && !e.ctrlKey && !e.metaKey && cifra) {
    const scheda = Array.from(dove.querySelectorAll<HTMLElement>('[role="tablist"] [role="tab"]')).filter(visibile)[Number(cifra) - 1];
    if (!scheda) return "niente";
    scheda.focus(); scheda.click();
    scheda.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 })); // Radix cambia scheda su mousedown
    return fatto();
  }
  if (e.ctrlKey || e.altKey || e.metaKey) return "niente";
  if (!target || target === document.body) {
    // niente a fuoco: la prima freccia o il primo Invio entrano nella pagina
    if (DIREZIONI[e.key]) return vai(focalizzabili(dove)[0]) ? fatto() : "niente";
    return "niente";
  }
  if (!dove.contains(target)) return "niente";

  // Invio o Spazio su ciò che è stato reso raggiungibile: vale come un clic
  if ((e.key === "Enter" || e.key === " ") && target.hasAttribute("data-da-tastiera")) { target.click(); return fatto(); }

  if (target.closest(FRECCE_PROPRIE)) return "niente";

  if (e.key === "Enter" && !e.shiftKey && target instanceof HTMLInputElement && eCasellaDiTesto(target)) {
    if (eRicerca(target) || target.closest("form") || target.matches('[role="combobox"]')) return "niente";
    const tutti = focalizzabili(dove);
    const i = tutti.indexOf(target);
    return i >= 0 && vai(tutti[i + 1]) ? fatto() : "niente";
  }

  const dir = DIREZIONI[e.key];
  if (!dir || e.shiftKey) return "niente";
  if (target instanceof HTMLSelectElement || target.matches('[role="combobox"], [aria-haspopup="listbox"]')) return "niente";
  if (target instanceof HTMLTextAreaElement) return "niente";
  if (target instanceof HTMLInputElement) {
    if (/^(number|range|date|time|datetime-local|month|week|radio)$/.test(target.type)) return "niente"; // le frecce cambiano il valore
    if (eCasellaDiTesto(target) && (dir === "sinistra" || dir === "destra")) return "niente";            // il cursore nel testo
  }
  const candidati = focalizzabili(dove).filter((el) => el !== target && !target.contains(el) && !el.contains(target));
  const i = vicinoInDirezione(riquadro(target), candidati.map(riquadro), dir);
  return i >= 0 && vai(candidati[i]) ? fatto() : "niente";
}

export const TASTI_GUIDA: [string, string][] = [
  ["Tab · Maiusc+Tab", "campo o comando successivo · precedente"],
  ["↑ ↓ ← →", "pulsante, riquadro o casella vicini"],
  ["Invio", "apre o conferma; in una casella passa al campo dopo"],
  ["Spazio", "preme il pulsante o spunta la casella"],
  ["Alt+1 … 9", "le schede della pagina"],
  ["Alt+H", "torna all'Hub"],
  ["Esc", "chiude la finestra o l'elenco aperto"],
  ["F1", "mostra e nasconde questo elenco"],
];
