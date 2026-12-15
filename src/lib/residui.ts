/**
 * Residui riportati dall'anno precedente (righe con id `carry-<anno>-<n>-<id d'origine>`).
 * Solo calcoli: nessuna lettura o scrittura.
 */
export type ResiduoMovement = {
  id: string;
  date: string;
  description: string;
  type: "entrata" | "uscita";
  status: "cassa" | "previsto";
  amount: number;
  acconto?: number;
  invoiceNumber?: string;
  _u?: number;
};

const CARRY = /^carry-(\d{4})-\d+-(.+)$/;
const money = (v: number) => Math.round(v * 100) / 100;
const remaining = (m: ResiduoMovement) =>
  m.status === "previsto" ? money(Math.max(0, m.amount - Math.max(0, Math.min(Number(m.acconto || 0), m.amount)))) : 0;

export const isResiduo = (id: string) => CARRY.test(id);
export const origineDi = (id: string) => id.match(CARRY)?.[2] ?? null;
export const senzaEtichetta = (description: string) => description.replace(/\s*\(residuo [^)]*\)\s*$/i, "").trim();

export type StatoResiduo = "saldato" | "parziale" | "aperto" | "assente";

export type GruppoResiduo<M extends ResiduoMovement = ResiduoMovement> = {
  origineId: string;
  tipo: "entrata" | "uscita";
  descrizione: string;
  /** La copia che resta: l'ultima modificata. */
  principale: M;
  /** Tutte le copie ancora aperte dello stesso residuo, principale compresa. */
  copie: M[];
  /** Quanto resta da incassare o pagare secondo la copia principale. */
  importo: number;
  stato: StatoResiduo;
  /** La voce d'origine come risulta adesso (nell'anno precedente, o spostata in questo). */
  origine?: M;
  origineNellAnnoCorrente: boolean;
  /** Quanto resta aperto sulla voce d'origine (0 se saldata o assente). */
  restaOrigine: number;
};

/**
 * Mette insieme le copie dello stesso residuo e le confronta con la voce d'origine:
 * saldato (l'origine è ormai in cassa), parziale (l'origine ha ricevuto un acconto),
 * aperto, assente (l'origine non c'è più).
 */
export function raggruppaResidui<M extends ResiduoMovement>(correnti: readonly M[], precedenti: readonly M[]): GruppoResiduo<M>[] {
  const prima = new Map(precedenti.map((m) => [m.id, m]));
  const qui = new Map(correnti.filter((m) => !isResiduo(m.id)).map((m) => [m.id, m]));
  const gruppi = new Map<string, { aperte: M[]; pagataQui: boolean }>();
  for (const m of correnti) {
    const origineId = origineDi(m.id);
    if (!origineId) continue;
    const g = gruppi.get(origineId) ?? { aperte: [], pagataQui: false };
    if (m.status === "previsto") g.aperte.push(m); else g.pagataQui = true;
    gruppi.set(origineId, g);
  }
  const out: GruppoResiduo<M>[] = [];
  for (const [origineId, g] of gruppi) {
    if (g.aperte.length === 0) continue;
    const principale = g.aperte.reduce((best, m) => ((m._u ?? 0) > (best._u ?? 0) ? m : best), g.aperte[0]);
    const importo = remaining(principale);
    const spostata = qui.get(origineId);
    const origine = spostata ?? prima.get(origineId);
    const restaOrigine = origine ? remaining(origine) : 0;
    const stato: StatoResiduo = g.pagataQui || origine?.status === "cassa" ? "saldato"
      : !origine ? "assente"
      : restaOrigine < importo - 0.005 ? "parziale"
      : "aperto";
    out.push({
      origineId, tipo: principale.type, descrizione: senzaEtichetta(principale.description),
      principale, copie: g.aperte, importo, stato, origine, origineNellAnnoCorrente: !!spostata, restaOrigine,
    });
  }
  return out.sort((a, b) => a.descrizione.localeCompare(b.descrizione, "it") || a.importo - b.importo);
}

type Rif = { principale: { id: string }; copie: readonly { id: string }[] };

/**
 * Collega un incasso o un pagamento già registrato: il residuo scende dell'importo
 * collegato e, se è coperto tutto, esce dalla competenza. Non crea voci di cassa.
 * Le copie doppie dello stesso residuo vengono tolte insieme.
 */
export function collegaResiduo<M extends ResiduoMovement>(movements: readonly M[], gruppo: Rif, importo: number): M[] {
  const copie = new Set(gruppo.copie.map((c) => c.id));
  const value = money(importo);
  if (!Number.isFinite(value) || value <= 0) throw new Error("Inserisci un importo maggiore di zero.");
  const principale = movements.find((m) => m.id === gruppo.principale.id);
  if (!principale) return movements.filter((m) => !copie.has(m.id));
  const resta = money(remaining(principale) - value);
  if (resta < -0.005) throw new Error("L’importo supera il residuo.");
  return movements.flatMap((m) => {
    if (!copie.has(m.id)) return [m];
    if (m.id !== principale.id || resta <= 0.005) return [];
    return [{ ...m, amount: money(m.amount - value) }];
  });
}

/** Toglie i residui la cui voce d'origine risulta ormai saldata. */
export function chiudiSaldati<M extends ResiduoMovement>(movements: readonly M[], gruppi: readonly (Rif & { stato: StatoResiduo })[]): M[] {
  const via = new Set(gruppi.filter((g) => g.stato === "saldato").flatMap((g) => g.copie.map((c) => c.id)));
  return movements.filter((m) => !via.has(m.id));
}

/** Lascia una sola riga per residuo: toglie le copie, tiene la principale. */
export function togliCopie<M extends ResiduoMovement>(movements: readonly M[], gruppi: readonly Rif[]): M[] {
  const via = new Set(gruppi.flatMap((g) => g.copie.filter((c) => c.id !== g.principale.id).map((c) => c.id)));
  return movements.filter((m) => !via.has(m.id));
}

export type CassaCandidata<M extends ResiduoMovement = ResiduoMovement> = M & { anno: number };

/** Voci di cassa a cui si può collegare il residuo: stesso verso, cercate per nome o fattura, prima quelle di pari importo. */
export function candidatiCassa<M extends ResiduoMovement>(
  gruppo: Pick<GruppoResiduo, "tipo" | "importo" | "origineId">,
  cassa: readonly CassaCandidata<M>[],
  cerca: string,
  limite = 60,
): CassaCandidata<M>[] {
  const parole = cerca.toLocaleLowerCase("it-IT").split(/\s+/).filter(Boolean);
  return cassa
    .filter((m) => m.status === "cassa" && m.type === gruppo.tipo && !m.id.startsWith("__") && !isResiduo(m.id))
    .filter((m) => {
      if (m.id === gruppo.origineId) return true;
      const testo = `${m.description} ${m.invoiceNumber ?? ""}`.toLocaleLowerCase("it-IT");
      return parole.every((p) => testo.includes(p));
    })
    .sort((a, b) => {
      const origine = Number(b.id === gruppo.origineId) - Number(a.id === gruppo.origineId);
      if (origine) return origine;
      const pari = Number(Math.abs(b.amount - gruppo.importo) < 0.005) - Number(Math.abs(a.amount - gruppo.importo) < 0.005);
      return pari || b.date.localeCompare(a.date);
    })
    .slice(0, limite);
}

/**
 * Su un dispositivo senza dati dell'anno, il riporto viene rifatto in locale: se l'anno
 * esiste già in archivio, quelle righe sono copie e non vanno aggiunte a quelle salvate.
 */
export function scartaRiportiNuovi<M extends { id: string }>(locali: readonly M[], salvati: readonly { id: string }[]): M[] {
  const noti = new Set(salvati.map((m) => m.id));
  return locali.filter((m) => !isResiduo(m.id) || noti.has(m.id));
}
