// Lettura delle stampe che Mexal esporta in «Excel» (in realtà fogli XML 2003):
// scadenzario clienti/fornitori e prima nota completa. Solo lettura e controlli: qui non si scrive nulla.
// I file veri non vanno mai nel repository.

/** Una riga del foglio: numero di colonna (da 1) → testo della cella. Le celle vuote non ci sono. */
export type RigaFoglio = Record<number, string>;

const ENTITA: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const testo = (s: string) =>
  s.replace(/<[^>]+>/g, "").replace(/&(#x?[0-9a-f]+|\w+);/gi, (tutto, e: string) => {
    if (e[0] === "#") return String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITA[e] ?? tutto;
  }).trim();

/** Le righe non vuote di un foglio XML di Excel, rispettando i salti di colonna (ss:Index) e le celle unite. */
export function leggiFoglioXml(xml: string): RigaFoglio[] {
  const righe: RigaFoglio[] = [];
  for (const r of xml.matchAll(/<Row\b[^>]*>([\s\S]*?)<\/Row>/g)) {
    const riga: RigaFoglio = {};
    let colonna = 0;
    for (const c of r[1].matchAll(/<Cell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/Cell>)/g)) {
      const indice = /ss:Index="(\d+)"/.exec(c[1]);
      colonna = indice ? Number(indice[1]) : colonna + 1;
      const t = testo(c[2] ?? "");
      if (t) riga[colonna] = t;
      const unite = /ss:MergeAcross="(\d+)"/.exec(c[1]);
      if (unite) colonna += Number(unite[1]);
    }
    if (Object.keys(riga).length > 0) righe.push(riga);
  }
  return righe;
}

const soldi = (s: string | undefined) => (s && /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null);
const arrotonda = (n: number) => Math.round(n * 100) / 100;
/** «30/06/25» o «30/06/2025» → «2025-06-30». */
export function dataMexal(s: string | undefined): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{2}|\d{4})$/.exec(s ?? "");
  if (!m) return null;
  const anno = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  return `${anno}-${m[2]}-${m[1]}`;
}

// ---- Scadenzario ----------------------------------------------------------

export type RataMexal = {
  scadenza: string;
  pagamento: string;
  /** sigla del documento in Mexal: FE fattura emessa, FR fattura ricevuta, NE/NR note di credito, BA saldo d'apertura… */
  tipo_documento: string;
  serie: string | null;
  numero: string;
  data_documento: string | null;
  protocollo: string | null;
  /** conto Mexal del cliente o fornitore, es. 501.00218 */
  conto: string;
  nome: string;
  importo: number;
};
export type ScadenzarioMexal = {
  verso: "incasso" | "pagamento";
  data_stampa: string | null;
  rate: RataMexal[];
  /** il totale scritto in fondo alla stampa */
  totale_stampa: number | null;
  totale: number;
  quadra: boolean;
};

export function leggiScadenzarioMexal(xml: string): ScadenzarioMexal {
  const righe = leggiFoglioXml(xml);
  const intestazione = righe.find((r) => r[1] === "Data pag");
  if (!righe[0]?.[1]?.startsWith("Scadenzario") || !intestazione) throw new Error("Non è una stampa dello scadenzario di Mexal (modulo SCADDOC).");
  const verso = /fornitor/i.test(intestazione[7] ?? "") ? "pagamento" : "incasso";
  const rate: RataMexal[] = [];
  let scadenza: string | null = null;
  let totaleStampa: number | null = null;
  for (const r of righe) {
    if (r[1] === "Data Scadenza") { scadenza = dataMexal(r[2]); continue; }
    const ultima = Math.max(...Object.keys(r).map(Number));
    if (Object.values(r).includes("Totale")) { totaleStampa = soldi(r[ultima]); continue; }
    if (r[13] && /^\d+\.\d+$/.test(r[13]) && soldi(r[15]) !== null) {
      if (!scadenza) throw new Error("Rata senza data di scadenza: la stampa non è ordinata per scadenza.");
      rate.push({
        scadenza, pagamento: r[5] ?? "", tipo_documento: r[6] ?? "", serie: r[7] ?? null, numero: r[9] ?? "",
        data_documento: dataMexal(r[10]), protocollo: r[12] ?? null, conto: r[13], nome: r[14] ?? "", importo: soldi(r[15])!,
      });
      continue;
    }
    // un nome lungo va a capo sulla riga dopo, da solo
    const chiavi = Object.keys(r);
    if (chiavi.length === 1 && rate.length > 0 && !["Fine Stampa"].includes(r[Number(chiavi[0])]) && Number(chiavi[0]) > 1) {
      rate[rate.length - 1].nome += r[Number(chiavi[0])];
    }
  }
  const totale = arrotonda(rate.reduce((s, x) => s + x.importo, 0));
  const azienda = righe.find((r) => r[1] === "Azienda:");
  const dataStampa = azienda ? dataMexal(Object.values(azienda).find((v) => /^\d{2}\/\d{2}\/\d{4}$/.test(v))) : null;
  return { verso, data_stampa: dataStampa, rate, totale_stampa: totaleStampa, totale, quadra: totaleStampa !== null && Math.abs(totaleStampa - totale) < 0.005 };
}

/** Rate per anno di scadenza: serve a vedere subito le partite vecchie rimaste aperte. */
export function ratePerAnno(rate: RataMexal[]): { anno: number; numero: number; importo: number }[] {
  const anni = new Map<number, { numero: number; importo: number }>();
  for (const r of rate) {
    const a = Number(r.scadenza.slice(0, 4));
    const v = anni.get(a) ?? { numero: 0, importo: 0 };
    v.numero += 1; v.importo = arrotonda(v.importo + r.importo);
    anni.set(a, v);
  }
  return [...anni.entries()].sort((x, y) => x[0] - y[0]).map(([anno, v]) => ({ anno, ...v }));
}

// ---- Prima nota -----------------------------------------------------------

export type RigaPrimaNotaMexal = { conto: string; descrizione: string; dare: number; avere: number };
export type RegistrazioneMexal = {
  data: string;
  causale: string;
  causale_descrizione: string;
  numero_documento: string | null;
  data_documento: string | null;
  descrizione: string | null;
  protocollo: string | null;
  righe: RigaPrimaNotaMexal[];
  iva: { aliquota: string; imponibile: number; imposta: number }[];
  dare: number;
  avere: number;
};
export type PrimaNotaMexal = {
  registrazioni: RegistrazioneMexal[];
  dal: string | null;
  al: string | null;
  dare: number;
  avere: number;
  /** i totali scritti in fondo alla stampa */
  totali_stampa: { dare: number; avere: number } | null;
  /** registrazioni in cui dare e avere non coincidono: vanno guardate in Mexal */
  sbilanciate: RegistrazioneMexal[];
};

export function leggiPrimaNotaMexal(xml: string): PrimaNotaMexal {
  const righe = leggiFoglioXml(xml);
  if (!righe.some((r) => r[6]?.startsWith("Prima Nota")) || !righe.some((r) => r[11] === "Dare" && r[12] === "Avere")) {
    throw new Error("Non è una stampa della prima nota completa di Mexal (modulo PRNMOV).");
  }
  const registrazioni: RegistrazioneMexal[] = [];
  let giorno: string | null = null;
  let corrente: RegistrazioneMexal | null = null;
  let totali: { dare: number; avere: number } | null = null;
  for (const r of righe) {
    if (r[1]?.startsWith("Registrazion")) { giorno = dataMexal(r[2]); corrente = null; continue; }
    if (r[1]?.startsWith("Totali")) {
      if (/Periodo/i.test(r[1])) {
        const numeri = Object.values(r).map(soldi).filter((n): n is number => n !== null);
        if (numeri.length >= 2) totali = { dare: numeri[numeri.length - 2], avere: numeri[numeri.length - 1] };
      }
      corrente = null;
      continue;
    }
    if (!giorno) continue; // intestazioni
    // sulla testata la colonna 9 può portare una nota («Competenza …»), mai un conto
    if (r[3] && r[4] && !/^\d+\.\d+$/.test(r[9] ?? "")) {
      if (r[3] === "Documento") continue; // intestazione ripetuta a ogni pagina
      corrente = {
        data: giorno, causale: r[3], causale_descrizione: r[4], numero_documento: r[5] ?? null, data_documento: dataMexal(r[6]),
        descrizione: [r[7], r[9]].filter(Boolean).join(" ") || null, protocollo: r[8] ?? null, righe: [], iva: [], dare: 0, avere: 0,
      };
      registrazioni.push(corrente);
      continue;
    }
    if (r[9] && /^\d+\.\d+$/.test(r[9]) && corrente) {
      const dare = soldi(r[11]) ?? 0, avere = soldi(r[12]) ?? 0;
      corrente.righe.push({ conto: r[9], descrizione: r[10] ?? "", dare, avere });
      corrente.dare = arrotonda(corrente.dare + dare); corrente.avere = arrotonda(corrente.avere + avere);
      continue;
    }
    if (r[13] && r[13] !== "Aliq." && corrente) corrente.iva.push({ aliquota: r[13], imponibile: soldi(r[14]) ?? 0, imposta: soldi(r[15]) ?? 0 });
  }
  const dare = arrotonda(registrazioni.reduce((s, x) => s + x.dare, 0));
  const avere = arrotonda(registrazioni.reduce((s, x) => s + x.avere, 0));
  return {
    registrazioni, dal: registrazioni[0]?.data ?? null, al: registrazioni[registrazioni.length - 1]?.data ?? null, dare, avere, totali_stampa: totali,
    sbilanciate: registrazioni.filter((x) => Math.abs(x.dare - x.avere) >= 0.005),
  };
}

/** Incassi e pagamenti di un cliente o fornitore, dalla prima nota: le righe sul suo conto nelle registrazioni che non sono fatture. */
export function movimentiDelConto(prima: PrimaNotaMexal, conto: string): { data: string; causale: string; documento: string | null; dare: number; avere: number }[] {
  return prima.registrazioni.flatMap((x) => x.righe.filter((r) => r.conto === conto).map((r) => ({ data: x.data, causale: x.causale, documento: x.numero_documento, dare: r.dare, avere: r.avere })));
}
