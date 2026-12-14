/**
 * Calcolo delle pavimentazioni: quanto materiale serve per coprire una superficie.
 *
 * Nello stesso listino convivono due modi di vendere:
 *  - a rotolo: pezza di larghezza fissa, si taglia a misura e si affiancano le strisce (come il tappeto danza);
 *  - a pannello: lastre di misura fissa, si contano i pezzi.
 * Con gli accessori: nastro sulle giunzioni e sul perimetro, collante a consumo, profili sul perimetro.
 *
 * Qui dentro non si tocca niente che non sia aritmetica: nessuna lettura, nessuna scrittura.
 * Le misure sono in metri, i prezzi in euro.
 */

/** Un articolo del listino pavimentazioni. */
export type ArticoloPavimento =
  | {
      id: string;
      nome: string;
      tipo: "rotolo";
      /** Larghezza della pezza, in metri. */
      larghezza: number;
      /** Lunghezza della pezza intera, in metri. 0 = si taglia al metro, senza pezza intera. */
      lunghezzaPezza: number;
      /** Altre lunghezze di pezza disponibili per lo stesso articolo. */
      altreLunghezze?: number[];
      prezzoMq: number;
      spessoreMm?: number;
      colori?: string[];
      nota?: string;
    }
  | {
      id: string;
      nome: string;
      tipo: "pannello";
      /** Misure del pannello, in metri. */
      larghezza: number;
      lunghezza: number;
      prezzoPannello: number;
      spessoreMm?: number;
      colori?: string[];
      nota?: string;
    };

/** La superficie da coprire: un rettangolo per volta, se ne possono sommare più d'uno. */
export type Area = { id: string; nome?: string; larghezza: number; lunghezza: number };

export type VersoStrisce = "lunghezza" | "larghezza";

const arrotonda = (n: number, decimali = 2) => Math.round(n * 10 ** decimali) / 10 ** decimali;
/** I pezzi si comprano interi: mezza striscia non esiste. Tolleranza per gli errori dei decimali. */
const suPerGiu = (n: number) => Math.ceil(n - 1e-9);

export const areaDi = (a: Area) => Math.max(0, a.larghezza) * Math.max(0, a.lunghezza);
export const perimetroDi = (a: Area) => 2 * (Math.max(0, a.larghezza) + Math.max(0, a.lunghezza));
export const areaTotale = (aree: Area[]) => arrotonda(aree.reduce((s, a) => s + areaDi(a), 0), 3);
export const perimetroTotale = (aree: Area[]) => arrotonda(aree.reduce((s, a) => s + perimetroDi(a), 0), 3);

export type PosaRotolo = {
  tipo: "rotolo";
  verso: VersoStrisce;
  /** Quante strisce affiancate servono. */
  strisce: number;
  /** Quanto è lunga ogni striscia, in metri. */
  lunghezzaStriscia: number;
  /** Metri lineari di pezza da comprare (strisce × lunghezza). */
  metriLineari: number;
  /** Metri quadri comprati (metri lineari × larghezza pezza). */
  mqComprati: number;
  mqUtili: number;
  /** Quanto si butta, in metri quadri e in percentuale sul comprato. */
  sfridoMq: number;
  sfridoPct: number;
  /** Metri di giunzione fra una striscia e l'altra. */
  metriGiunzioni: number;
  prezzo: number;
};

export type PosaPannelli = {
  tipo: "pannello";
  verso: VersoStrisce;
  /** Pannelli per il lato largo e per il lato lungo, e il totale. */
  perLarghezza: number;
  perLunghezza: number;
  pannelli: number;
  mqComprati: number;
  mqUtili: number;
  sfridoMq: number;
  sfridoPct: number;
  metriGiunzioni: number;
  prezzo: number;
};

export type Posa = PosaRotolo | PosaPannelli;

/**
 * Come coprire UN rettangolo con un articolo a rotolo, affiancando le strisce in un verso.
 * «lunghezza» = strisce per il lungo (si affiancano sul lato corto), «larghezza» = per il largo.
 */
export function posaRotolo(area: Area, art: Extract<ArticoloPavimento, { tipo: "rotolo" }>, verso: VersoStrisce): PosaRotolo {
  const l = Math.max(0, area.larghezza);
  const h = Math.max(0, area.lunghezza);
  const largPezza = Math.max(0, art.larghezza);
  if (!l || !h || !largPezza) {
    return { tipo: "rotolo", verso, strisce: 0, lunghezzaStriscia: 0, metriLineari: 0, mqComprati: 0, mqUtili: 0, sfridoMq: 0, sfridoPct: 0, metriGiunzioni: 0, prezzo: 0 };
  }
  // da coprire per il largo (quante strisce) e per il lungo (quanto è lunga ognuna)
  const daCoprire = verso === "lunghezza" ? l : h;
  const lunghezzaStriscia = verso === "lunghezza" ? h : l;
  const strisce = suPerGiu(daCoprire / largPezza);
  const metriLineari = arrotonda(strisce * lunghezzaStriscia, 3);
  const mqComprati = arrotonda(metriLineari * largPezza, 3);
  const mqUtili = arrotonda(l * h, 3);
  const sfridoMq = arrotonda(Math.max(0, mqComprati - mqUtili), 3);
  return {
    tipo: "rotolo", verso, strisce, lunghezzaStriscia: arrotonda(lunghezzaStriscia, 3), metriLineari, mqComprati, mqUtili, sfridoMq,
    sfridoPct: mqComprati > 0 ? arrotonda((sfridoMq / mqComprati) * 100, 1) : 0,
    // fra N strisce ci sono N-1 giunzioni
    metriGiunzioni: arrotonda(Math.max(0, strisce - 1) * lunghezzaStriscia, 3),
    prezzo: arrotonda(mqComprati * Math.max(0, art.prezzoMq), 2),
  };
}

/** Come coprire UN rettangolo con i pannelli, messi per il verso dato. */
export function posaPannelli(area: Area, art: Extract<ArticoloPavimento, { tipo: "pannello" }>, verso: VersoStrisce): PosaPannelli {
  const l = Math.max(0, area.larghezza);
  const h = Math.max(0, area.lunghezza);
  // «lunghezza» = pannello dritto, «larghezza» = pannello girato di 90°
  const pw = verso === "lunghezza" ? Math.max(0, art.larghezza) : Math.max(0, art.lunghezza);
  const ph = verso === "lunghezza" ? Math.max(0, art.lunghezza) : Math.max(0, art.larghezza);
  if (!l || !h || !pw || !ph) {
    return { tipo: "pannello", verso, perLarghezza: 0, perLunghezza: 0, pannelli: 0, mqComprati: 0, mqUtili: 0, sfridoMq: 0, sfridoPct: 0, metriGiunzioni: 0, prezzo: 0 };
  }
  const perLarghezza = suPerGiu(l / pw);
  const perLunghezza = suPerGiu(h / ph);
  const pannelli = perLarghezza * perLunghezza;
  const mqComprati = arrotonda(pannelli * pw * ph, 3);
  const mqUtili = arrotonda(l * h, 3);
  const sfridoMq = arrotonda(Math.max(0, mqComprati - mqUtili), 3);
  return {
    tipo: "pannello", verso, perLarghezza, perLunghezza, pannelli, mqComprati, mqUtili, sfridoMq,
    sfridoPct: mqComprati > 0 ? arrotonda((sfridoMq / mqComprati) * 100, 1) : 0,
    // giunzioni fra le file di pannelli, nei due versi
    metriGiunzioni: arrotonda(Math.max(0, perLarghezza - 1) * h + Math.max(0, perLunghezza - 1) * l, 3),
    prezzo: arrotonda(pannelli * Math.max(0, art.prezzoPannello), 2),
  };
}

/** Le due pose possibili di un articolo su un rettangolo, dalla più conveniente in giù. */
export function poseDi(area: Area, art: ArticoloPavimento): Posa[] {
  const due: Posa[] = art.tipo === "rotolo"
    ? [posaRotolo(area, art, "lunghezza"), posaRotolo(area, art, "larghezza")]
    : [posaPannelli(area, art, "lunghezza"), posaPannelli(area, art, "larghezza")];
  // conta il prezzo; a parità di prezzo si tiene quella che butta meno
  return due.filter((p) => p.mqComprati > 0).sort((a, b) => a.prezzo - b.prezzo || a.sfridoMq - b.sfridoMq);
}

/** La posa più conveniente, o null se non si può calcolare. */
export const posaMigliore = (area: Area, art: ArticoloPavimento): Posa | null => poseDi(area, art)[0] ?? null;

/**
 * Quante pezze intere servono per i metri lineari calcolati, scegliendo la lunghezza
 * che fa buttare meno. Serve solo agli articoli a rotolo venduti a pezza intera.
 */
export function pezzeIntere(metriLineari: number, art: Extract<ArticoloPavimento, { tipo: "rotolo" }>): { lunghezza: number; pezze: number; metriAvanzo: number } | null {
  const lunghezze = [art.lunghezzaPezza, ...(art.altreLunghezze ?? [])].filter((x) => x > 0);
  if (metriLineari <= 0 || lunghezze.length === 0) return null;
  let scelta: { lunghezza: number; pezze: number; metriAvanzo: number } | null = null;
  for (const lunghezza of lunghezze) {
    const pezze = suPerGiu(metriLineari / lunghezza);
    const metriAvanzo = arrotonda(pezze * lunghezza - metriLineari, 3);
    if (!scelta || metriAvanzo < scelta.metriAvanzo || (metriAvanzo === scelta.metriAvanzo && lunghezza > scelta.lunghezza)) {
      scelta = { lunghezza, pezze, metriAvanzo };
    }
  }
  return scelta;
}

/** Gli accessori: quanto nastro, quanto collante, quanti profili. */
export type RegoleAccessori = {
  /** Nastro sulle giunzioni, sul perimetro, o tutti e due. */
  nastro?: { giunzioni: boolean; perimetro: boolean; metriPerRotolo?: number };
  /** Collante o fondo: quanto se ne consuma per metro quadro, e quanto ne contiene una confezione. */
  collante?: { consumoPerMq: number; perConfezione?: number; unita?: string };
  /** Profili o battiscopa sul perimetro: lunghezza di una barra. */
  profili?: { lunghezzaBarra: number };
};

export type Accessori = {
  nastroMetri: number;
  nastroRotoli: number | null;
  collanteQuantita: number;
  collanteConfezioni: number | null;
  collanteUnita: string;
  profiliMetri: number;
  profiliBarre: number | null;
};

export function accessoriPer(
  { metriGiunzioni, perimetro, mqUtili }: { metriGiunzioni: number; perimetro: number; mqUtili: number },
  regole: RegoleAccessori,
): Accessori {
  const nastroMetri = regole.nastro
    ? arrotonda((regole.nastro.giunzioni ? Math.max(0, metriGiunzioni) : 0) + (regole.nastro.perimetro ? Math.max(0, perimetro) : 0), 2)
    : 0;
  const perRotolo = regole.nastro?.metriPerRotolo ?? 0;
  const collanteQuantita = regole.collante ? arrotonda(Math.max(0, mqUtili) * Math.max(0, regole.collante.consumoPerMq), 2) : 0;
  const perConfezione = regole.collante?.perConfezione ?? 0;
  const profiliMetri = regole.profili ? arrotonda(Math.max(0, perimetro), 2) : 0;
  const barra = regole.profili?.lunghezzaBarra ?? 0;
  return {
    nastroMetri,
    nastroRotoli: perRotolo > 0 && nastroMetri > 0 ? suPerGiu(nastroMetri / perRotolo) : null,
    collanteQuantita,
    collanteConfezioni: perConfezione > 0 && collanteQuantita > 0 ? suPerGiu(collanteQuantita / perConfezione) : null,
    collanteUnita: regole.collante?.unita ?? "kg",
    profiliMetri,
    profiliBarre: barra > 0 && profiliMetri > 0 ? suPerGiu(profiliMetri / barra) : null,
  };
}

/** Il conto completo: la posa di ogni area con lo stesso articolo, più gli accessori. */
export type Preventivo = {
  pose: { area: Area; posa: Posa }[];
  mqUtili: number;
  mqComprati: number;
  sfridoMq: number;
  sfridoPct: number;
  metriGiunzioni: number;
  perimetro: number;
  /** Solo per gli articoli a rotolo venduti a pezza intera. */
  pezze: { lunghezza: number; pezze: number; metriAvanzo: number } | null;
  pannelli: number;
  metriLineari: number;
  prezzoMateriale: number;
  accessori: Accessori;
};

export function calcolaPavimentazione(aree: Area[], art: ArticoloPavimento, regole: RegoleAccessori = {}): Preventivo {
  const valide = aree.filter((a) => areaDi(a) > 0);
  const pose = valide.map((area) => ({ area, posa: posaMigliore(area, art) })).filter((x): x is { area: Area; posa: Posa } => x.posa != null);
  const somma = (f: (p: Posa) => number) => arrotonda(pose.reduce((s, x) => s + f(x.posa), 0), 3);
  const mqComprati = somma((p) => p.mqComprati);
  const mqUtili = somma((p) => p.mqUtili);
  const sfridoMq = arrotonda(Math.max(0, mqComprati - mqUtili), 3);
  const metriGiunzioni = somma((p) => p.metriGiunzioni);
  const perimetro = perimetroTotale(valide);
  const metriLineari = somma((p) => (p.tipo === "rotolo" ? p.metriLineari : 0));
  return {
    pose, mqUtili, mqComprati, sfridoMq,
    sfridoPct: mqComprati > 0 ? arrotonda((sfridoMq / mqComprati) * 100, 1) : 0,
    metriGiunzioni, perimetro,
    pezze: art.tipo === "rotolo" ? pezzeIntere(metriLineari, art) : null,
    pannelli: pose.reduce((s, x) => s + (x.posa.tipo === "pannello" ? x.posa.pannelli : 0), 0),
    metriLineari,
    prezzoMateriale: arrotonda(pose.reduce((s, x) => s + x.posa.prezzo, 0), 2),
    accessori: accessoriPer({ metriGiunzioni, perimetro, mqUtili }, regole),
  };
}

/* ====== Dal listino del Gestionale (gli articoli portati da Mexal) ====== */

/** Quel poco che serve qui di un articolo e di una sua variante del Gestionale. */
export type ArticoloMagazzino = { nome: string; codice: string; um: "m" | "m2" | "pz"; categoria?: string };
export type VarianteMagazzino = {
  codice: string;
  colore?: string | null;
  spessore_mm?: number | null;
  altezza_cm?: number | null;
  formato_larghezza_mm?: number | null;
  formato_altezza_mm?: number | null;
  prezzo_um?: number | null;
};

/**
 * Trasforma una variante del magazzino in un articolo del listino pavimentazioni.
 *
 * Il tipo lo dicono le misure: se la variante ha un formato (larghezza × altezza) è un pannello,
 * altrimenti è un rotolo alto quanto dice l'altezza. Il prezzo si converte solo quando il conto è
 * sicuro: al m² se il magazzino lo tiene al m², oppure dal metro lineare quando si conosce l'altezza.
 * Se non si può convertire il prezzo resta a zero — meglio un campo da riempire che un numero inventato.
 */
export function daMagazzino(art: ArticoloMagazzino, v: VarianteMagazzino, id: string): ArticoloPavimento {
  const prezzo = Number(v.prezzo_um ?? 0) || 0;
  const nome = [art.nome.trim(), v.colore?.trim()].filter(Boolean).join(" · ") || art.codice;
  const comune = {
    id,
    nome,
    spessoreMm: v.spessore_mm != null && v.spessore_mm > 0 ? Number(v.spessore_mm) : undefined,
    colori: v.colore?.trim() ? [v.colore.trim()] : [],
    nota: `Magazzino ${art.codice}/${v.codice}`,
  };
  const largMm = Number(v.formato_larghezza_mm ?? 0);
  const altMm = Number(v.formato_altezza_mm ?? 0);
  if (largMm > 0 && altMm > 0) {
    return {
      ...comune, tipo: "pannello",
      larghezza: arrotonda(largMm / 1000, 3),
      lunghezza: arrotonda(altMm / 1000, 3),
      // il pannello si vende a pezzo: ogni altra unità di misura non si converte da sola
      prezzoPannello: art.um === "pz" ? prezzo : 0,
    };
  }
  const larghezza = arrotonda(Number(v.altezza_cm ?? 0) / 100, 3);
  const prezzoMq = art.um === "m2" ? prezzo : art.um === "m" && larghezza > 0 ? arrotonda(prezzo / larghezza, 4) : 0;
  return { ...comune, tipo: "rotolo", larghezza, lunghezzaPezza: 0, altreLunghezze: [], prezzoMq };
}

/** Come si legge una variante nell'elenco da cui si sceglie. */
export function etichettaMagazzino(art: ArticoloMagazzino, v: VarianteMagazzino): string {
  const misura = Number(v.formato_larghezza_mm ?? 0) > 0 && Number(v.formato_altezza_mm ?? 0) > 0
    ? `${arrotonda(Number(v.formato_larghezza_mm) / 1000, 2)} × ${arrotonda(Number(v.formato_altezza_mm) / 1000, 2)} m`
    : Number(v.altezza_cm ?? 0) > 0 ? `h ${arrotonda(Number(v.altezza_cm) / 100, 2)} m` : "";
  const prezzo = Number(v.prezzo_um ?? 0) > 0 ? `€ ${Number(v.prezzo_um).toFixed(2)}/${art.um === "m2" ? "m²" : art.um}` : "";
  return [v.codice, v.colore?.trim(), misura, prezzo].filter(Boolean).join(" · ");
}

/* ====== Dal listino generale (articoli del Gestionale assegnati al reparto) ====== */

/** Quel poco che serve qui di una voce del listino generale. */
export type VoceDiListino = {
  id: string;
  nome: string;
  um: "m" | "m2" | "pz";
  spessoreMm: number | null;
  altezzaCm: number | null;
  formatoMm: { larghezza: number; altezza: number } | null;
  prezzoUm: number | null;
  colore: string | null;
};

/** Quello che il listino generale non sa: lo tiene il reparto, agganciato alla voce. */
export type DatiReparto = { lunghezzaPezza?: number; altreLunghezze?: number[] };

/**
 * La voce del listino generale letta come articolo di pavimentazione.
 * Il tipo lo dicono le misure: col formato è un pannello, altrimenti un rotolo alto `altezzaCm`.
 * Il prezzo si converte solo quando il conto è sicuro (al m², o dal metro lineare con l'altezza
 * nota); altrimenti resta a zero, da sistemare nel listino del Gestionale.
 */
export function daVoceListino(v: VoceDiListino, extra: DatiReparto = {}): ArticoloPavimento {
  const prezzo = v.prezzoUm ?? 0;
  const comune = {
    id: v.id,
    nome: v.nome,
    spessoreMm: v.spessoreMm ?? undefined,
    colori: v.colore ? [v.colore] : [],
  };
  if (v.formatoMm) {
    return {
      ...comune, tipo: "pannello",
      larghezza: arrotonda(v.formatoMm.larghezza / 1000, 3),
      lunghezza: arrotonda(v.formatoMm.altezza / 1000, 3),
      prezzoPannello: v.um === "pz" ? prezzo : 0,
    };
  }
  const larghezza = arrotonda((v.altezzaCm ?? 0) / 100, 3);
  return {
    ...comune, tipo: "rotolo", larghezza,
    lunghezzaPezza: Math.max(0, extra.lunghezzaPezza ?? 0),
    altreLunghezze: (extra.altreLunghezze ?? []).filter((n) => n > 0),
    prezzoMq: v.um === "m2" ? prezzo : v.um === "m" && larghezza > 0 ? arrotonda(prezzo / larghezza, 4) : 0,
  };
}

/** Che cosa manca a una voce per poterci calcolare sopra: si dice all'utente, non si indovina. */
export function cosaManca(a: ArticoloPavimento): string[] {
  const mancanze: string[] = [];
  if (a.tipo === "rotolo") {
    if (!a.larghezza) mancanze.push("l'altezza della pezza");
    if (!a.prezzoMq) mancanze.push("il prezzo al m²");
    if (!a.lunghezzaPezza) mancanze.push("la lunghezza della pezza (serve solo per contare le pezze intere)");
  } else {
    if (!a.larghezza || !a.lunghezza) mancanze.push("le misure del pannello");
    if (!a.prezzoPannello) mancanze.push("il prezzo al pannello");
  }
  return mancanze;
}
