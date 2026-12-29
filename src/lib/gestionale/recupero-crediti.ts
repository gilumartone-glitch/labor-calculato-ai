/**
 * Recupero crediti: il sollecito per le fatture scadute di un cliente.
 * Regole del titolare (29/12/2026): primo avviso 5 giorni dopo la scadenza, poi uno a settimana; ogni email porta il
 * numero dell'avviso in cifre romane (I, II, III…); in allegato il PDF di ogni fattura scaduta e l'estratto conto;
 * il cliente con la spunta «esonerato dal recupero crediti» in anagrafica non riceve niente.
 * Qui ci sono solo le regole e il testo: niente invii.
 */
import { nomeNeiMessaggi, type DatiAzienda } from "./fattura-pa";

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
export type Sollecito = { numeroAvviso: number; alGiorno: string; cliente: string; fatture: FatturaScaduta[] };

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

/** Il carattere dei documenti stampati (Ubuntu), con i ripieghi per i programmi di posta che non lo hanno. */
export const FONT_EMAIL = "Ubuntu, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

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
    `Alleghiamo ${una ? "copia della fattura" : "copia di ciascuna fattura"} e il Vostro estratto conto aggiornato.`,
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

const escHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/**
 * Lo stesso testo in HTML, col carattere dei documenti e il logo subito dopo i saluti. `logo` è l'indirizzo dell'immagine
 * (nell'invio vero `cid:…`). I dati in calce escono più piccoli e grigi.
 */
export function htmlSollecito(testo: string, logo: string | null): string {
  const righe = testo.split("\n");
  const saluti = righe.findIndex((r) => /^Distinti saluti/.test(r));
  const calce = righe.indexOf("--");
  const blocco = (r: string[]) => r.map(escHtml).join("<br>");
  const corpo = saluti < 0 ? righe : righe.slice(0, saluti + 1);
  const firma = saluti < 0 ? [] : righe.slice(saluti + 1, calce < 0 ? undefined : calce).filter((r, i, a) => r !== "" || i < a.length - 1);
  const piede = calce < 0 ? [] : righe.slice(calce + 1);
  const img = logo ? `<img src="${escHtml(logo)}" alt="Logo" style="max-width:240px;max-height:120px;width:auto;height:auto;display:block;margin:10px 0">` : "";
  return `<div style="font-family:${FONT_EMAIL};font-size:14px;line-height:1.55;color:#1b1b1b"><div>${blocco(corpo)}</div>${img}<div>${blocco(firma)}</div>${piede.length ? `<div style="margin-top:14px;padding-top:10px;border-top:1px solid #cfd8dc;font-size:12px;line-height:1.5;color:#555">${blocco(piede)}</div>` : ""}</div>`;
}
