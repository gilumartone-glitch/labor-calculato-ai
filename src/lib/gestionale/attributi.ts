/**
 * Attributi dei prodotti (Magazzino › Attributi).
 *
 * Un prodotto è un articolo; le sue versioni sono le varianti, e a distinguerle sono gli attributi:
 * quelli di base, che il programma ha da sempre (colore, altezza, peso, spessore, finitura, formato, ignifugo),
 * più quelli che l'azienda si crea. Inserendo lo stesso prodotto con attributi diversi nasce una variante nuova
 * dello stesso articolo; con gli stessi attributi si ritrova quella che c'è già. Qui solo regole, niente letture o scritture.
 */
import type { Articolo, Categoria, Variante } from "./types";

export type TipoAttributo = "testo" | "numero" | "si_no" | "lista";
export const TIPO_ATTRIBUTO_LABEL: Record<TipoAttributo, string> = { testo: "Testo libero", numero: "Numero", si_no: "Sì / No", lista: "Scelta da un elenco" };

export type Attributo = {
  id: string; codice: string; nome: string; tipo: TipoAttributo; unita: string | null;
  valori: string[]; categorie: Categoria[]; ordine: number; archiviato_il: string | null;
};
export type AttributoBozza = { nome: string; tipo: TipoAttributo; unita: string; valori: string[]; categorie: Categoria[] };
export type ValoriAttributi = Record<string, string | number | boolean>;

/** Gli attributi che il programma ha da sempre: stanno in colonne proprie delle varianti e non si creano né si tolgono. */
export const ATTRIBUTI_BASE: { nome: string; tipo: TipoAttributo; unita: string | null; categorie: Categoria[] }[] = [
  { nome: "Colore", tipo: "testo", unita: null, categorie: [] },
  { nome: "Altezza", tipo: "numero", unita: "cm", categorie: ["tessuto"] },
  { nome: "Peso", tipo: "numero", unita: "g/m²", categorie: ["tessuto"] },
  { nome: "Spessore", tipo: "numero", unita: "mm", categorie: ["pannello"] },
  { nome: "Finitura", tipo: "testo", unita: null, categorie: ["pannello"] },
  { nome: "Formato lastra", tipo: "numero", unita: "mm", categorie: ["pannello"] },
  { nome: "Ignifugo", tipo: "si_no", unita: null, categorie: [] },
];

/** Confronto di nomi e valori scritti a mano: senza accenti, maiuscole e spazi doppi. */
export const piatto = (t: string | null | undefined): string =>
  (t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** La chiave di un attributo dal suo nome: «Tipo di orlo» → tipo_di_orlo. */
export function codiceDaNome(nome: string, presi: Iterable<string> = []): string {
  let base = piatto(nome).replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 36);
  if (!/^[a-z]/.test(base)) base = `a_${base}`.replace(/_$/, "");
  const usati = new Set(presi);
  if (!usati.has(base)) return base;
  for (let n = 2; ; n++) if (!usati.has(`${base}_${n}`)) return `${base}_${n}`;
}

/** Cosa non va in un attributo. Elenco vuoto = si può salvare. */
export function controllaAttributo(a: AttributoBozza, esistenti: Pick<Attributo, "id" | "nome" | "archiviato_il">[], id?: string): string[] {
  const errori: string[] = [];
  const nome = piatto(a.nome);
  if (!nome) errori.push("Manca il nome.");
  else if (ATTRIBUTI_BASE.some((b) => piatto(b.nome) === nome)) errori.push(`«${a.nome.trim()}» c'è già tra gli attributi di base.`);
  else if (esistenti.some((e) => e.id !== id && !e.archiviato_il && piatto(e.nome) === nome)) errori.push(`Un attributo «${a.nome.trim()}» c'è già.`);
  if (a.tipo === "lista") {
    const v = a.valori.map(piatto).filter(Boolean);
    if (v.length < 2) errori.push("Un elenco deve avere almeno due valori.");
    else if (new Set(v).size !== v.length) errori.push("Nell'elenco c'è un valore ripetuto.");
  }
  return errori;
}

/** Gli attributi che si propongono per una categoria di articolo, nell'ordine in cui vanno mostrati. */
export function attributiPer(attributi: Attributo[], categoria: Categoria): Attributo[] {
  return attributi.filter((a) => !a.archiviato_il && (a.categorie.length === 0 || a.categorie.includes(categoria)))
    .sort((x, y) => x.ordine - y.ordine || x.nome.localeCompare(y.nome, "it"));
}

/**
 * I valori così come si salvano: testo ripulito, numeri veri, «sì» come true; vuoti e «no» non si scrivono.
 * Due inserimenti dello stesso prodotto devono dare lo stesso identico oggetto, altrimenti nascerebbero doppioni.
 * Nelle liste vale il valore dell'elenco, anche se scritto con maiuscole diverse.
 */
export function pulisciValori(grezzi: Record<string, unknown>, attributi: Attributo[]): ValoriAttributi {
  const esito: ValoriAttributi = {};
  for (const a of [...attributi].sort((x, y) => x.codice.localeCompare(y.codice))) {
    const v = grezzi[a.codice];
    if (v == null || v === "" || v === false) continue;
    if (a.tipo === "si_no") { if (v === true || piatto(String(v)) === "si" || v === "true") esito[a.codice] = true; continue; }
    if (a.tipo === "numero") {
      const n = typeof v === "number" ? v : Number(String(v).trim().replace(",", "."));
      if (Number.isFinite(n) && n !== 0) esito[a.codice] = n;
      continue;
    }
    const testo = String(v).replace(/\s+/g, " ").trim();
    if (!testo) continue;
    esito[a.codice] = a.tipo === "lista" ? a.valori.find((x) => piatto(x) === piatto(testo)) ?? testo : testo;
  }
  return esito;
}

/** Gli attributi di base di una variante, come li scrive chi inserisce un prodotto. */
export type CombinazioneBase = Pick<Variante, "colore" | "ignifugo" | "altezza_cm" | "peso_gm2" | "spessore_mm" | "finitura" | "formato_larghezza_mm" | "formato_altezza_mm">;

const stessoNumero = (a: number | null | undefined, b: number | null | undefined) => (a == null ? null : Number(a)) === (b == null ? null : Number(b));
const stessiExtra = (a: ValoriAttributi | undefined, b: ValoriAttributi) => {
  const x = a ?? {}; const chiavi = new Set([...Object.keys(x), ...Object.keys(b)]);
  for (const k of chiavi) {
    const p = x[k]; const q = b[k];
    if (typeof p === "string" || typeof q === "string") { if (piatto(p == null ? "" : String(p)) !== piatto(q == null ? "" : String(q))) return false; }
    else if ((p ?? null) !== (q ?? null)) return false;
  }
  return true;
};

/** La variante di quell'articolo con esattamente questi attributi, se c'è già (anche archiviata: il database non ne ammette due). */
export function trovaVariante(varianti: Variante[], articoloId: string, base: CombinazioneBase, extra: ValoriAttributi): Variante | null {
  return varianti.find((v) => v.articolo_id === articoloId
    && piatto(v.colore) === piatto(base.colore) && Boolean(v.ignifugo) === Boolean(base.ignifugo)
    && stessoNumero(v.altezza_cm, base.altezza_cm) && stessoNumero(v.peso_gm2, base.peso_gm2) && stessoNumero(v.spessore_mm, base.spessore_mm)
    && piatto(v.finitura) === piatto(base.finitura)
    && stessoNumero(v.formato_larghezza_mm, base.formato_larghezza_mm) && stessoNumero(v.formato_altezza_mm, base.formato_altezza_mm)
    && stessiExtra(v.attributi, extra)) ?? null;
}

/** L'articolo con quel nome, se c'è già: «Telo Gigi» e «telo  gigi» sono lo stesso prodotto. */
export function trovaArticolo(articoli: Articolo[], nome: string): Articolo | null {
  const n = piatto(nome);
  if (!n) return null;
  return articoli.find((a) => !a.archiviato_il && piatto(a.nome) === n) ?? null;
}

/** Un codice per un articolo nuovo, dal nome: «Telo gigi» → TELOGIGI (TELOGIGI2 se è preso). */
export function codiceArticolo(nome: string, presi: Iterable<string>): string {
  const base = piatto(nome).replace(/[^a-z0-9]+/g, "").toUpperCase().slice(0, 10) || "ART";
  const usati = new Set([...presi].map((c) => c.toUpperCase()));
  if (!usati.has(base)) return base;
  for (let n = 2; ; n++) if (!usati.has(`${base}${n}`)) return `${base}${n}`;
}

/** Un codice per una variante nuova: quello dell'articolo più un numero d'ordine (GIGI-01, GIGI-02…). */
export function codiceVariante(codiceArticoloBase: string, presi: Iterable<string>): string {
  const usati = new Set([...presi].map((c) => c.toUpperCase()));
  const base = codiceArticoloBase.toUpperCase();
  for (let n = 1; ; n++) { const c = `${base}-${String(n).padStart(2, "0")}`; if (!usati.has(c)) return c; }
}

/** Gli attributi creati dall'azienda, a parole: «Composizione: cotone», «Larghezza utile: 300 cm», «Lavabile». */
export function descriviExtra(valori: ValoriAttributi | null | undefined, attributi: Attributo[]): string[] {
  if (!valori) return [];
  const parti: string[] = [];
  const noti = new Map(attributi.map((a) => [a.codice, a]));
  const ordinati = Object.keys(valori).sort((x, y) => (noti.get(x)?.ordine ?? 999) - (noti.get(y)?.ordine ?? 999) || x.localeCompare(y));
  for (const k of ordinati) {
    const a = noti.get(k); const v = valori[k];
    if (v == null || v === "" || v === false) continue;
    const nome = a?.nome ?? k;
    if (v === true) parti.push(nome);
    else parti.push(`${nome}: ${typeof v === "number" ? String(v).replace(".", ",") : v}${a?.unita ? ` ${a.unita}` : ""}`);
  }
  return parti;
}
