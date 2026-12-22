/**
 * Prezzi della stampa 3D (Progettazione › Stampa 3D).
 *
 * Il costo è quello reale della macchina, con i parametri del foglio di calcolo di laboratorio
 * (calcolo_prezzi_stampa_3d):
 *
 *   ore reali   = ore del programma × correttore tempo × (1 + maggiorazione tempo del materiale)
 *   costo job   = ( grammi/1000 × €/kg del materiale
 *                 + ore reali × consumo kW × €/kWh
 *                 + ore reali × ammortamento €/h ) × quantità
 *                 + attrezzaggio €/job
 *   costo       = costo job ÷ (1 − incidenza fallimenti % della stampante e del materiale)
 *   stampa      = costo × (1 + margine % della stampante) − sconto quantità
 *
 * Al prezzo della stampa si aggiungono preparazione file (una volta) e finitura (a pezzo) alla
 * tariffa di manodopera; il totale non scende sotto il minimo d'ordine della stampante.
 * La progettazione/modellazione 3D è a parte: una volta per lavoro, fuori da minimo e sconti,
 * voce separata sul preventivo. Il risultato è già prezzo di vendita: nel riepilogo passa come
 * "Vendite", senza margine sopra.
 */

export type Stampante3d = {
  id: string;
  nome: string;
  /** il tempo reale è più lungo di quello stimato dal programma (es. 1,12 = +12%) */
  correttoreTempo: number;
  /** consumo medio di corrente in kW */
  consumoKw: number;
  /** € di ammortamento e manutenzione per ora di stampa */
  ammortamentoOra: number;
  /** € fissi per ogni lavoro (pulizia piatto, carico materiale, avvio) */
  attrezzaggioJob: number;
  /** % di stampe da rifare */
  fallimentiPct: number;
  /** % di margine sul costo */
  marginePct: number;
  /** € minimo per lavoro */
  minimo: number;
};

/** Listino materiali: ogni materiale vale per una o più stampanti. */
export type Materiale3d = {
  id: string;
  nome: string;
  /** id delle stampanti su cui si usa */
  stampanti: string[];
  /** € al kg, prezzo d'acquisto */
  euroKg: number;
  /** % di tempo in più: materiali da stampare più piano */
  maggiorazioneTempoPct: number;
  /** % di fallimenti in più, sommata a quella della stampante */
  fallimentiExtraPct: number;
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
  /** 4 = calcolo sul costo reale della macchina (foglio di laboratorio, 11/12/2026) */
  versione: number;
  stampanti: Stampante3d[];
  materiali: Materiale3d[];
  /** prezzi della concorrenza: base del confronto fatto dall'AI */
  rilevati: PrezzoRilevato[];
  /** € per kWh */
  costoKwh: number;
  /** €/ora di manodopera (preparazione file e finitura) */
  manodoperaOra: number;
  /** €/ora di progettazione / modellazione 3D */
  progettazioneOra: number;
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
  { id: "pla", nome: "PLA", stampanti: B, euroKg: 20, maggiorazioneTempoPct: 0, fallimentiExtraPct: 0 },
  { id: "petg", nome: "PETG", stampanti: B, euroKg: 22, maggiorazioneTempoPct: 10, fallimentiExtraPct: 3 },
  { id: "abs-asa", nome: "ABS / ASA", stampanti: B, euroKg: 25, maggiorazioneTempoPct: 20, fallimentiExtraPct: 5 },
  { id: "tpu", nome: "TPU (flessibile)", stampanti: B, euroKg: 35, maggiorazioneTempoPct: 30, fallimentiExtraPct: 5 },
  { id: "cf", nome: "PLA/PETG caricato carbonio", stampanti: B, euroKg: 45, maggiorazioneTempoPct: 15, fallimentiExtraPct: 5 },
  { id: "pla-pellet", nome: "PLA pellet", stampanti: G, euroKg: 6, maggiorazioneTempoPct: 0, fallimentiExtraPct: 0 },
  { id: "petg-pellet", nome: "PETG pellet", stampanti: G, euroKg: 6, maggiorazioneTempoPct: 10, fallimentiExtraPct: 3 },
  { id: "abs-pellet", nome: "ABS / ASA pellet", stampanti: G, euroKg: 5, maggiorazioneTempoPct: 20, fallimentiExtraPct: 5 },
];

/** Grande formato: valori del foglio di laboratorio. Bambu: valori indicativi da verificare. */
export const STAMPANTI_3D_DEFAULT: Stampante3d[] = [
  { id: "bambu", nome: "Bambu Lab 30×30×30", correttoreTempo: 1.05, consumoKw: 0.15, ammortamentoOra: 0.35, attrezzaggioJob: 1, fallimentiPct: 5, marginePct: 30, minimo: 20 },
  { id: "grande", nome: "Grande formato 100×100×100", correttoreTempo: 1.12, consumoKw: 0.7, ammortamentoOra: 0.5, attrezzaggioJob: 2, fallimentiPct: 10, marginePct: 30, minimo: 100 },
];

export const PARAMETRI_3D_DEFAULT: Parametri3d = {
  versione: 4,
  stampanti: STAMPANTI_3D_DEFAULT,
  materiali: MATERIALI_3D_DEFAULT,
  rilevati: [],
  costoKwh: 0.45,
  manodoperaOra: 35,
  progettazioneOra: 40,
  qta1: 10,
  scontoQta1Pct: 10,
  qta2: 50,
  scontoQta2Pct: 25,
};

const n = (v: unknown, fallback = 0): number => {
  const x = typeof v === "string" ? Number(v.replace(",", ".")) : Number(v);
  return Number.isFinite(x) ? x : fallback;
};

/** Legge i parametri salvati completando quelli mancanti con i valori di partenza.
 *  Dalle versioni precedenti (tariffa oraria, moltiplicatori) si tengono nomi, materiali con i
 *  loro €/kg, prezzi rilevati e tariffe di manodopera; i campi del costo reale e i minimi
 *  prendono i valori di partenza. */
export const idrataParametri3d = (raw: unknown): Parametri3d => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const d = PARAMETRI_3D_DEFAULT;
  const versione = Math.floor(n(r.versione, 1)) || 1;
  const k = (key: keyof Parametri3d) => n(r[key], d[key] as number);

  const stampanti: Stampante3d[] = Array.isArray(r.stampanti) && r.stampanti.length > 0
    ? r.stampanti
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .filter((s: any) => s && typeof s === "object" && s.id)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .map((s: any) => {
          const base = d.stampanti.find((x) => x.id === String(s.id)) ?? d.stampanti[0];
          const v = (key: keyof Stampante3d) => n(s[key], base[key] as number);
          return {
            id: String(s.id),
            nome: String(s.nome ?? base.nome),
            correttoreTempo: v("correttoreTempo") || 1,
            consumoKw: v("consumoKw"),
            ammortamentoOra: v("ammortamentoOra"),
            attrezzaggioJob: v("attrezzaggioJob"),
            fallimentiPct: v("fallimentiPct"),
            marginePct: v("marginePct"),
            // prima della versione 4 i minimi erano pensati per le tariffe orarie: ripartono dai nuovi
            minimo: versione < 4 ? base.minimo : v("minimo"),
          };
        })
    : d.stampanti;

  const materiali: Materiale3d[] = Array.isArray(r.materiali)
    ? r.materiali
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .filter((m: any) => m && typeof m === "object" && m.id)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .map((m: any) => ({
          id: String(m.id),
          nome: String(m.nome ?? "Materiale"),
          stampanti: Array.isArray(m.stampanti) ? m.stampanti.map(String) : [],
          euroKg: n(m.euroKg),
          maggiorazioneTempoPct: n(m.maggiorazioneTempoPct ?? m.maggiorazioneOraPct),
          fallimentiExtraPct: n(m.fallimentiExtraPct ?? m.rischioExtraPct),
        }))
    : d.materiali;

  const rilevati: PrezzoRilevato[] = Array.isArray(r.rilevati)
    ? r.rilevati
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .filter((x: any) => x && typeof x === "object" && x.id)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .map((x: any) => ({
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
    versione: 4,
    stampanti: stampanti.length > 0 ? stampanti : d.stampanti,
    materiali,
    rilevati,
    costoKwh: k("costoKwh"),
    manodoperaOra: k("manodoperaOra"),
    progettazioneOra: k("progettazioneOra"),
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
  /** id del materiale in listino; vuoto = "Altro" (nessuna maggiorazione) */
  materialeId?: string;
  /** grammi a pezzo, dal programma */
  pesoGrammi?: number;
  /** solo righe vecchie: costo materiale a pezzo scritto a mano, usato se manca il peso */
  costoProgramma: number;
  /** ore di stampa a pezzo, come le stima il programma */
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
  quantita: number;
  /** ore reali per tutto il lavoro (programma × correttore × maggiorazione del materiale × quantità) */
  oreReali: number;
  /** costo del materiale per tutto il lavoro */
  materialeCosto: number;
  /** true se il materiale viene dal costo scritto a mano (righe vecchie senza peso) */
  materialeDaCosto: boolean;
  energia: number;
  ammortamento: number;
  attrezzaggio: number;
  fallimentiPct: number;
  /** quanto aggiunge l'incidenza dei fallimenti */
  fallimenti: number;
  /** costo reale della stampa (fallimenti compresi) */
  costoStampa: number;
  marginePct: number;
  margine: number;
  scontoQtaPct: number;
  sconto: number;
  /** prezzo della stampa per tutto il lavoro, dopo lo sconto */
  stampa: number;
  finitura: number;
  preparazione: number;
  totaleCalcolato: number;
  minimo: number;
  /** true se il prezzo è stato alzato al minimo d'ordine */
  alMinimo: boolean;
  prezzo: number;
  prezzoPezzo: number;
  /** guadagno sulla stampa (margine − sconto, + quanto aggiunto dal minimo) */
  guadagnoStampa: number;
  /** progettazione / modellazione 3D: voce a parte, una volta per lavoro */
  progettazione: number;
  /** stampa + progettazione */
  totaleLavoro: number;
};

/** Materiali del listino utilizzabili su una stampante. */
export const materialiPer = (stampanteId: string, p: Parametri3d): Materiale3d[] =>
  p.materiali.filter((m) => m.stampanti.length === 0 || m.stampanti.includes(stampanteId));

export const scontoQuantitaPct = (qta: number, p: Parametri3d): number => {
  const [alta, bassa] = p.qta2 >= p.qta1
    ? [{ q: p.qta2, s: p.scontoQta2Pct }, { q: p.qta1, s: p.scontoQta1Pct }]
    : [{ q: p.qta1, s: p.scontoQta1Pct }, { q: p.qta2, s: p.scontoQta2Pct }];
  if (alta.q > 0 && qta >= alta.q) return alta.s;
  if (bassa.q > 0 && qta >= bassa.q) return bassa.s;
  return 0;
};

const cent = (v: number) => Math.round(v * 100) / 100;

/**
 * Il prezzo di una riga. `quotaMinimo` è la parte del minimo d'ordine che tocca a questa riga quando il minimo
 * si guarda su tutta la lavorazione (vedi `calcolaLavori3d`); non passata = la riga è da sola e il minimo è tutto suo.
 */
export const calcolaLavoro3d = (l: Lavoro3d, p: Parametri3d, quotaMinimo?: number): Calcolo3d => {
  const stampante = p.stampanti.find((s) => s.id === l.stampanteId) ?? null;
  const materiale = l.materialeId ? p.materiali.find((m) => m.id === l.materialeId) ?? null : null;
  const qta = Math.max(1, Math.floor(n(l.quantita, 1)));

  const oreReali = Math.max(0, n(l.oreStampa)) * (stampante?.correttoreTempo ?? 1)
    * (1 + (materiale?.maggiorazioneTempoPct ?? 0) / 100) * qta;
  const daPeso = Math.max(0, n(l.pesoGrammi)) / 1000 * (materiale?.euroKg ?? 0);
  const materialeDaCosto = daPeso <= 0 && n(l.costoProgramma) > 0;
  const materialeCosto = (materialeDaCosto ? Math.max(0, n(l.costoProgramma)) : daPeso) * qta;
  const energia = oreReali * (stampante?.consumoKw ?? 0) * p.costoKwh;
  const ammortamento = oreReali * (stampante?.ammortamentoOra ?? 0);
  const haStampa = oreReali > 0 || materialeCosto > 0;
  const attrezzaggio = haStampa ? stampante?.attrezzaggioJob ?? 0 : 0;
  const costoDiretto = materialeCosto + energia + ammortamento + attrezzaggio;
  const fallimentiPct = Math.min(90, Math.max(0, (stampante?.fallimentiPct ?? 0) + (materiale?.fallimentiExtraPct ?? 0)));
  const costoStampa = costoDiretto / (1 - fallimentiPct / 100);
  const fallimenti = costoStampa - costoDiretto;
  const marginePct = stampante?.marginePct ?? 0;
  const margine = costoStampa * marginePct / 100;
  const scontoQtaPct = scontoQuantitaPct(qta, p);
  const sconto = (costoStampa + margine) * scontoQtaPct / 100;
  const stampa = costoStampa + margine - sconto;

  const finitura = Math.max(0, n(l.oreFinitura)) * p.manodoperaOra * qta;
  const preparazione = haStampa ? Math.max(0, n(l.orePreparazione)) * p.manodoperaOra : 0;
  const totaleCalcolato = stampa + finitura + preparazione;
  const minimo = haStampa ? stampante?.minimo ?? 0 : 0;
  const soglia = quotaMinimo ?? minimo;
  const alMinimo = haStampa && totaleCalcolato < soglia - 0.0005;
  // al minimo si arrotonda il pezzo per eccesso: con più pezzi il totale non deve finire un centesimo sotto
  const prezzoPezzo = !haStampa ? 0 : alMinimo ? Math.ceil(soglia / qta * 100 - 0.0001) / 100 : cent(totaleCalcolato / qta);
  const prezzo = cent(prezzoPezzo * qta);
  const guadagnoStampa = margine - sconto + Math.max(0, prezzo - totaleCalcolato);
  const progettazione = cent(Math.max(0, n(l.oreProgettazione)) * p.progettazioneOra);
  const totaleLavoro = cent(prezzo + progettazione);
  return {
    stampante, materiale, quantita: qta, oreReali, materialeCosto, materialeDaCosto, energia, ammortamento,
    attrezzaggio, fallimentiPct, fallimenti, costoStampa, marginePct, margine, scontoQtaPct, sconto, stampa,
    finitura, preparazione, totaleCalcolato, minimo, alMinimo, prezzo, prezzoPezzo, guadagnoStampa,
    progettazione, totaleLavoro,
  };
};

/**
 * Il prezzo di tutte le righe di una lavorazione. Il minimo d'ordine vale per TUTTI i pezzi insieme, non riga per riga:
 * si sommano le righe stampate sulla stessa stampante e, solo se la somma resta sotto il suo minimo, la differenza
 * si spartisce fra quelle righe in proporzione al loro prezzo. Progettazione sempre a parte.
 */
export const calcolaLavori3d = (lavori: Lavoro3d[], p: Parametri3d): Calcolo3d[] => {
  const soli = lavori.map((l) => calcolaLavoro3d(l, p, 0));
  const somme = new Map<string, number>();
  soli.forEach((c) => { if (c.stampante && c.totaleCalcolato > 0) somme.set(c.stampante.id, (somme.get(c.stampante.id) ?? 0) + c.totaleCalcolato); });
  return lavori.map((l, i) => {
    const c = soli[i];
    const somma = c.stampante ? somme.get(c.stampante.id) ?? 0 : 0;
    if (!c.stampante || c.totaleCalcolato <= 0 || somma >= c.minimo) return c;
    return calcolaLavoro3d(l, p, c.minimo * c.totaleCalcolato / somma);
  });
};
