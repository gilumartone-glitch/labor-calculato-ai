export type Categoria = "tessuto" | "pannello" | "altro";
/**
 * I reparti del listino. Li gestisce l'operatore (Magazzino › Reparti, tabella gest_reparti): questi sei sono quelli
 * di partenza, e sono gli unici ad avere una pagina in Vendite. L'elenco e i nomi si aggiornano sul posto quando
 * arrivano dal server (`ricordaReparti`), così chi li importa vede sempre quelli veri.
 */
export type Reparto = string;
export type RepartoScheda = { codice: string; nome: string; sigla: string; ordine: number; archiviato_il: string | null };
export const REPARTI: Reparto[] = ["danza", "pavimenti", "ignifugo", "stampa", "tessuti", "nastri"];
export const REPARTO_LABEL: Record<Reparto, string> = {
  danza: "Tappeto danza",
  pavimenti: "Pavimentazioni",
  ignifugo: "Vernici ignifughe",
  stampa: "Prodotti stampa",
  tessuti: "Tessuti",
  nastri: "Nastri",
};
/** Le lettere con cui comincia il codice dei prodotti di un reparto. */
export const REPARTO_SIGLA: Record<Reparto, string> = { danza: "TAP", pavimenti: "PAV", ignifugo: "VER", stampa: "PRO", tessuti: "TES", nastri: "NAS" };
export const ricordaReparti = (lista: RepartoScheda[]): void => {
  if (lista.length === 0) return;
  const attivi = lista.filter((r) => !r.archiviato_il).sort((a, b) => a.ordine - b.ordine || a.nome.localeCompare(b.nome, "it"));
  REPARTI.splice(0, REPARTI.length, ...attivi.map((r) => r.codice));
  for (const r of lista) { REPARTO_LABEL[r.codice] = r.nome; REPARTO_SIGLA[r.codice] = r.sigla; }
};
export type UnitaMisura = "m" | "m2" | "pz";

export type AltezzaPezzo = "orizzontale" | "verticale";
export const ALTEZZA_PEZZO_LABEL: Record<AltezzaPezzo, string> = { orizzontale: "Orizzontale", verticale: "Verticale" };

export const CATEGORIA_LABEL: Record<Categoria, string> = {
  tessuto: "Tessuto",
  pannello: "Pannello",
  altro: "Altro",
};

export type Articolo = {
  id: string;
  codice: string;
  nome: string;
  categoria: Categoria;
  um: UnitaMisura;
  note: string | null;
  /** Peso al m² del prodotto: vale per tutte le varianti. Manca finché la colonna non esiste. */
  peso_gm2?: number | null;
  /** Tessuti: come si mette l'altezza del rotolo nel pezzo (serve alla Progettazione). Predefinito orizzontale. */
  altezza_pezzo?: AltezzaPezzo;
  /** La caratteristica che raggruppa le varianti sotto il prodotto: colore (se vuoto), altezza, ignifugo o il codice di un attributo. */
  figlio_maggiore?: string | null;
  /** Attributi che valgono per tutto il prodotto e non creano varianti: codice attributo → id del valore. */
  caratteristiche?: Record<string, string>;
  /** In quali reparti di Vendite si può usare. Vuoto = a listino ma nessun reparto se lo prende. */
  reparti: Reparto[];
  /** Il fornitore abituale (scheda in Clienti e fornitori). Manca finché la colonna non esiste. */
  fornitore_id?: string | null;
  /** Sui documenti questo articolo esce col codice del fornitore al posto del nostro. */
  usa_codice_fornitore?: boolean;
  archiviato_il: string | null;
};

/**
 * Il codice con cui una variante esce sui documenti, anche quelli ai clienti: il nostro, sempre — tranne quando
 * l'articolo (o il suo fornitore) ha «usa codice fornitore» e il codice del fornitore c'è: allora quello.
 */
export const codiceInDocumento = (
  v: Pick<Variante, "codice" | "codice_fornitore">, articolo?: Pick<Articolo, "usa_codice_fornitore"> | null, fornitore?: { usa_codice_fornitore?: boolean } | null,
): string => ((articolo?.usa_codice_fornitore || fornitore?.usa_codice_fornitore) && v.codice_fornitore?.trim() ? v.codice_fornitore.trim() : v.codice);

export type Variante = {
  id: string;
  articolo_id: string;
  codice: string;
  colore: string | null;
  ignifugo: boolean;
  classe_reazione: string | null;
  certificato_rif: string | null;
  altezza_cm: number | null;
  peso_gm2: number | null;
  spessore_mm: number | null;
  finitura: string | null;
  formato_larghezza_mm: number | null;
  formato_altezza_mm: number | null;
  costo_um: number | null;
  /** Prezzo di vendita; per i tessuti è il prezzo «a pezza» (rotolo intero). */
  prezzo_um: number | null;
  /** Tessuti: prezzo «al taglio». Vuoto = un solo prezzo. Manca finché la colonna non esiste. */
  prezzo_taglio_um?: number | null;
  /** I valori degli attributi creati dall'azienda (Magazzino › Attributi), per chiave. Manca finché la colonna non esiste. */
  attributi?: Record<string, string | number | boolean>;
  /** Il codice con cui lo vende il fornitore: serve a riconoscerlo quando si carica la merce. Manca finché la colonna non esiste. */
  codice_fornitore?: string | null;
  inventory_item_id: string | null;
  note: string | null;
  archiviato_il: string | null;
};

export type NuovoArticolo = Pick<Articolo, "codice" | "nome" | "categoria" | "um"> & { note?: string | null; reparti?: Reparto[]; fornitore_id?: string | null; usa_codice_fornitore?: boolean; peso_gm2?: number | null; caratteristiche?: Record<string, string> };

export type NuovaVariante = Pick<Variante, "articolo_id" | "codice"> &
  Partial<Omit<Variante, "id" | "articolo_id" | "codice" | "archiviato_il">>;

/** giacenza: quanto c'è · impegnato: promesso da conferme d'ordine non ancora consegnate · disponibile: la differenza */
export type GiacenzaVariante = { variante_id: string; giacenza: number; impegnato: number; disponibile: number };

export type GiacenzaBagno = {
  variante_id: string;
  bagno_id: string | null;
  codice_bagno: string | null;
  pezze: number;
  metri: number;
  pezza_piu_lunga_m: number | null;
};

export type StatoPezza = "disponibile" | "esaurita" | "scarto";

export type PezzaGiacenza = {
  id: string;
  codice: string;
  variante_id: string;
  bagno_id: string | null;
  codice_bagno: string | null;
  posizione: string | null;
  stato: StatoPezza;
  lunghezza_iniziale_m: number;
  residuo_m: number;
  created_at: string;
};

export type TipoMovimento = "carico" | "scarico" | "taglio" | "rettifica" | "scarto" | "storno";

export type Movimento = {
  id: number;
  variante_id: string;
  pezza_id: string | null;
  sfrido_codice: string | null;
  tipo: TipoMovimento;
  quantita: number;
  riferimento_tipo: string | null;
  riferimento_id: string | null;
  storno_di: number | null;
  nota: string | null;
  utente: string | null;
  creato_il: string;
};

/** Descrizione leggibile di una variante: "nero · h 140 cm · 350 g/m² · ignifugo". */
/** Gli attributi dell'azienda e le scritte dei loro valori: li ricorda chi li carica (vedi `registroAttributi`), così ogni descrizione di variante li scrive per esteso. */
let ATTRIBUTI_NOTI: Map<string, { nome: string; ordine: number; conRuolo: boolean; etichette: Record<string, string> }> = new Map();
export const ricordaAttributi = (lista: { codice: string; nome: string; ordine: number; conRuolo: boolean; etichette: Record<string, string> }[]): void => {
  ATTRIBUTI_NOTI = new Map(lista.map((a) => [a.codice, a]));
};

/** Come si legge il valore di un attributo (l'id registrato diventa la sua etichetta). */
export const etichettaAttributo = (codice: string, valore: string): string => ATTRIBUTI_NOTI.get(codice)?.etichette[valore] ?? valore;

/** Gli attributi registrati (Magazzino › Attributi), in ordine: servono a scegliere il figlio maggiore e a scrivere le caratteristiche. */
export const attributiNoti = (): { codice: string; nome: string; conRuolo: boolean }[] =>
  [...ATTRIBUTI_NOTI.entries()].sort((x, y) => x[1].ordine - y[1].ordine).map(([codice, a]) => ({ codice, nome: a.nome, conRuolo: a.conRuolo }));

/** Le caratteristiche del prodotto scritte per esteso: «Composizione: 100% cotone». */
export const descriviCaratteristiche = (c: Record<string, string> | null | undefined): string[] =>
  Object.keys(c ?? {}).sort((x, y) => (ATTRIBUTI_NOTI.get(x)?.ordine ?? 999) - (ATTRIBUTI_NOTI.get(y)?.ordine ?? 999) || x.localeCompare(y))
    .map((k) => { const a = ATTRIBUTI_NOTI.get(k); const val = (c as Record<string, string>)[k]; return val ? `${a?.nome ?? k}: ${a?.etichette[val] ?? val}` : ""; }).filter(Boolean);

/**
 * La variante scritta per esteso. `senzaIgnifugo`: negli elenchi del magazzino basta la fiamma accanto.
 * `senza`: la caratteristica già detta dalla riga sopra (il figlio maggiore), da non ripetere.
 */
export const descriviVariante = (v: Variante, opz?: { senzaIgnifugo?: boolean; senza?: string | null }): string => {
  const parti: string[] = [];
  const salta = opz?.senza ?? null;
  if (v.colore && salta !== "colore") parti.push(v.colore);
  if (v.altezza_cm != null && salta !== "altezza") parti.push(`h ${v.altezza_cm} cm`);
  if (v.peso_gm2 != null) parti.push(`${v.peso_gm2} g/m²`);
  if (v.spessore_mm != null) parti.push(`${v.spessore_mm} mm`);
  if (v.finitura) parti.push(v.finitura);
  if (v.formato_larghezza_mm && v.formato_altezza_mm) parti.push(`${v.formato_larghezza_mm}×${v.formato_altezza_mm} mm`);
  if (v.ignifugo && !opz?.senzaIgnifugo && salta !== "ignifugo") parti.push(v.classe_reazione ? `ignifugo ${v.classe_reazione}` : "ignifugo");
  const extra = v.attributi ?? {};
  for (const k of Object.keys(extra).sort((x, y) => (ATTRIBUTI_NOTI.get(x)?.ordine ?? 999) - (ATTRIBUTI_NOTI.get(y)?.ordine ?? 999) || x.localeCompare(y))) {
    const a = ATTRIBUTI_NOTI.get(k); const val = extra[k];
    // quelli che il programma legge come colore, altezza… sono già scritti sopra, dalle colonne di sempre
    if (val == null || val === "" || val === false || a?.conRuolo || k === salta) continue;
    const scritta = typeof val === "string" ? a?.etichette[val] ?? val : val === true ? "sì" : String(val).replace(".", ",");
    parti.push(`${a?.nome ?? k}: ${scritta}`);
  }
  return parti.join(" · ");
};

/** Converte l'input di un campo numerico ("12,5") in numero, o null se vuoto/non valido. */
export const numeroOppureNull = (testo: string): number | null => {
  const pulito = testo.trim().replace(",", ".");
  if (pulito === "") return null;
  const n = Number(pulito);
  return Number.isFinite(n) ? n : null;
};
