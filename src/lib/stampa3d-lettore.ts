/**
 * Lettore della Stampa 3D: dall'immagine di un pezzo (foto, render o schermata dello slicer) più
 * misure, stampante, materiale e colori, a peso e tempo di stampa.
 *
 * Il lettore è solo un INPUT: riempie «Peso a pezzo» e «Tempo di stampa» della riga. Costi, margini
 * e prezzo restano quelli di `stampa3d.ts`, che non sa nemmeno che il lettore esiste.
 *
 * La stima la fa Claude nella funzione `stampa3d-lettore`, coi profili di stampa delle due macchine
 * (gli stessi del progetto «Preventivi stampa 3D»). Qui sta quello che decide il codice e non il
 * modello: quale profilo vale per quale stampante, se il pezzo entra nel volume, se i numeri
 * tornati stanno in piedi. Niente letture né scritture in questo file.
 */

export type IdProfilo = "h3c" | "labz";

export type ProfiloLettore = {
  id: IdProfilo;
  nome: string;
  /** volume utile in mm */
  volumeMm: [number, number, number];
  /** riempimento del profilo standard, % */
  riempimentoPct: number;
  layerMm: number;
  /** può stampare più colori nello stesso pezzo */
  multicolore: boolean;
  /** grammi all'ora che la macchina deposita davvero: fuori da qui la stima è sospetta */
  grammiOra: [number, number];
  /** per il calcolo dal modello 3D: spessore delle pareti e delle chiusure (sopra e sotto), in mm */
  pareteMm: number;
  chiusuraMm: number;
  /** portata media effettiva in mm³ al secondo, tutto compreso (perimetri lenti, accelerazioni) */
  portataMm3s: number;
  /** secondi persi a ogni layer (cambio quota, spostamenti) */
  secLayer: number;
  /** quanta parte del vuoto sotto gli sbalzi diventa supporto; zero = il profilo non mette supporti */
  supporti: number;
};

/** I due profili del laboratorio. Il dettaglio (perimetri, velocità, portata) sta nella funzione, che scrive le istruzioni per Claude. */
export const PROFILI_LETTORE: Record<IdProfilo, ProfiloLettore> = {
  h3c: { id: "h3c", nome: "Bambu Lab H3C", volumeMm: [330, 320, 325], riempimentoPct: 15, layerMm: 0.2, multicolore: true, grammiOra: [3, 60], pareteMm: 0.87, chiusuraMm: 0.8, portataMm3s: 11, secLayer: 4, supporti: 0.05 },
  labz: { id: "labz", nome: "3DPRN LAB-Z", volumeMm: [850, 950, 990], riempimentoPct: 0, layerMm: 0.75, multicolore: false, grammiOra: [40, 220], pareteMm: 3, chiusuraMm: 1.9, portataMm3s: 39, secLayer: 3, supporti: 0 },
};

/** Il profilo di stampa di una stampante del listino; null se non è una delle due macchine conosciute. */
export function profiloPer(stampante: { id: string; nome: string } | null | undefined): ProfiloLettore | null {
  if (!stampante) return null;
  const t = `${stampante.id} ${stampante.nome}`.toLowerCase();
  if (/h3c|bambu/.test(t)) return PROFILI_LETTORE.h3c;
  if (/lab-?z|3dprn|grande/.test(t)) return PROFILI_LETTORE.labz;
  return null;
}

/** Vero se il pezzo entra nel volume, comunque lo si giri. Le misure a zero (non date) non contano. */
export function entraNelVolume(misureMm: number[], volumeMm: [number, number, number]): boolean {
  const p = misureMm.filter((x) => x > 0).sort((a, b) => b - a);
  const v = [...volumeMm].sort((a, b) => b - a);
  return p.every((x, i) => x <= v[i] + 1e-6);
}

/** Densità in g/cm³ dal nome del materiale; serve solo come tetto di controllo. */
export function densitaMateriale(nome: string): number {
  const n = nome.toLowerCase();
  if (/abs|asa/.test(n)) return 1.07;
  if (/petg|pet-g/.test(n)) return 1.27;
  if (/tpu|flessibil/.test(n)) return 1.21;
  if (/\bpc\b|policarbonato/.test(n)) return 1.2;
  if (/nylon|\bpa\b/.test(n)) return 1.14;
  return 1.24; // PLA e simili
}

/** Quanti colori dice il testo: «bianco», «nero e rosso», «blu, rosso, bianco», oppure un numero. */
export function contaColori(testo: string): number {
  const t = testo.trim();
  if (!t) return 1;
  const n = /^\d+$/.test(t) ? Number(t) : t.split(/\s*(?:,|;|\/|\+|\be\b|\bed\b)\s*/i).filter((x) => x.trim()).length;
  return Math.min(16, Math.max(1, n));
}

/**
 * Quanti colori ha il pezzo, dalla scelta della riga: monocolore = 1; multicolore = il numero scritto, almeno 2.
 * Le righe fatte prima della scelta (solo il testo dei colori) si leggono dal testo.
 */
export function numeroColori(riga: { multicolore?: boolean; numeroColori?: string | number; colori?: string }): number {
  if (riga.multicolore === undefined) return contaColori(riga.colori ?? "");
  if (!riga.multicolore) return 1;
  const n = Math.floor(Number(String(riga.numeroColori ?? "").replace(",", ".")));
  return Math.min(16, Math.max(2, Number.isFinite(n) ? n : 2));
}

/** Come si scrive il colore sul preventivo: «monocolore bianco», «multicolore (3 colori): bianco, rosso, nero». */
export function testoColore(riga: { multicolore?: boolean; numeroColori?: string | number; colori?: string }): string {
  const nomi = (riga.colori ?? "").trim();
  if (riga.multicolore === undefined) return nomi ? `colore ${nomi}` : "";
  if (!riga.multicolore) return nomi ? `monocolore ${nomi}` : "monocolore";
  return `multicolore (${numeroColori(riga)} colori)${nomi ? `: ${nomi}` : ""}`;
}

export type VociPeso = { pareti: number; baseChiusura: number; riempimento: number; supporti: number; spurgo: number };

export type Lettura = {
  /** che cosa ha visto nell'immagine */
  tipoImmagine: "foto" | "render" | "slicer" | "modello" | "altro";
  /** vero se peso e tempo sono CALCOLATI dal modello 3D (volume e superficie veri), non stimati da un'immagine */
  daModello?: boolean;
  /** vero se peso e tempo sono stati LETTI da una schermata dello slicer invece che stimati */
  daSlicer: boolean;
  /** misure del pezzo in mm come le ha ricavate */
  dimensioniMm: [number, number, number];
  /** quali misure ha dovuto stimare perché non date e non visibili */
  misureStimate: string[];
  voci: VociPeso;
  /** grammi a pezzo: sempre la somma delle voci */
  pesoGrammi: number;
  /** ore come le darebbe lo slicer, PRIMA del correttore tempo della stampante */
  oreSlicer: number;
  layer: number;
  cambiColore: number;
  /** ± % dichiarato sulla stima */
  incertezzaPct: number;
  ipotesi: string[];
  note: string[];
  quando: string;
  /** per quanti colori è stata fatta: se la scelta della riga cambia, la lettura non vale più */
  colori?: number;
  /** quanta parte dell'altezza ha più di un colore, in %: è lì che la macchina cambia testa a ogni layer */
  quotaMulticolore?: number;
  /** la quota scritta dall'utente quando è stata fatta la lettura (null = lasciata al lettore) */
  quotaChiesta?: number | null;
  /** il riempimento scritto dall'utente al momento della lettura; null = quello standard del profilo */
  riempimentoChiesto?: number | null;
};

/** Secondi persi a ogni cambio testa (o cambio colore) della stampante multicolore. */
export const SECONDI_CAMBIO = 9;

/**
 * I cambi testa di una stampa a più colori: si cambia solo nei layer dove c'è più di un colore,
 * e in ognuno di quelli una volta per ogni colore in più. Fanno parte del tempo di stampa.
 */
export function cambiTesta(layer: number, colori: number, quotaPct: number): number {
  if (colori <= 1) return 0;
  const quota = Math.min(100, Math.max(0, quotaPct)) / 100;
  return Math.round(Math.max(0, layer) * quota * (colori - 1));
}

/** La quota scritta nella riga: vuota = non detta (null), altrimenti fra 0 e 100. */
/**
 * Cambiando un lato, le altre due misure lo seguono in proporzione. `prima` sono le tre misure com'erano quando si è
 * cominciato a scrivere (non quelle a metà battitura, altrimenti gli arrotondamenti si sommano): così da 45 × 45 × 3,
 * scrivendo 90 nella prima, si ottiene 90 × 90 × 6. Torna null se non c'è niente da scalare.
 */
export function scalaMisure(prima: number[], lato: number, nuovo: number): [string, string, string] | null {
  if (!(nuovo > 0) || !(prima[lato] > 0)) return null;
  const k = nuovo / prima[lato];
  const testo = (v: number) => String(Math.round(v * (v < 10 ? 100 : 10)) / (v < 10 ? 100 : 10)).replace(".", ",");
  return [0, 1, 2].map((i) => (i === lato ? "" : prima[i] > 0 ? testo(prima[i] * k) : "")) as [string, string, string];
}

/** Tutto il pezzo ingrandito o ridotto di una percentuale (150 = una volta e mezza): le tre misure insieme. */
export function scalaTutte(misure: number[], pct: number): [string, string, string] | null {
  if (!(pct > 0) || pct === 100 || !misure.some((v) => v > 0)) return null;
  const testo = (v: number) => String(Math.round(v * (v < 10 ? 100 : 10)) / (v < 10 ? 100 : 10)).replace(".", ",");
  return [0, 1, 2].map((i) => (misure[i] > 0 ? testo(misure[i] * pct / 100) : "")) as [string, string, string];
}

/** Il riempimento come va scritto sul preventivo: quello scelto, o lo standard della stampante; vuoto se non si sa. */
export function testoRiempimento(testo: string | undefined, profilo: ProfiloLettore | null): string {
  const pct = riempimentoDa(testo) ?? profilo?.riempimentoPct ?? null;
  if (pct === null) return "";
  return pct === 0 ? "riempimento 0% (cavo)" : pct >= 100 ? "riempimento 100% (pieno)" : `riempimento ${String(pct).replace(".", ",")}%`;
}

/** Il riempimento scritto dall'utente, fra 0 e 100; vuoto o non leggibile = quello standard del profilo. */
export const riempimentoDa = (testo: string | undefined): number | null => quotaDa(testo);

export function quotaDa(testo: string | undefined): number | null {
  const t = (testo ?? "").trim();
  if (!t) return null;
  const n = Number(t.replace(",", ".").replace("%", ""));
  return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : null;
}

const num = (v: unknown): number => {
  const x = typeof v === "string" ? Number(v.replace(",", ".")) : Number(v);
  return Number.isFinite(x) && x > 0 ? x : 0;
};
const testi = (v: unknown, max = 8): string[] =>
  Array.isArray(v) ? v.map((x) => String(x ?? "").replace(/\s+/g, " ").trim().slice(0, 300)).filter(Boolean).slice(0, max) : [];
const r1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Rimette in forma quello che torna dalla funzione. Il peso totale NON si prende da quello che dice
 * il modello: è la somma delle voci, così la tabella e il totale non possono contraddirsi.
 * Torna null se non c'è abbastanza per riempire la riga (niente peso o niente tempo).
 */
export function normalizzaLettura(raw: unknown): Lettura | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const p = (r.peso && typeof r.peso === "object" ? r.peso : {}) as Record<string, unknown>;
  const voci: VociPeso = {
    pareti: r1(num(p.pareti_g)), baseChiusura: r1(num(p.base_chiusura_g)), riempimento: r1(num(p.riempimento_g)),
    supporti: r1(num(p.supporti_g)), spurgo: r1(num(p.spurgo_g)),
  };
  let pesoGrammi = r1(voci.pareti + voci.baseChiusura + voci.riempimento + voci.supporti + voci.spurgo);
  const daSlicer = r.da_slicer === true;
  // da una schermata dello slicer può arrivare solo il totale, senza le voci
  if (pesoGrammi <= 0 && num(p.totale_g) > 0) { pesoGrammi = r1(num(p.totale_g)); voci.pareti = pesoGrammi; }
  const oreSlicer = Math.round(num(r.ore_slicer) * 100) / 100;
  if (pesoGrammi <= 0 || oreSlicer <= 0) return null;
  const d = (r.dimensioni_mm && typeof r.dimensioni_mm === "object" ? r.dimensioni_mm : {}) as Record<string, unknown>;
  const tipo = String(r.tipo_immagine);
  return {
    tipoImmagine: tipo === "foto" || tipo === "render" || tipo === "slicer" ? tipo : "altro",
    daSlicer,
    dimensioniMm: [Math.round(num(d.x)), Math.round(num(d.y)), Math.round(num(d.z))],
    misureStimate: testi(r.misure_stimate, 3),
    voci, pesoGrammi, oreSlicer,
    layer: Math.round(num(r.layer)),
    cambiColore: Math.round(num(r.cambi_colore)),
    ...(num(r.quota_multicolore_pct) > 0 ? { quotaMulticolore: Math.min(100, Math.round(num(r.quota_multicolore_pct))) } : {}),
    incertezzaPct: Math.min(60, Math.max(daSlicer ? 2 : 10, Math.round(num(r.incertezza_pct)) || (daSlicer ? 5 : 25))),
    ipotesi: testi(r.ipotesi),
    note: testi(r.note),
    quando: new Date().toISOString(),
  };
}

/**
 * Controlli sui numeri tornati: avvisi per la persona, in italiano. Non correggono la lettura
 * (i numeri restano quelli, e la persona li può cambiare a mano): dicono quando non fidarsi.
 */
export function controllaLettura(l: Lettura, dati: { misureCm: number[]; materiale: string; colori: number }, profilo: ProfiloLettore): string[] {
  const avvisi: string[] = [];
  const mm = l.dimensioniMm;
  if (mm.some((x) => x > 0) && !entraNelVolume(mm, profilo.volumeMm)) {
    avvisi.push(`Il pezzo (${mm.join(" × ")} mm) non entra nella ${profilo.nome} (${profilo.volumeMm.join(" × ")} mm): va stampato in sezioni o sull'altra macchina. Peso e tempo qui sotto valgono per il pezzo intero.`);
  }
  // più pesante del blocco pieno che lo contiene: impossibile
  if (mm.every((x) => x > 0)) {
    const pieno = (mm[0] * mm[1] * mm[2]) / 1000 * densitaMateriale(dati.materiale);
    if (l.pesoGrammi > pieno * 1.05) avvisi.push(`Il peso letto (${l.pesoGrammi} g) supera quello di un blocco pieno delle stesse misure (${Math.round(pieno)} g): la lettura è sbagliata, non usarla.`);
  }
  // le misure lette contro quelle scritte dalla persona
  const date = dati.misureCm.map((x) => x * 10).filter((x) => x > 0).sort((a, b) => b - a);
  const lette = mm.filter((x) => x > 0).sort((a, b) => b - a);
  if (date.length === 3 && lette.length === 3 && date.some((x, i) => Math.abs(x - lette[i]) > x * 0.15 + 2)) {
    avvisi.push(`Le misure usate per la stima (${mm.join(" × ")} mm) non coincidono con quelle scritte nella riga: controlla quali sono giuste.`);
  }
  const gh = l.pesoGrammi / l.oreSlicer;
  if (!l.daSlicer && !l.daModello && (gh < profilo.grammiOra[0] || gh > profilo.grammiOra[1])) {
    avvisi.push(`Peso e tempo non vanno d'accordo: ${Math.round(gh)} g all'ora, mentre la ${profilo.nome} ne deposita fra ${profilo.grammiOra[0]} e ${profilo.grammiOra[1]}. Controlla col programma di stampa.`);
  }
  if (dati.colori > 1 && !profilo.multicolore) {
    avvisi.push(`La ${profilo.nome} stampa un colore solo: per ${dati.colori} colori serve l'altra macchina, oppure la verniciatura.`);
  }
  return avvisi;
}

/** Vero se la lettura è fisicamente impossibile (più pesante del blocco pieno): non va scritta nella riga. */
export function letturaImpossibile(l: Lettura, materiale: string): boolean {
  const mm = l.dimensioniMm;
  if (!mm.every((x) => x > 0)) return false;
  return l.pesoGrammi > (mm[0] * mm[1] * mm[2]) / 1000 * densitaMateriale(materiale) * 1.05;
}

/**
 * Completa le misure della riga con quelle ricavate dalla lettura: larghezza, profondità, altezza in cm.
 * Quelle scritte dalla persona non si toccano mai; si riempiono solo i campi vuoti.
 * Il modello dovrebbe rispondere nello stesso ordine (x larghezza, y profondità, z altezza), ma può
 * girare il pezzo: per questo ogni misura scritta si abbina prima all'asse letto che le somiglia
 * (lo stesso, se torna entro il 15%; altrimenti il più vicino) e agli altri campi vanno gli assi rimasti.
 * Torna null se non c'è niente da riempire.
 */
export function completaMisure(misureCm: number[], letteMm: [number, number, number]): [number, number, number] | null {
  const date = [0, 1, 2].map((i) => (misureCm[i] > 0 ? misureCm[i] : 0));
  if (date.every((x) => x > 0)) return null;
  const lette = letteMm.map((x) => (x > 0 ? x / 10 : 0));
  const liberi = new Set([0, 1, 2]);
  for (let i = 0; i < 3; i++) {
    if (!(date[i] > 0)) continue;
    const scarto = (j: number) => Math.abs(lette[j] - date[i]) / date[i];
    let scelto = liberi.has(i) && lette[i] > 0 && scarto(i) <= 0.15 ? i : -1;
    if (scelto < 0) for (const j of liberi) if (lette[j] > 0 && (scelto < 0 || scarto(j) < scarto(scelto))) scelto = j;
    if (scelto >= 0) liberi.delete(scelto);
  }
  const restanti = [...liberi];
  const esito = [...date] as [number, number, number];
  let riempito = false;
  for (let i = 0; i < 3; i++) {
    if (date[i] > 0) continue;
    // di preferenza lo stesso asse; se è già servito a un'altra misura, il primo rimasto
    const k = restanti.includes(i) ? restanti.indexOf(i) : 0;
    const asse = restanti.splice(k, 1)[0];
    const valore = asse === undefined ? 0 : Math.round(lette[asse] * 10) / 10;
    if (valore > 0) { esito[i] = valore; riempito = true; }
  }
  return riempito ? esito : null;
}

/** L'intervallo realistico attorno alla stima. */
export function intervallo(l: Lettura): { pesoMin: number; pesoMax: number; oreMin: number; oreMax: number } {
  const k = l.incertezzaPct / 100;
  return {
    pesoMin: Math.round(l.pesoGrammi * (1 - k)), pesoMax: Math.round(l.pesoGrammi * (1 + k)),
    oreMin: Math.round(l.oreSlicer * (1 - k) * 10) / 10, oreMax: Math.round(l.oreSlicer * (1 + k) * 10) / 10,
  };
}

/**
 * Peso e tempo dal modello 3D. Volume e superficie sono misurati; da lì:
 *   guscio      = superfici ripide × spessore delle pareti + superfici orizzontali × spessore delle chiusure (mai più del volume)
 *   riempimento = (volume − guscio) × percentuale
 *   supporti    = vuoto sotto gli sbalzi × quota del profilo
 *   tempo       = materiale depositato ÷ portata media + secondi per layer (+ cambi colore)
 * È un calcolo, non una lettura dello slicer: il peso torna entro un 10–15%, il tempo dipende dalla
 * portata media del profilo, che va tarata sulle stampe vere.
 */
export function stimaDaModello(
  m: { volume: number; area: number; ingombro: [number, number, number]; chiuso: boolean; sottoSbalzi: number; areaSbalzi: number; areaOrizzontale: number },
  scala: number,
  profilo: ProfiloLettore,
  dati: { materiale: string; colori: number; riempimentoPct: number | null; /** % dell'altezza con più colori; non detta = tutta */ quotaMulticolorePct?: number | null },
): Lettura | null {
  const volume = m.volume * scala ** 3, area = m.area * scala ** 2; // mm³, mm²
  if (!(volume > 0) || !(area > 0)) return null;
  const densita = densitaMateriale(dati.materiale) / 1000; // g/mm³
  const riempimento = Math.min(100, Math.max(0, dati.riempimentoPct ?? profilo.riempimentoPct));
  // pareti sulle superfici ripide, chiusure su quelle quasi orizzontali (sopra e sotto): la divisione è
  // misurata sul modello. Il 7% in meno tiene conto degli spigoli, dove pareti e chiusure si sovrappongono.
  const orizzontale = Math.min(area, Math.max(0, m.areaOrizzontale * scala ** 2));
  const guscio = Math.min(volume, ((area - orizzontale) * profilo.pareteMm + orizzontale * profilo.chiusuraMm) * 0.93);
  const interno = (volume - guscio) * riempimento / 100;
  const supporti = m.sottoSbalzi * scala ** 3 * profilo.supporti;
  const pezzo = guscio + interno + supporti;
  const multicolore = dati.colori > 1 && profilo.multicolore;
  // il modello non dice dove stanno i colori: lo dice l'utente (quanta altezza è a più colori); se non lo dice, tutta
  const quota = multicolore ? Math.min(100, Math.max(0, dati.quotaMulticolorePct ?? 100)) : 0;
  // lo spurgo c'è dove ci sono i cambi: il 10% del pezzo se è a più colori per tutta l'altezza
  const spurgo = multicolore ? pezzo * 0.1 * (quota / 100) : 0;
  const mm: [number, number, number] = [Math.round(m.ingombro[0] * scala), Math.round(m.ingombro[1] * scala), Math.round(m.ingombro[2] * scala)];
  const layer = Math.max(1, Math.ceil((m.ingombro[2] * scala) / profilo.layerMm));
  // i cambi testa si contano qui, dentro il tempo: layer a più colori × colori in più
  const cambi = multicolore ? cambiTesta(layer, dati.colori, quota) : 0;
  const secondi = (pezzo + spurgo) / profilo.portataMm3s + layer * profilo.secLayer + cambi * SECONDI_CAMBIO;
  const sbalzi = m.areaSbalzi > m.area * 0.03;
  const quotaGuscio = Math.round((guscio / volume) * 100);
  return {
    tipoImmagine: "modello", daSlicer: false, daModello: true,
    dimensioniMm: mm, misureStimate: [],
    voci: { pareti: r1(guscio * densita), baseChiusura: 0, riempimento: r1(interno * densita), supporti: r1(supporti * densita), spurgo: r1(spurgo * densita) },
    pesoGrammi: r1((pezzo + spurgo) * densita),
    oreSlicer: Math.max(0.01, Math.round((secondi / 3600) * 100) / 100),
    layer, cambiColore: cambi,
    incertezzaPct: m.chiuso ? 15 : 35,
    ipotesi: [
      `volume del modello ${Math.round(volume / 1000)} cm³, superficie ${Math.round(area / 100)} cm²`,
      `pareti ${String(profilo.pareteMm).replace(".", ",")} mm e chiusure ${String(profilo.chiusuraMm).replace(".", ",")} mm: il guscio è il ${quotaGuscio}% del volume`,
      `riempimento ${riempimento}%`,
      `portata media ${profilo.portataMm3s} mm³/s, layer ${String(profilo.layerMm).replace(".", ",")} mm`,
      ...(multicolore ? [`${dati.colori} colori su ${Math.round(quota)}% dell'altezza: ${cambi} cambi testa da ${SECONDI_CAMBIO} secondi, già nel tempo`] : []),
    ],
    note: [
      ...(m.chiuso ? [] : ["Il modello non è una superficie chiusa: il volume calcolato può essere sbagliato. Va riparato prima di stamparlo."]),
      ...(sbalzi && profilo.supporti === 0 ? ["Ci sono parti a sbalzo e il profilo di questa stampante non mette supporti: valuta come orientarlo o dividerlo."] : []),
      ...(sbalzi && profilo.supporti > 0 ? ["Ci sono parti a sbalzo: i supporti sono compresi nel peso, ma dipendono da come si orienta il pezzo."] : []),
    ],
    quando: new Date().toISOString(),
    colori: Math.max(1, dati.colori),
    riempimentoChiesto: dati.riempimentoPct ?? null,
    ...(multicolore ? { quotaMulticolore: quota, quotaChiesta: dati.quotaMulticolorePct ?? null } : {}),
  };
}

/**
 * Vero se la lettura è stata fatta con colori o riempimento diversi da quelli scelti ora: peso, tempo e prezzo vanno rifatti.
 * `riempimento` non passato = non si controlla (le letture vecchie non lo ricordano).
 */
export const letturaSuperata = (l: Lettura | null | undefined, colori: number, quotaChiesta: number | null = null, riempimento?: number | null): boolean =>
  !!l && (
    (l.colori !== undefined && (l.colori !== colori || (colori > 1 && l.quotaChiesta !== undefined && l.quotaChiesta !== quotaChiesta))) ||
    (riempimento !== undefined && l.riempimentoChiesto !== undefined && l.riempimentoChiesto !== riempimento)
  );

/** Che cosa manca per poter leggere; vuoto = si può. */
export function mancaPerLeggere(dati: { profilo: ProfiloLettore | null; materiale: string; misureCm: number[]; haImmagine: boolean }): string[] {
  const manca: string[] = [];
  if (!dati.profilo) manca.push("una stampante di cui conosco il profilo (Bambu Lab H3C o 3DPRN LAB-Z)");
  if (!dati.materiale.trim()) manca.push("il materiale");
  if (!dati.misureCm.some((x) => x > 0)) manca.push("almeno una misura del pezzo");
  if (!dati.haImmagine) manca.push("l'immagine");
  return manca;
}
