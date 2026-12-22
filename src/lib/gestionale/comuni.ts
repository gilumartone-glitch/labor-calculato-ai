/**
 * Comuni italiani con sigla della provincia e CAP, per compilare l'indirizzo: dal CAP alla città, e dalle prime
 * lettere della città all'elenco da cui sceglierla. L'elenco (7.904 comuni, dal progetto aperto «comuni-json»,
 * licenza MIT, dati ISTAT) sta in `public/comuni-it.json` come righe [nome, sigla, CAP], già in ordine alfabetico,
 * e si scarica una volta sola, la prima volta che serve. I CAP delle città divise in zone sono intervalli
 * («80121-80147»). Qui niente letture o scritture nel database.
 */
export type Comune = { nome: string; provincia: string; cap: string };

let caricamento: Promise<Comune[]> | null = null;
/** L'elenco dei comuni; se non si riesce a scaricare torna vuoto (i campi restano da scrivere a mano) e si riprova la volta dopo. */
export function comuniItaliani(): Promise<Comune[]> {
  caricamento ??= fetch("/comuni-it.json")
    .then((r) => { if (!r.ok) throw new Error("comuni"); return r.json() as Promise<[string, string, string][]>; })
    .then((righe) => righe.map(([nome, provincia, cap]) => ({ nome, provincia, cap })))
    .catch(() => { caricamento = null; return [] as Comune[]; });
  return caricamento;
}

/** Minuscole senza accenti, apostrofi e spazi doppi: «Forlì», «FORLI'» e «forli» sono la stessa cosa. */
export const senzaSegni = (testo: string): string =>
  testo.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/['’`.-]/g, " ").replace(/\s+/g, " ").trim();

/** Il CAP rientra in quelli del comune? */
export function capDelComune(c: Pick<Comune, "cap">, cap: string): boolean {
  if (!/^\d{5}$/.test(cap)) return false;
  const n = Number(cap);
  return c.cap.split(",").some((pezzo) => {
    const [da, a] = pezzo.split("-");
    return a ? n >= Number(da) && n <= Number(a) : pezzo === cap;
  });
}

/** I comuni che hanno quel CAP, in ordine alfabetico (un CAP può servire più comuni piccoli). */
export const comuniPerCap = (comuni: Comune[], cap: string): Comune[] =>
  /^\d{5}$/.test(cap.trim()) ? comuni.filter((c) => capDelComune(c, cap.trim())) : [];

/** Il CAP da scrivere scegliendo il comune: il suo se è uno solo, quello già scritto se è fra i suoi, altrimenti niente. */
export function capPerComune(c: Comune, capScritto: string | null | undefined): string | null {
  if (/^\d{5}$/.test(c.cap)) return c.cap;
  const scritto = (capScritto ?? "").trim();
  return capDelComune(c, scritto) ? scritto : null;
}

/**
 * I comuni da proporre mentre si scrive la città: da tre lettere in su, prima quelli che cominciano così,
 * poi quelli che lo contengono, ciascun gruppo in ordine alfabetico.
 */
export function cercaComuni(comuni: Comune[], testo: string, massimo = 40): Comune[] {
  const q = senzaSegni(testo);
  if (q.length < 3) return [];
  const iniziano: Comune[] = []; const contengono: Comune[] = [];
  for (const c of comuni) {
    const n = senzaSegni(c.nome);
    if (n.startsWith(q)) iniziano.push(c); else if (n.includes(q)) contengono.push(c);
  }
  return [...iniziano, ...contengono].slice(0, massimo);
}

/** Il comune scritto per intero (a meno di maiuscole e accenti), se esiste; con la provincia se ce n'è più d'uno con quel nome. */
export function comuneEsatto(comuni: Comune[], nome: string, provincia?: string | null): Comune | null {
  const q = senzaSegni(nome);
  if (!q) return null;
  const uguali = comuni.filter((c) => senzaSegni(c.nome) === q);
  if (uguali.length <= 1) return uguali[0] ?? null;
  return uguali.find((c) => c.provincia === (provincia ?? "").trim().toUpperCase()) ?? null;
}
