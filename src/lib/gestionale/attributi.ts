/**
 * Attributi dei prodotti (Magazzino › Attributi).
 *
 * Un prodotto è un articolo; le sue versioni sono le varianti, e a distinguerle sono gli attributi.
 * Gli attributi li crea e li cambia l'operatore, tutti: nome, tipo, unità, valori, da quale altro attributo dipendono.
 * Sul prodotto non si scrive a mano: si sceglie un VALORE REGISTRATO dell'attributo (o se ne registra uno al volo),
 * e la scritta del valore la compone sempre il programma («520 Cm», mai «Cm 520» o «520 cm»).
 * Inserendo lo stesso prodotto con valori diversi nasce una variante nuova; con gli stessi si ritrova quella che c'è.
 * Qui solo regole, niente letture o scritture.
 */
import type { Articolo, Categoria, Variante } from "./types";

/** testo: una parola o una frase (Rosso, Lastra) · numero: un numero con la sua unità (520 Cm) · dimensioni: due numeri con l'unità (3050 × 2050 Mm) */
export type TipoAttributo = "testo" | "numero" | "dimensioni";
export const TIPO_ATTRIBUTO_LABEL: Record<TipoAttributo, string> = { testo: "Testo (es. Rosso, Lastra)", numero: "Numero con unità (es. 520 Cm)", dimensioni: "Due misure (es. 3050 × 2050 Mm)" };

/** Che cosa rappresenta l'attributo per il resto del programma (calcolo dei teli, pavimentazioni, etichette…). */
export type RuoloAttributo = "colore" | "altezza" | "peso" | "spessore" | "finitura" | "formato_lastra";
export const RUOLO_LABEL: Record<RuoloAttributo, string> = {
  colore: "il colore", altezza: "l'altezza del rotolo", peso: "il peso al m²", spessore: "lo spessore", finitura: "la finitura", formato_lastra: "il formato della lastra",
};
/** Quale tipo di attributo può avere quel ruolo. */
export const RUOLO_TIPO: Record<RuoloAttributo, TipoAttributo> = { colore: "testo", finitura: "testo", altezza: "numero", peso: "numero", spessore: "numero", formato_lastra: "dimensioni" };

export type ValoreAttributo = {
  id: string; attributo_id: string; etichetta: string; chiave: string;
  numero: number | null; numero2: number | null; unita: string | null; ordine: number; archiviato_il: string | null;
};
export type Attributo = {
  id: string; codice: string; nome: string; tipo: TipoAttributo;
  /** le unità tra cui scegliere, la prima è quella proposta */
  unita_ammesse: string[];
  categorie: Categoria[]; ordine: number; archiviato_il: string | null;
  /** si mostra solo se quest'altro attributo ha uno dei valori indicati (elenco vuoto = un valore qualsiasi) */
  dipende_da: string | null; dipende_valori: string[];
  ruolo: RuoloAttributo | null;
  valori: ValoreAttributo[];
};
export type AttributoBozza = Pick<Attributo, "nome" | "tipo" | "unita_ammesse" | "categorie" | "dipende_da" | "dipende_valori" | "ruolo">;
/** Sulla variante: per ogni attributo (chiave = codice) l'id del valore registrato scelto. */
export type ValoriAttributi = Record<string, string>;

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

/** Le unità così come si salvano: senza doppioni (Cm e cm sono la stessa, vale la prima scritta) e senza vuoti. */
export function pulisciUnita(lista: string[]): string[] {
  const viste = new Set<string>(); const esito: string[] = [];
  for (const u of lista) { const t = u.replace(/\s+/g, " ").trim(); const k = piatto(t); if (!k || viste.has(k)) continue; viste.add(k); esito.push(t); }
  return esito;
}

/** Vero se seguendo «dipende da» a partire da `da` si arriva a `id`: un collegamento così girerebbe in tondo. */
export function dipendeDa(attributi: Pick<Attributo, "id" | "dipende_da">[], da: string | null, id: string): boolean {
  const perId = new Map(attributi.map((a) => [a.id, a]));
  for (let x = da, passi = 0; x && passi < 50; x = perId.get(x)?.dipende_da ?? null, passi++) if (x === id) return true;
  return false;
}

/** Cosa non va in un attributo. Elenco vuoto = si può salvare. */
export function controllaAttributo(a: AttributoBozza, esistenti: Pick<Attributo, "id" | "nome" | "archiviato_il" | "dipende_da" | "ruolo">[], id?: string): string[] {
  const errori: string[] = [];
  const nome = piatto(a.nome);
  if (!nome) errori.push("Manca il nome.");
  else if (esistenti.some((e) => e.id !== id && !e.archiviato_il && piatto(e.nome) === nome)) errori.push(`Un attributo «${a.nome.trim()}» c'è già.`);
  if (a.tipo !== "testo" && pulisciUnita(a.unita_ammesse).length === 0) errori.push("Indica almeno un'unità di misura (es. Cm).");
  if (a.dipende_da) {
    if (a.dipende_da === id) errori.push("Un attributo non può dipendere da sé stesso.");
    else if (id && dipendeDa(esistenti, a.dipende_da, id)) errori.push("Così i due attributi dipenderebbero l'uno dall'altro.");
  }
  if (a.ruolo) {
    if (RUOLO_TIPO[a.ruolo] !== a.tipo) errori.push(`Per rappresentare ${RUOLO_LABEL[a.ruolo]} l'attributo deve essere di tipo «${TIPO_ATTRIBUTO_LABEL[RUOLO_TIPO[a.ruolo]]}».`);
    const altro = esistenti.find((e) => e.id !== id && !e.archiviato_il && e.ruolo === a.ruolo);
    if (altro) errori.push(`Per il programma ${RUOLO_LABEL[a.ruolo]} è già «${altro.nome}».`);
  }
  return errori;
}

const numeroIt = (n: number) => String(Math.round(n * 10000) / 10000).replace(".", ",");
const leggiNumero = (t: string | number | null | undefined): number | null => {
  if (t == null || t === "") return null;
  const n = typeof t === "number" ? t : Number(String(t).trim().replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
};

export type ValoreBozza = { testo?: string; numero?: string | number; numero2?: string | number; unita?: string };
export type ValorePronto = { etichetta: string; chiave: string; numero: number | null; numero2: number | null; unita: string | null };

/**
 * Un valore da registrare, nella sua forma unica: è qui che «520 cm», «520cm» e «Cm 520» non possono nascere.
 * Il numero si scrive da solo e l'unità si sceglie tra quelle dell'attributo, scritta come lì.
 * Restituisce l'errore (testo) se il valore non si può registrare.
 */
export function componiValore(a: Pick<Attributo, "tipo" | "unita_ammesse">, b: ValoreBozza): ValorePronto | string {
  if (a.tipo === "testo") {
    const t = (b.testo ?? "").replace(/\s+/g, " ").trim();
    if (!t) return "Scrivi il valore.";
    return { etichetta: t, chiave: piatto(t), numero: null, numero2: null, unita: null };
  }
  const n = leggiNumero(b.numero);
  if (n == null) return "Scrivi il numero (maggiore di zero).";
  const unita = a.unita_ammesse.find((u) => piatto(u) === piatto(b.unita)) ?? (b.unita ? null : a.unita_ammesse[0] ?? null);
  if (!unita) return "Scegli l'unità di misura tra quelle dell'attributo.";
  if (a.tipo === "numero") { const e = `${numeroIt(n)} ${unita}`; return { etichetta: e, chiave: piatto(e), numero: n, numero2: null, unita }; }
  const m = leggiNumero(b.numero2);
  if (m == null) return "Scrivi tutte e due le misure.";
  const e = `${numeroIt(n)} × ${numeroIt(m)} ${unita}`;
  return { etichetta: e, chiave: piatto(e), numero: n, numero2: m, unita };
}

/** Il valore già registrato uguale a quello che si sta per registrare (anche archiviato), se c'è. */
export const valoreUguale = (a: Pick<Attributo, "valori">, pronto: ValorePronto): ValoreAttributo | null => a.valori.find((v) => v.chiave === pronto.chiave) ?? null;

/** I valori tra cui scegliere, in ordine: i numeri dal più piccolo, i testi in ordine alfabetico; quelli messi in ordine a mano prima. */
export function valoriInOrdine(a: Pick<Attributo, "valori" | "tipo">, ancheArchiviati = false): ValoreAttributo[] {
  return a.valori.filter((v) => ancheArchiviati || !v.archiviato_il).sort((x, y) => x.ordine - y.ordine
    || (a.tipo === "testo" ? x.etichetta.localeCompare(y.etichetta, "it") : (x.unita ?? "").localeCompare(y.unita ?? "") || (x.numero ?? 0) - (y.numero ?? 0) || (x.numero2 ?? 0) - (y.numero2 ?? 0)));
}

/**
 * Gli attributi da mostrare per un prodotto di quella categoria, con i valori scelti finora:
 * quelli che dipendono da un altro compaiono solo se quell'altro è visibile e ha il valore giusto.
 */
export function attributiVisibili(attributi: Attributo[], categoria: Categoria, scelti: ValoriAttributi): Attributo[] {
  const adatti = attributi.filter((a) => !a.archiviato_il && (a.categorie.length === 0 || a.categorie.includes(categoria)));
  const perId = new Map(adatti.map((a) => [a.id, a]));
  const visto = new Map<string, boolean>();
  const visibile = (a: Attributo, giro = 0): boolean => {
    if (visto.has(a.id)) return visto.get(a.id)!;
    let esito = true;
    if (a.dipende_da) {
      const padre = perId.get(a.dipende_da);
      const scelto = padre ? scelti[padre.codice] : undefined;
      esito = Boolean(padre && giro < 20 && visibile(padre, giro + 1) && scelto && (a.dipende_valori.length === 0 || a.dipende_valori.includes(scelto)));
    }
    visto.set(a.id, esito);
    return esito;
  };
  // chi dipende da un altro sta subito sotto di lui
  const ordinati = [...adatti].sort((x, y) => x.ordine - y.ordine || x.nome.localeCompare(y.nome, "it"));
  const esito: Attributo[] = [];
  const metti = (a: Attributo) => { if (esito.includes(a) || !visibile(a)) return; esito.push(a); for (const f of ordinati) if (f.dipende_da === a.id) metti(f); };
  for (const a of ordinati) if (!a.dipende_da || !perId.has(a.dipende_da)) metti(a);
  return esito;
}

/** I valori così come si salvano sulla variante: solo quelli degli attributi visibili, solo valori registrati di quell'attributo. */
export function pulisciValori(scelti: Record<string, string | undefined>, visibili: Attributo[]): ValoriAttributi {
  const esito: ValoriAttributi = {};
  for (const a of [...visibili].sort((x, y) => x.codice.localeCompare(y.codice))) {
    const id = scelti[a.codice];
    if (id && a.valori.some((v) => v.id === id)) esito[a.codice] = id;
  }
  return esito;
}

/** Le misure che il resto del programma legge dalle colonne di sempre della variante. */
export type CombinazioneBase = Pick<Variante, "colore" | "altezza_cm" | "peso_gm2" | "spessore_mm" | "finitura" | "formato_larghezza_mm" | "formato_altezza_mm">;
export const BASE_VUOTA: CombinazioneBase = { colore: null, altezza_cm: null, peso_gm2: null, spessore_mm: null, finitura: null, formato_larghezza_mm: null, formato_altezza_mm: null };

/** Quanti millimetri vale un'unità di lunghezza scritta dall'operatore; null se non è una lunghezza riconosciuta. */
export function millimetriPer(unita: string | null | undefined): number | null {
  const u = piatto(unita).replace(/\./g, "");
  if (["mm", "millimetri", "millimetro"].includes(u)) return 1;
  if (["cm", "centimetri", "centimetro"].includes(u)) return 10;
  if (["m", "mt", "ml", "metri", "metro"].includes(u)) return 1000;
  return null;
}

/**
 * Dagli attributi scelti alle colonne di sempre: l'attributo che «per il programma è l'altezza» riempie altezza_cm
 * (convertendo l'unità), e così colore, peso, spessore, finitura, formato. Senza ruolo, o con un'unità che non si
 * sa convertire, la colonna resta vuota: il valore sta comunque negli attributi.
 */
export function baseDaAttributi(valori: ValoriAttributi, attributi: Attributo[]): CombinazioneBase {
  const base: CombinazioneBase = { ...BASE_VUOTA };
  for (const a of attributi) {
    if (!a.ruolo) continue;
    const v = a.valori.find((x) => x.id === valori[a.codice]);
    if (!v) continue;
    const mm = millimetriPer(v.unita);
    if (a.ruolo === "colore") base.colore = v.etichetta;
    else if (a.ruolo === "finitura") base.finitura = v.etichetta;
    else if (a.ruolo === "peso" && v.numero != null) { const u = piatto(v.unita).replace(/\s/g, ""); if (["g/m2", "g/m²", "gr/mq", "g/mq", "gr/m2", "gm2", "grmq"].includes(u)) base.peso_gm2 = v.numero; }
    else if (a.ruolo === "altezza" && v.numero != null && mm) base.altezza_cm = Math.round((v.numero * mm) / 10 * 10) / 10;
    else if (a.ruolo === "spessore" && v.numero != null && mm) base.spessore_mm = Math.round(v.numero * mm * 100) / 100;
    else if (a.ruolo === "formato_lastra" && v.numero != null && v.numero2 != null && mm) { base.formato_larghezza_mm = Math.round(v.numero * mm); base.formato_altezza_mm = Math.round(v.numero2 * mm); }
  }
  return base;
}

const stessoNumero = (a: number | null | undefined, b: number | null | undefined) => (a == null ? null : Number(a)) === (b == null ? null : Number(b));
const stessiValori = (a: Record<string, unknown> | undefined, b: ValoriAttributi) => {
  const x = a ?? {}; const chiavi = new Set([...Object.keys(x), ...Object.keys(b)]);
  for (const k of chiavi) if ((x[k] ?? null) !== (b[k] ?? null)) return false;
  return true;
};

/** La variante di quell'articolo con esattamente questi valori, se c'è già. */
export function trovaVariante(varianti: Variante[], articoloId: string, base: CombinazioneBase, ignifugo: boolean, valori: ValoriAttributi): Variante | null {
  return varianti.find((v) => v.articolo_id === articoloId
    && stessiValori(v.attributi, valori) && Boolean(v.ignifugo) === ignifugo
    && piatto(v.colore) === piatto(base.colore) && piatto(v.finitura) === piatto(base.finitura)
    && stessoNumero(v.altezza_cm, base.altezza_cm) && stessoNumero(v.peso_gm2, base.peso_gm2) && stessoNumero(v.spessore_mm, base.spessore_mm)
    && stessoNumero(v.formato_larghezza_mm, base.formato_larghezza_mm) && stessoNumero(v.formato_altezza_mm, base.formato_altezza_mm)) ?? null;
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

/**
 * «Ignifugo» è un attributo dell'operatore come gli altri (lo riconosce dal nome). Il resto del programma però legge
 * ancora il sì/no e la classe dalle colonne di sempre: si ricavano dal valore scelto. «No», «Non ignifugo» o nessun
 * valore = non ignifugo; qualsiasi altro valore = ignifugo, e se non è un semplice «Sì» quel valore è anche la classe.
 */
export function ignifugoDaAttributi(valori: ValoriAttributi, attributi: Attributo[]): { ignifugo: boolean; classe: string | null } {
  const a = attributi.find((x) => piatto(x.nome) === "ignifugo");
  const v = a?.valori.find((x) => x.id === valori[a.codice]);
  const t = piatto(v?.etichetta);
  if (!v || t === "no" || t.startsWith("non ")) return { ignifugo: false, classe: null };
  return { ignifugo: true, classe: t === "si" || t === "ignifugo" ? null : v.etichetta };
}

/** Per chi descrive una variante a parole: di ogni attributo il nome, l'ordine, se ha un ruolo, e le scritte dei suoi valori. */
export function registroAttributi(attributi: Attributo[]): { codice: string; nome: string; ordine: number; conRuolo: boolean; etichette: Record<string, string> }[] {
  return attributi.map((a) => ({ codice: a.codice, nome: a.nome, ordine: a.ordine, conRuolo: a.ruolo != null || piatto(a.nome) === "ignifugo", etichette: Object.fromEntries(a.valori.map((v) => [v.id, v.etichetta])) }));
}

const lettere = (t: string | null | undefined, quante: number): string => piatto(t).replace(/[^a-z0-9]/g, "").slice(0, quante).toUpperCase();

/** Le tre lettere del prodotto: l'iniziale di ogni parola (Tela Sceno Leggera → TSL); con due parole, due lettere dalla prima e una dalla seconda; con una sola, le prime tre. */
export function sigleProdotto(nome: string): string {
  const parole = piatto(nome).split(/[^a-z0-9]+/).filter(Boolean);
  if (parole.length === 0) return "";
  if (parole.length === 1) return parole[0].slice(0, 3).toUpperCase();
  if (parole.length === 2) return (parole[0].slice(0, 2) + parole[1].slice(0, 1)).toUpperCase();
  return parole.slice(0, 3).map((p) => p[0]).join("").toUpperCase();
}

/**
 * Il codice che il programma propone per un prodotto, fatto dei pezzi che ci sono (quelli che mancano si saltano):
 * sigla del reparto · tre lettere del nome · altezza del rotolo senza unità · prime due lettere del colore · prime due dell'essenza.
 * Es. Tessuti, «Tela sceno leggera», 320 Cm, Rosso → TES-TSL-320-RO. Resta sempre possibile scriverne uno a mano.
 */
export function codiceAutomatico(p: { siglaReparto?: string | null; nome: string; valori?: ValoriAttributi; attributi?: Attributo[] }): string {
  const pezzi: string[] = [];
  if (p.siglaReparto) pezzi.push(p.siglaReparto.toUpperCase());
  const sigle = sigleProdotto(p.nome);
  if (sigle) pezzi.push(sigle);
  const valoreDi = (a: Attributo | undefined) => a?.valori.find((v) => v.id === p.valori?.[a.codice]);
  const attributi = p.attributi ?? [];
  const altezza = valoreDi(attributi.find((a) => a.ruolo === "altezza"));
  if (altezza?.numero != null) pezzi.push(String(Math.round(altezza.numero * 100) / 100));
  const colore = valoreDi(attributi.find((a) => a.ruolo === "colore") ?? attributi.find((a) => piatto(a.nome) === "colore"));
  if (colore) pezzi.push(lettere(colore.etichetta, 2));
  const essenza = valoreDi(attributi.find((a) => piatto(a.nome) === "essenza"));
  if (essenza) pezzi.push(lettere(essenza.etichetta, 2));
  return pezzi.filter(Boolean).join("-");
}

/** Lo stesso codice, ma libero: se è già preso gli si aggiunge un numero (…-2, …-3). */
export function codiceLibero(codice: string, presi: Iterable<string>): string {
  const usati = new Set([...presi].map((c) => c.toUpperCase()));
  const base = codice.toUpperCase();
  if (!usati.has(base)) return base;
  for (let n = 2; ; n++) if (!usati.has(`${base}-${n}`)) return `${base}-${n}`;
}

/** Un codice scritto a mano: maiuscolo, senza spazi; null se non va bene. */
export function codiceAMano(testo: string): string | null {
  const c = testo.trim().toUpperCase().replace(/\s+/g, "-");
  return /^[A-Z0-9][A-Z0-9._/-]{0,39}$/.test(c) ? c : null;
}
