/**
 * Prezzi della stampa 3D (Progettazione › Stampa 3D).
 *
 * Prezzo = materiali × moltiplicatore + ore macchina a tariffa decrescente
 *        + riserva rischio (solo stampanti che la prevedono)
 *        − sconto quantità (sulla sola stampa)
 *        + finitura a pezzo + preparazione file una volta per lavoro,
 *        mai sotto il minimo d'ordine della stampante.
 *
 * Il risultato è già prezzo di vendita: nel riepilogo passa come "Vendite",
 * quindi senza margine sopra.
 */

export type Stampante3d = {
  id: string;
  nome: string;
  /** €/ora di macchina, a tariffa piena */
  tariffaOra: number;
  /** € minimo per lavoro */
  minimo: number;
  /** % di riserva rischio su materiali + ore macchina (0 = nessuna) */
  riservaPct: number;
};

/** Prezzo di un concorrente rilevato a mano (preventivo online, richiesta, listino). */
export type PrezzoRilevato = {
  id: string;
  fonte: string;
  data: string;
  descrizione: string;
  dimensioni: string;
  pesoGrammi: number;
  materiale: string;
  quantita: number;
  /** € a pezzo, IVA esclusa */
  prezzoPezzo: number;
};

export type Parametri3d = {
  stampanti: Stampante3d[];
  /** prezzi della concorrenza: base del confronto fatto dall'AI */
  rilevati: PrezzoRilevato[];
  /** €/ora di manodopera (preparazione file e finitura) */
  manodoperaOra: number;
  /** moltiplicatore dei costi dati dal programma (scarti, prove, spurghi) */
  moltiplicatoreMateriali: number;
  /** soglie in ore e sconti sulla tariffa oraria */
  soglia1Ore: number;
  sconto1Pct: number;
  soglia2Ore: number;
  sconto2Pct: number;
  /** sconti quantità sulla sola stampa */
  qta1: number;
  scontoQta1Pct: number;
  qta2: number;
  scontoQta2Pct: number;
};

export const PARAMETRI_3D_DEFAULT: Parametri3d = {
  stampanti: [
    { id: "bambu", nome: "Bambu Lab 30×30×30", tariffaOra: 3, minimo: 30, riservaPct: 0 },
    { id: "grande", nome: "Grande formato 100×100×100", tariffaOra: 12, minimo: 100, riservaPct: 12 },
  ],
  rilevati: [],
  manodoperaOra: 35,
  moltiplicatoreMateriali: 1.5,
  soglia1Ore: 10,
  sconto1Pct: 20,
  soglia2Ore: 50,
  sconto2Pct: 35,
  qta1: 10,
  scontoQta1Pct: 15,
  qta2: 50,
  scontoQta2Pct: 30,
};

const n = (v: unknown, fallback = 0): number => {
  const x = typeof v === "string" ? Number(v.replace(",", ".")) : Number(v);
  return Number.isFinite(x) ? x : fallback;
};

/** Legge i parametri salvati completando quelli mancanti con i valori di partenza. */
export const idrataParametri3d = (raw: unknown): Parametri3d => {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Parametri3d>;
  const d = PARAMETRI_3D_DEFAULT;
  const stampanti = Array.isArray(r.stampanti) && r.stampanti.length > 0
    ? r.stampanti
        .filter((s) => s && typeof s === "object" && s.id)
        .map((s) => ({
          id: String(s.id),
          nome: String(s.nome ?? "Stampante"),
          tariffaOra: n(s.tariffaOra),
          minimo: n(s.minimo),
          riservaPct: n(s.riservaPct),
        }))
    : d.stampanti;
  const k = <K extends keyof Parametri3d>(key: K) => n(r[key], d[key] as number);
  const rilevati = Array.isArray(r.rilevati)
    ? r.rilevati
        .filter((x) => x && typeof x === "object" && x.id)
        .map((x) => ({
          id: String(x.id),
          fonte: String(x.fonte ?? ""),
          data: String(x.data ?? ""),
          descrizione: String(x.descrizione ?? ""),
          dimensioni: String(x.dimensioni ?? ""),
          pesoGrammi: n(x.pesoGrammi),
          materiale: String(x.materiale ?? ""),
          quantita: Math.max(1, Math.floor(n(x.quantita, 1)) || 1),
          prezzoPezzo: n(x.prezzoPezzo),
        }))
    : [];
  return {
    stampanti: stampanti.length > 0 ? stampanti : d.stampanti,
    rilevati,
    manodoperaOra: k("manodoperaOra"),
    moltiplicatoreMateriali: k("moltiplicatoreMateriali"),
    soglia1Ore: k("soglia1Ore"),
    sconto1Pct: k("sconto1Pct"),
    soglia2Ore: k("soglia2Ore"),
    sconto2Pct: k("sconto2Pct"),
    qta1: k("qta1"),
    scontoQta1Pct: k("scontoQta1Pct"),
    qta2: k("qta2"),
    scontoQta2Pct: k("scontoQta2Pct"),
  };
};

export type Lavoro3d = {
  id: string;
  descrizione: string;
  stampanteId: string;
  /** materiale + corrente + usurabili a pezzo, come li dà il programma */
  costoProgramma: number;
  /** ore di stampa a pezzo */
  oreStampa: number;
  quantita: number;
  /** ore di preparazione file, una volta per lavoro */
  orePreparazione: number;
  /** ore di finitura a pezzo */
  oreFinitura: number;
};

export type Calcolo3d = {
  stampante: Stampante3d | null;
  materiali: number;
  oreMacchina: number;
  riserva: number;
  scontoQtaPct: number;
  stampaPezzo: number;
  finituraPezzo: number;
  preparazione: number;
  totaleCalcolato: number;
  minimo: number;
  /** true se il prezzo è stato alzato al minimo d'ordine */
  alMinimo: boolean;
  prezzo: number;
  prezzoPezzo: number;
  /** costo vivo (programma + manodopera) per confronto col prezzo */
  costoVivo: number;
};

/** Costo delle ore macchina con tariffa decrescente per fasce. */
export const costoOreMacchina = (ore: number, tariffa: number, p: Parametri3d): number => {
  const h = Math.max(0, ore);
  const s1 = Math.max(0, p.soglia1Ore);
  const s2 = Math.max(s1, p.soglia2Ore);
  const piena = Math.min(h, s1);
  const media = Math.max(Math.min(h, s2) - s1, 0);
  const lunga = Math.max(h - s2, 0);
  return piena * tariffa
    + media * tariffa * (1 - p.sconto1Pct / 100)
    + lunga * tariffa * (1 - p.sconto2Pct / 100);
};

export const scontoQuantitaPct = (qta: number, p: Parametri3d): number => {
  const [alta, bassa] = p.qta2 >= p.qta1
    ? [{ q: p.qta2, s: p.scontoQta2Pct }, { q: p.qta1, s: p.scontoQta1Pct }]
    : [{ q: p.qta1, s: p.scontoQta1Pct }, { q: p.qta2, s: p.scontoQta2Pct }];
  if (alta.q > 0 && qta >= alta.q) return alta.s;
  if (bassa.q > 0 && qta >= bassa.q) return bassa.s;
  return 0;
};

const cent = (v: number) => Math.round(v * 100) / 100;

export const calcolaLavoro3d = (l: Lavoro3d, p: Parametri3d): Calcolo3d => {
  const stampante = p.stampanti.find((s) => s.id === l.stampanteId) ?? null;
  const qta = Math.max(1, Math.floor(n(l.quantita, 1)));
  const tariffa = stampante?.tariffaOra ?? 0;
  const materiali = Math.max(0, n(l.costoProgramma)) * p.moltiplicatoreMateriali;
  const oreMacchina = costoOreMacchina(n(l.oreStampa), tariffa, p);
  const riserva = (materiali + oreMacchina) * ((stampante?.riservaPct ?? 0) / 100);
  const scontoQtaPct = scontoQuantitaPct(qta, p);
  const stampaPezzo = (materiali + oreMacchina + riserva) * (1 - scontoQtaPct / 100);
  const finituraPezzo = Math.max(0, n(l.oreFinitura)) * p.manodoperaOra;
  const preparazione = Math.max(0, n(l.orePreparazione)) * p.manodoperaOra;
  const totaleCalcolato = (stampaPezzo + finituraPezzo) * qta + preparazione;
  const minimo = stampante?.minimo ?? 0;
  const alMinimo = totaleCalcolato < minimo;
  const prezzoPezzo = cent(Math.max(totaleCalcolato, minimo) / qta);
  const prezzo = cent(prezzoPezzo * qta);
  const costoVivo = Math.max(0, n(l.costoProgramma)) * qta + finituraPezzo * qta + preparazione;
  return {
    stampante, materiali, oreMacchina, riserva, scontoQtaPct, stampaPezzo,
    finituraPezzo, preparazione, totaleCalcolato, minimo, alMinimo, prezzo, prezzoPezzo, costoVivo,
  };
};
