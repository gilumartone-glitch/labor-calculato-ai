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

/**
 * Oggetto e testo dell'avviso. Il tono sale con il numero: I promemoria cortese, II secondo avviso, III sollecito fermo,
 * dal IV avviso formale con termine di 7 giorni e riserva di tutelare il credito.
 */
export function emailSollecito(s: Sollecito, azienda: DatiAzienda): { oggetto: string; testo: string } {
  const n = s.numeroAvviso, romano = numeroRomano(n);
  const totale = s.fatture.reduce((t, f) => t + f.residuo, 0);
  const una = s.fatture.length === 1;
  const righe = [...s.fatture].sort((x, y) => x.scadenza.localeCompare(y.scadenza)).map((f) => {
    const gg = giorniTra(f.scadenza, s.alGiorno);
    return `- Fattura n. ${f.numero} del ${dataIt(f.data)} - scaduta il ${dataIt(f.scadenza)} (${gg} ${gg === 1 ? "giorno" : "giorni"} fa) - da pagare ${euro(f.residuo)}${Math.abs(f.residuo - f.importo) > 0.004 ? ` su ${euro(f.importo)}` : ""}`;
  });
  const apertura = n === 1
    ? [`dai nostri controlli ${una ? "risulta non ancora pagata la fattura qui sotto, già scaduta" : "risultano non ancora pagate le fatture qui sotto, già scadute"}.`, "Può trattarsi di una semplice dimenticanza: vi chiediamo la cortesia di provvedere."]
    : n === 2
      ? [`vi abbiamo già scritto la settimana scorsa: ${una ? "la fattura qui sotto risulta ancora da pagare" : "le fatture qui sotto risultano ancora da pagare"}.`, "Vi chiediamo di provvedere al pagamento nei prossimi giorni."]
      : n === 3
        ? [`nonostante i due avvisi precedenti ${una ? "la fattura qui sotto risulta ancora non pagata" : "le fatture qui sotto risultano ancora non pagate"}.`, "Vi invitiamo a saldare senza ulteriore ritardo."]
        : [`questo è il ${romano} avviso: ${una ? "la fattura qui sotto risulta ancora non pagata" : "le fatture qui sotto risultano ancora non pagate"}, nonostante i solleciti precedenti.`, "Vi invitiamo a saldare entro 7 giorni dal ricevimento di questa email. In mancanza ci riserviamo di tutelare il nostro credito nelle sedi opportune, con addebito degli interessi di mora e delle spese di recupero previsti dal D.Lgs. 231/2002."];
  const banca = azienda.iban?.trim() ? [`Bonifico intestato a ${azienda.denominazione.trim()}`, `IBAN ${azienda.iban.trim()}${azienda.banca?.trim() ? ` - ${azienda.banca.trim()}` : ""}`, "Causale: numero e data della fattura"] : [];
  const testo = [
    "Buongiorno,",
    ...apertura,
    "",
    ...righe,
    "",
    `Totale scaduto al ${dataIt(s.alGiorno)}: ${euro(totale)}`,
    "",
    `In allegato trovate ${una ? "la copia della fattura" : "la copia di ogni fattura"} e il vostro estratto conto aggiornato.`,
    ...(banca.length ? ["", ...banca] : []),
    "",
    "Se avete già pagato in questi giorni non tenete conto di questo avviso e, se potete, mandateci la contabile del bonifico. Per qualsiasi differenza o chiarimento rispondete a questa email.",
    "",
    "Cordiali saluti",
    nomeNeiMessaggi(azienda),
    "Ufficio amministrazione",
    "",
    "--",
    ...calceAzienda(azienda),
  ].join("\n");
  const cosa = n === 1 ? "Promemoria di pagamento" : n <= 3 ? "Sollecito di pagamento" : "Sollecito formale di pagamento";
  return { oggetto: `${romano} avviso - ${cosa} - ${una ? `fattura n. ${s.fatture[0].numero}` : `${s.fatture.length} fatture scadute`} - ${nomeNeiMessaggi(azienda)}`, testo };
}
