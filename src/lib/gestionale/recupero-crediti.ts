/**
 * Recupero crediti: il sollecito per le fatture scadute di un cliente.
 * Regole del titolare (29/12/2026): primo avviso 5 giorni dopo la scadenza, poi uno a settimana; ogni email porta il
 * numero dell'avviso in cifre romane (I, II, III…); in allegato il PDF di ogni fattura scaduta e l'estratto conto;
 * il cliente con la spunta «esonerato dal recupero crediti» in anagrafica non riceve niente.
 * Qui ci sono solo le regole e il testo: niente invii.
 */
import { nomeNeiMessaggi, type DatiAzienda } from "./fattura-pa";
// l'HTML lo compone lo stesso file che usa la funzione di invio: anteprima e email vera sono identiche
export { FONT_EMAIL, htmlSollecito } from "../../../supabase/functions/_shared/email-sollecito";

export const GIORNI_PRIMO_AVVISO = 5;
export const GIORNI_TRA_AVVISI = 7;

const ROMANI: [number, string][] = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
export function numeroRomano(n: number): string {
  let resto = Math.max(1, Math.floor(n)), s = "";
  for (const [v, r] of ROMANI) while (resto >= v) { s += r; resto -= v; }
  return s;
}

const giorno = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
export const giorniTra = (da: string, a: string): number => Math.round((giorno(a) - giorno(da)) / 86400000);

/**
 * Oggi va mandato un avviso a questo cliente? Il primo quando la sua fattura scaduta da più tempo ha superato i 5 giorni,
 * i successivi a 7 giorni dall'ultimo. Mai agli esonerati, mai se non c'è niente di scaduto.
 */
export function avvisoDovuto(c: { esonerato: boolean; scadenze: string[]; ultimoAvviso: string | null }, oggi: string): boolean {
  if (c.esonerato || c.scadenze.length === 0) return false;
  const piuVecchia = c.scadenze.reduce((m, s) => (s < m ? s : m));
  if (giorniTra(piuVecchia, oggi) < GIORNI_PRIMO_AVVISO) return false;
  return c.ultimoAvviso === null || giorniTra(c.ultimoAvviso, oggi) >= GIORNI_TRA_AVVISI;
}

export type FatturaScaduta = { numero: string; data: string; scadenza: string; importo: number; residuo: number };
export type Sollecito = {
  numeroAvviso: number; alGiorno: string; cliente: string; fatture: FatturaScaduta[];
  /** quante copie di fattura sono davvero allegate: delle fatture nate in Mexal il PDF non c'è. Se manca: tutte. */
  copieAllegate?: number;
};

const dataIt = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const euro = (n: number) => `${n.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: "always" } as unknown as Intl.NumberFormatOptions)} €`;

/** I dati dell'azienda in calce a ogni email di sollecito. */
export function calceAzienda(a: Pick<DatiAzienda, "denominazione" | "indirizzo" | "cap" | "comune" | "provincia" | "partita_iva" | "telefono" | "email" | "pec" | "sito" | "sede_operativa" | "whatsapp">): string[] {
  const sede = [a.indirizzo, [a.cap, a.comune, a.provincia ? `(${a.provincia})` : ""].filter(Boolean).join(" ")].map((x) => x.trim()).filter(Boolean).join(" - ");
  return [
    a.denominazione.trim(),
    sede ? `Sede legale: ${sede}` : "",
    a.sede_operativa?.trim() ? `Sede operativa: ${a.sede_operativa.trim()}` : "",
    a.partita_iva?.trim() ? `P.IVA e C.F. ${a.partita_iva.trim()}` : "",
    [a.telefono?.trim() ? `Tel. ${a.telefono.trim()}` : "", a.whatsapp?.trim() ? `WhatsApp ${a.whatsapp.trim()}` : ""].filter(Boolean).join(" - "),
    [a.email?.trim(), a.pec?.trim() ? `PEC ${a.pec.trim()}` : "", a.sito?.trim()].filter(Boolean).join(" - "),
  ].filter(Boolean);
}


/**
 * Oggetto e testo dell'avviso, in tono formale. UNA email per cliente con tutte le sue fatture scadute, mai una per fattura.
 * Il tono sale con il numero: I segnalazione, II secondo avviso con termine, III sollecito formale,
 * dal IV sollecito con termine ultimo e riserva di tutelare il credito.
 */
export function emailSollecito(s: Sollecito, azienda: DatiAzienda): { oggetto: string; testo: string } {
  const n = s.numeroAvviso, romano = numeroRomano(n);
  const totale = s.fatture.reduce((t, f) => t + f.residuo, 0);
  const una = s.fatture.length === 1;
  const righe = [...s.fatture].sort((x, y) => x.scadenza.localeCompare(y.scadenza)).map((f) => {
    const gg = giorniTra(f.scadenza, s.alGiorno);
    return `- Fattura n. ${f.numero} del ${dataIt(f.data)} - scadenza ${dataIt(f.scadenza)} (${gg} ${gg === 1 ? "giorno" : "giorni"} di ritardo) - importo da saldare ${euro(f.residuo)}${Math.abs(f.residuo - f.importo) > 0.004 ? ` su ${euro(f.importo)}` : ""}`;
  });
  const insoluta = una ? "la fattura di seguito indicata risulta" : "le fatture di seguito indicate risultano";
  const apertura = n === 1
    ? [`con la presente Vi segnaliamo che, dalle nostre scritture contabili, ${insoluta} ad oggi non ${una ? "saldata" : "saldate"}, pur essendo decorso il termine di pagamento.`, "Vi invitiamo pertanto a voler provvedere al saldo con cortese sollecitudine."]
    : n === 2
      ? [`facciamo seguito al nostro precedente avviso, rimasto ad oggi senza riscontro, per segnalarVi che ${insoluta} tuttora ${una ? "insoluta" : "insolute"}.`, "Vi invitiamo a provvedere al pagamento entro 7 giorni dal ricevimento della presente."]
      : n === 3
        ? [`nonostante i precedenti avvisi, ${insoluta} tuttora ${una ? "insoluta" : "insolute"}.`, "Vi sollecitiamo formalmente a provvedere al saldo entro e non oltre 5 giorni dal ricevimento della presente."]
        : [`nonostante i ripetuti solleciti, ${insoluta} tuttora ${una ? "insoluta" : "insolute"}.`, "Con la presente Vi invitiamo a corrispondere quanto dovuto entro e non oltre 7 giorni dal ricevimento. In difetto ci vedremo costretti, nostro malgrado, a tutelare le nostre ragioni di credito nelle sedi opportune, con addebito degli interessi di mora e delle spese di recupero ai sensi del D.Lgs. 231/2002."];
  const banca = azienda.iban?.trim() ? ["Il pagamento potrà essere eseguito a mezzo bonifico bancario:", `Intestatario: ${azienda.denominazione.trim()}`, `IBAN: ${azienda.iban.trim()}${azienda.banca?.trim() ? ` - ${azienda.banca.trim()}` : ""}`, "Causale: numero e data della fattura"] : [];
  const testo = [
    `Spett.le ${s.cliente.trim()},`,
    ...apertura,
    "",
    ...righe,
    "",
    `Totale scaduto al ${dataIt(s.alGiorno)}: ${euro(totale)}`,
    "",
    (s.copieAllegate ?? s.fatture.length) >= s.fatture.length
      ? `Alleghiamo ${una ? "copia della fattura" : "copia di ciascuna fattura"} e il Vostro estratto conto aggiornato.`
      : (s.copieAllegate ?? 0) > 0
        ? "Alleghiamo il Vostro estratto conto aggiornato e copia delle fatture più recenti; le altre sono disponibili a richiesta."
        : "Alleghiamo il Vostro estratto conto aggiornato; copia delle fatture è disponibile a richiesta.",
    ...(banca.length ? ["", ...banca] : []),
    "",
    "Qualora il pagamento fosse già stato disposto, Vi preghiamo di considerare priva di effetto la presente e di trasmetterci copia della contabile. Restiamo a disposizione per ogni chiarimento.",
    "",
    "Distinti saluti",
    nomeNeiMessaggi(azienda),
    "Ufficio Amministrazione",
    "",
    "--",
    ...calceAzienda(azienda),
  ].join("\n");
  const cosa = n === 1 ? "Avviso di pagamento scaduto" : n === 2 ? "Sollecito di pagamento" : "Sollecito formale di pagamento";
  return { oggetto: `${romano} avviso - ${cosa} - ${una ? `fattura n. ${s.fatture[0].numero}` : `${s.fatture.length} fatture scadute`} - ${nomeNeiMessaggi(azienda)}`, testo };
}

/* ------------------------------------------------------------------ */
/* Chi va sollecitato oggi                                             */
/* ------------------------------------------------------------------ */

/** Quello che serve di una rata dello Scadenzario (anche quelle arrivate da Mexal, che non hanno un documento). */
export type RataPerSollecito = {
  id: string; documento_id: string | null; origine?: "documento" | "mexal"; anagrafica_id: string | null; verso: "incasso" | "pagamento";
  data_scadenza: string; importo: number; residuo: number; ragione_sociale: string | null;
  documento_numero: number | null; documento_anno: number | null; documento_serie: string; documento_data: string; riferimento_esterno: string | null;
};
export type SollecitoPassato = { anagrafica_id: string; numero_avviso: number; scadenze: string[]; creato_il: string };
export type FatturaDaSollecitare = FatturaScaduta & { scadenza_id: string; documento_id: string | null; daMexal: boolean };
export type StatoSollecito = "da_inviare" | "in_attesa" | "esonerato" | "senza_email";
export type ClienteDaSollecitare = {
  anagrafica_id: string; cliente: string; email: string; esonerato: boolean;
  fatture: FatturaDaSollecitare[]; totale: number; piuVecchia: string;
  numeroAvviso: number; ultimoAvviso: string | null; stato: StatoSollecito;
  /** giorni che mancano al prossimo avviso (0 = oggi) */
  tra: number;
};

/** Il numero del prossimo avviso: uno in più di quelli già mandati per almeno una delle stesse rate. Saldate tutte, si riparte da I. */
export function prossimoNumero(passati: Pick<SollecitoPassato, "scadenze">[], rateAperte: string[]): number {
  const aperte = new Set(rateAperte);
  return 1 + passati.filter((p) => p.scadenze.some((id) => aperte.has(id))).length;
}

const numeroFattura = (r: RataPerSollecito): string =>
  r.documento_numero != null ? `${r.documento_numero}${r.documento_serie ? `/${r.documento_serie}` : ""}/${r.documento_anno ?? ""}`.replace(/\/$/, "")
    : (r.riferimento_esterno ?? "").replace(/^\S+\s/, "").trim() || "—";

/**
 * Un cliente per riga, con tutte le sue rate scadute da incassare (anche quelle di Mexal), dal credito più vecchio.
 * Solo importi ancora da incassare: le rate saldate e le note di credito non entrano.
 */
export function clientiDaSollecitare(
  rate: RataPerSollecito[],
  anagrafiche: { id: string; ragione_sociale: string; email?: string | null; pec?: string | null; esonera_recupero_crediti?: boolean }[],
  passati: SollecitoPassato[], oggi: string,
): ClienteDaSollecitare[] {
  const scheda = new Map(anagrafiche.map((a) => [a.id, a]));
  const perCliente = new Map<string, RataPerSollecito[]>();
  for (const r of rate) {
    if (r.verso !== "incasso" || !r.anagrafica_id || r.residuo <= 0.004 || r.data_scadenza.slice(0, 10) >= oggi) continue;
    perCliente.set(r.anagrafica_id, [...(perCliente.get(r.anagrafica_id) ?? []), r]);
  }
  const elenco: ClienteDaSollecitare[] = [];
  for (const [id, sue] of perCliente) {
    const a = scheda.get(id);
    const fatture = sue.sort((x, y) => x.data_scadenza.localeCompare(y.data_scadenza)).map((r) => ({
      scadenza_id: r.id, documento_id: r.documento_id, daMexal: r.origine === "mexal" || !r.documento_id,
      numero: numeroFattura(r), data: (r.documento_data ?? "").slice(0, 10), scadenza: r.data_scadenza.slice(0, 10), importo: r.importo, residuo: r.residuo,
    }));
    const miei = passati.filter((p) => p.anagrafica_id === id).sort((x, y) => y.creato_il.localeCompare(x.creato_il));
    const inCorso = miei.filter((p) => p.scadenze.some((s) => fatture.some((f) => f.scadenza_id === s)));
    const ultimoAvviso = inCorso[0]?.creato_il.slice(0, 10) ?? null;
    const esonerato = Boolean(a?.esonera_recupero_crediti);
    const email = (a?.email ?? "").trim() || (a?.pec ?? "").trim();
    const piuVecchia = fatture[0].scadenza;
    const tra = ultimoAvviso ? Math.max(0, GIORNI_TRA_AVVISI - giorniTra(ultimoAvviso, oggi)) : Math.max(0, GIORNI_PRIMO_AVVISO - giorniTra(piuVecchia, oggi));
    elenco.push({
      anagrafica_id: id, cliente: a?.ragione_sociale ?? sue[0].ragione_sociale ?? "—", email, esonerato, fatture,
      totale: Math.round(fatture.reduce((t, f) => t + f.residuo, 0) * 100) / 100, piuVecchia,
      numeroAvviso: prossimoNumero(miei, fatture.map((f) => f.scadenza_id)), ultimoAvviso,
      stato: esonerato ? "esonerato" : !email ? "senza_email" : tra === 0 ? "da_inviare" : "in_attesa", tra,
    });
  }
  const ordine: Record<StatoSollecito, number> = { da_inviare: 0, senza_email: 1, in_attesa: 2, esonerato: 3 };
  return elenco.sort((x, y) => ordine[x.stato] - ordine[y.stato] || x.piuVecchia.localeCompare(y.piuVecchia));
}
