/**
 * Prezzi della stampa 3D (Progettazione › Stampa 3D).
 *
 * Prezzo = materiali × moltiplicatore del materiale
 *        + ore macchina a tariffa decrescente (tariffa della stampante + maggiorazione del materiale)
 *        + riserva rischio (della stampante + extra del materiale)
 *        − sconto quantità (sulla sola stampa)
 *        + finitura a pezzo + preparazione file una volta per lavoro,
 *        mai sotto il minimo d'ordine della stampante.
 * La progettazione/modellazione 3D (una volta per lavoro, a tariffa propria) è a parte:
 * non entra nel minimo né negli sconti quantità e va sul preventivo come voce separata.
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

/** Listino materiali: ogni materiale vale per una o più stampanti. */
export type Materiale3d = {
  id: string;
  nome: string;
  /** id delle stampanti su cui si usa */
  stampanti: string[];
  /** € al kg: serve solo se manca il costo dato dal programma (costo = peso × €/kg) */
  euroKg: number;
  /** moltiplicatore del costo materiale (scarti, prove, spurghi, essiccazione) */
  moltiplicatore: number;
  /** % in più sulla tariffa oraria: materiali più lenti o delicati da stampare */
  maggiorazioneOraPct: number;
  /** % di rischio in più, sommata alla riserva della stampante */
  rischioExtraPct: number;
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
  /** 2 = listino materiali (10/12/2026); 3 = margini più bassi per conquistare clienti (10/12/2026) */
  versione: number;
  stampanti: Stampante3d[];
  materiali: Materiale3d[];
  /** prezzi della concorrenza: base del confronto fatto dall'AI */
  rilevati: PrezzoRilevato[];
  /** €/ora di manodopera (preparazione file e finitura) */
  manodoperaOra: number;
  /** €/ora di progettazione / modellazione 3D */
  progettazioneOra: number;
  /** moltiplicatore per i materiali non in listino ("Altro") */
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

const B = ["bambu"];
const G = ["grande"];
/** Listino di partenza: €/kg indicativi, da sostituire con i prezzi d'acquisto veri. */
export const MATERIALI_3D_DEFAULT: Materiale3d[] = [
  { id: "pla", nome: "PLA", stampanti: B, euroKg: 20, moltiplicatore: 1.3, maggiorazioneOraPct: 0, rischioExtraPct: 0 },
  { id: "petg", nome: "PETG", stampanti: B, euroKg: 22, moltiplicatore: 1.3, maggiorazioneOraPct: 10, rischioExtraPct: 3 },
  { id: "abs-asa", nome: "ABS / ASA", stampanti: B, euroKg: 25, moltiplicatore: 1.4, maggiorazioneOraPct: 20, rischioExtraPct: 5 },
  { id: "tpu", nome: "TPU (flessibile)", stampanti: B, euroKg: 35, moltiplicatore: 1.4, maggiorazioneOraPct: 30, rischioExtraPct: 5 },
  { id: "cf", nome: "PLA/PETG caricato carbonio", stampanti: B, euroKg: 45, moltiplicatore: 1.4, maggiorazioneOraPct: 15, rischioExtraPct: 5 },
  { id: "pla-pellet", nome: "PLA pellet", stampanti: G, euroKg: 6, moltiplicatore: 1.25, maggiorazioneOraPct: 0, rischioExtraPct: 0 },
  { id: "petg-pellet", nome: "PETG pellet", stampanti: G, euroKg: 6, moltiplicatore: 1.25, maggiorazioneOraPct: 10, rischioExtraPct: 3 },
  { id: "abs-pellet", nome: "ABS / ASA pellet", stampanti: G, euroKg: 5, moltiplicatore: 1.3, maggiorazioneOraPct: 20, rischioExtraPct: 5 },
];

export const PARAMETRI_3D_DEFAULT: Parametri3d = {
  versione: 3,
  stampanti: [
    { id: "bambu", nome: "Bambu Lab 30×30×30", tariffaOra: 2.5, minimo: 20, riservaPct: 5 },
    { id: "grande", nome: "Grande formato 100×100×100", tariffaOra: 9, minimo: 100, riservaPct: 10 },
  ],
  materiali: MATERIALI_3D_DEFAULT,
  rilevati: [],
  manodoperaOra: 35,
  progettazioneOra: 40,
  moltiplicatoreMateriali: 1.3,
  soglia1Ore: 10,
  sconto1Pct: 20,
  soglia2Ore: 50,
  sconto2Pct: 35,
  qta1: 10,
  scontoQta1Pct: 10,
  qta2: 50,
  scontoQta2Pct: 25,
};

type Storico = {
  stampanti: Record<string, { tariffaOra: number; minimo: number; riservaPct: number }>;
  scontoQta1Pct: number;
  scontoQta2Pct: number;
  moltiplicatoreMateriali: number;
  /** moltiplicatore dei materiali del listino di partenza */
  materiali: Record<string, number>;
};
/** Valori di partenza delle versioni precedenti: dove sono rimasti tali, passano a quelli attuali.
 *  Quello che è stato cambiato a mano resta com'è. */
const STORICO: Record<number, Storico> = {
  1: {
    stampanti: { bambu: { tariffaOra: 3, minimo: 30, riservaPct: 0 }, grande: { tariffaOra: 12, minimo: 100, riservaPct: 12 } },
    scontoQta1Pct: 15, scontoQta2Pct: 30, moltiplicatoreMateriali: 1.5, materiali: {},
  },
  2: {
    stampanti: { bambu: { tariffaOra: 4, minimo: 25, riservaPct: 5 }, grande: { tariffaOra: 12, minimo: 120, riservaPct: 15 } },
    scontoQta1Pct: 10, scontoQta2Pct: 25, moltiplicatoreMateriali: 1.5,
    materiali: { pla: 1.5, petg: 1.5, "abs-asa": 1.6, tpu: 1.6, cf: 1.6, "pla-pellet": 1.4, "petg-pellet": 1.4, "abs-pellet": 1.5 },
  },
};

const n = (v: unknown, fallback = 0): number => {
  const x = typeof v === "string" ? Number(v.replace(",", ".")) : Number(v);
  return Number.isFinite(x) ? x : fallback;
};

/** Legge i parametri salvati completando quelli mancanti con i valori di partenza. */
export const idrataParametri3d = (raw: unknown): Parametri3d => {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Parametri3d>;
  const d = PARAMETRI_3D_DEFAULT;
  const vecchia = STORICO[Math.max(1, Math.floor(n(r.versione, 1)) || 1)] ?? null;
  const aggiorna = (valore: number, prima: number | undefined, ora: number) =>
    vecchia && prima !== undefined && valore === prima ? ora : valore;
  let stampanti = Array.isArray(r.stampanti) && r.stampanti.length > 0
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
  if (vecchia) {
    stampanti = stampanti.map((st) => {
      const prima = vecchia.stampanti[st.id];
      const ora = d.stampanti.find((x) => x.id === st.id);
      if (!prima || !ora) return st;
      return {
        ...st,
        tariffaOra: aggiorna(st.tariffaOra, prima.tariffaOra, ora.tariffaOra),
        minimo: aggiorna(st.minimo, prima.minimo, ora.minimo),
        riservaPct: aggiorna(st.riservaPct, prima.riservaPct, ora.riservaPct),
      };
    });
  }
  const k = <K extends keyof Parametri3d>(key: K) => n(r[key], d[key] as number);
  const kStorico = (key: "scontoQta1Pct" | "scontoQta2Pct" | "moltiplicatoreMateriali") =>
    aggiorna(k(key), vecchia?.[key], d[key]);
  const materiali = Array.isArray(r.materiali)
    ? r.materiali
        .filter((m) => m && typeof m === "object" && m.id)
        .map((m) => ({
          id: String(m.id),
          nome: String(m.nome ?? "Materiale"),
          stampanti: Array.isArray(m.stampanti) ? m.stampanti.map(String) : [],
          euroKg: n(m.euroKg),
          moltiplicatore: aggiorna(n(m.moltiplicatore, 1.5) || 1, vecchia?.materiali[String(m.id)],
            d.materiali.find((x) => x.id === String(m.id))?.moltiplicatore ?? (n(m.moltiplicatore, 1.5) || 1)),
          maggiorazioneOraPct: n(m.maggiorazioneOraPct),
          rischioExtraPct: n(m.rischioExtraPct),
        }))
    : d.materiali;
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
    versione: 3,
    stampanti: stampanti.length > 0 ? stampanti : d.stampanti,
    materiali,
    rilevati,
    manodoperaOra: k("manodoperaOra"),
    progettazioneOra: k("progettazioneOra"),
    moltiplicatoreMateriali: kStorico("moltiplicatoreMateriali"),
    soglia1Ore: k("soglia1Ore"),
    sconto1Pct: k("sconto1Pct"),
    soglia2Ore: k("soglia2Ore"),
    sconto2Pct: k("sconto2Pct"),
    qta1: k("qta1"),
    scontoQta1Pct: kStorico("scontoQta1Pct"),
    qta2: k("qta2"),
    scontoQta2Pct: kStorico("scontoQta2Pct"),
  };
};

export type Lavoro3d = {
  id: string;
  descrizione: string;
  stampanteId: string;
  /** id del materiale in listino; vuoto = "Altro" (moltiplicatore generale, nessuna maggiorazione) */
  materialeId?: string;
  /** grammi a pezzo, dal programma: servono se manca il costo */
  pesoGrammi?: number;
  /** materiale + corrente + usurabili a pezzo, come li dà il programma */
  costoProgramma: number;
  /** ore di stampa a pezzo */
  oreStampa: number;
  quantita: number;
  /** ore di preparazione file, una volta per lavoro */
  orePreparazione: number;
  /** ore di progettazione / modellazione 3D, una volta per lavoro */
  oreProgettazione?: number;
  /** ore di finitura a pezzo */
  oreFinitura: number;
};

export type Calcolo3d = {
  stampante: Stampante3d | null;
  materiale: Materiale3d | null;
  /** costo materiale a pezzo usato nel calcolo: dal programma, o peso × €/kg */
  costoBase: number;
  costoDaPeso: boolean;
  moltiplicatore: number;
  tariffaOra: number;
  riservaPct: number;
  materiali: number;
  oreMacchina: number;
  riserva: number;
  scontoQtaPct: number;
  stampaPezzo: number;
  finituraPezzo: number;
  preparazione: number;
  /** progettazione / modellazione 3D: voce a parte, una volta per lavoro */
  progettazione: number;
  /** stampa + progettazione */
  totaleLavoro: number;
  totaleCalcolato: number;
  minimo: number;
  /** true se il prezzo è stato alzato al minimo d'ordine */
  alMinimo: boolean;
  prezzo: number;
  prezzoPezzo: number;
  /** costo vivo (programma + manodopera) per confronto col prezzo */
  costoVivo: number;
};

/** Materiali del listino utilizzabili su una stampante. */
export const materialiPer = (stampanteId: string, p: Parametri3d): Materiale3d[] =>
  p.materiali.filter((m) => m.stampanti.length === 0 || m.stampanti.includes(stampanteId));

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
  const materiale = l.materialeId ? p.materiali.find((m) => m.id === l.materialeId) ?? null : null;
  const qta = Math.max(1, Math.floor(n(l.quantita, 1)));
  const tariffa = (stampante?.tariffaOra ?? 0) * (1 + (materiale?.maggiorazioneOraPct ?? 0) / 100);
  const dalProgramma = Math.max(0, n(l.costoProgramma));
  const daPeso = Math.max(0, n(l.pesoGrammi)) / 1000 * (materiale?.euroKg ?? 0);
  const costoDaPeso = dalProgramma <= 0 && daPeso > 0;
  const costoBase = costoDaPeso ? daPeso : dalProgramma;
  const moltiplicatore = materiale ? materiale.moltiplicatore : p.moltiplicatoreMateriali;
  const materiali = costoBase * moltiplicatore;
  const oreMacchina = costoOreMacchina(n(l.oreStampa), tariffa, p);
  const riservaPct = (stampante?.riservaPct ?? 0) + (materiale?.rischioExtraPct ?? 0);
  const riserva = (materiali + oreMacchina) * (riservaPct / 100);
  const scontoQtaPct = scontoQuantitaPct(qta, p);
  const stampaPezzo = (materiali + oreMacchina + riserva) * (1 - scontoQtaPct / 100);
  const finituraPezzo = Math.max(0, n(l.oreFinitura)) * p.manodoperaOra;
  const preparazione = Math.max(0, n(l.orePreparazione)) * p.manodoperaOra;
  const totaleCalcolato = (stampaPezzo + finituraPezzo) * qta + preparazione;
  const minimo = stampante?.minimo ?? 0;
  const alMinimo = totaleCalcolato < minimo;
  const prezzoPezzo = cent(Math.max(totaleCalcolato, minimo) / qta);
  const prezzo = cent(prezzoPezzo * qta);
  const costoVivo = costoBase * qta + finituraPezzo * qta + preparazione;
  const progettazione = cent(Math.max(0, n(l.oreProgettazione)) * p.progettazioneOra);
  const totaleLavoro = cent(prezzo + progettazione);
  return {
    stampante, materiale, costoBase, costoDaPeso, moltiplicatore, tariffaOra: tariffa, riservaPct, materiali, oreMacchina, riserva, scontoQtaPct, stampaPezzo,
    finituraPezzo, preparazione, progettazione, totaleLavoro, totaleCalcolato, minimo, alMinimo, prezzo, prezzoPezzo, costoVivo,
  };
};
