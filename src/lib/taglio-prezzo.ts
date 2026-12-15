/**
 * Dal simulatore di taglio al prezzo del pezzo.
 *
 * Non c'è un secondo modo di prezzare il taglio: il tempo del simulatore diventa la lavorazione
 * di taglio «a tempo» che il pezzo ha già (minuti × €/ora), compilata da sola. Da lì in poi è una
 * lavorazione come le altre:
 *  - lasciata com'è, segue i file di taglio (cambiano i pezzi → cambiano i minuti);
 *  - se l'utente ne cambia i minuti a mano, è sua: i file non la toccano più;
 *  - se la toglie, il taglio non è nel prezzo, e non ricompare finché non aggiunge un altro file.
 */
import type { Catalog, PieceLine } from "@/components/calculator/types";
import type { FileTaglio } from "./taglio-sim";

export type MacchinaTaglio = "cnc" | "laser";
export const MACCHINE_TAGLIO: MacchinaTaglio[] = ["cnc", "laser"];
type Lavorazione = PieceLine["perimeters"][number];

const decimo = (n: number) => Math.round(n * 10) / 10;

/** Minuti di un file sulla macchina scelta: attrezzaggio una volta, più il tempo di ogni pezzo. */
export function minutiFile(f: FileTaglio): number {
  if (!f.macchina) return 0;
  if (typeof f.secPerPezzo === "number") return ((f.secAttrezzaggio ?? 0) + f.secPerPezzo * Math.max(1, f.pezzi)) / 60;
  // file salvati prima che esistesse la macchina scelta: vale il totale di allora
  return ((f.macchina === "cnc" ? f.tempoCncSec : f.tempoLaserSec) ?? 0) / 60;
}

export const minutiMacchina = (files: FileTaglio[], m: MacchinaTaglio): number =>
  decimo(files.filter((f) => f.macchina === m).reduce((s, f) => s + minutiFile(f), 0));

/**
 * La lavorazione di taglio del listino per quella macchina, se c'è. Conta la sottocategoria (CNC, Laser),
 * la stessa con cui la scheda Taglio decide che cosa mostrare: una lavorazione che il pezzo non
 * farebbe vedere sarebbe un costo nascosto.
 */
export function lavorazioneTaglio(listino: Pick<Catalog, "perimeterOps">, m: MacchinaTaglio): string | null {
  const op = (listino.perimeterOps ?? []).find((o) => (o.category ?? "perimetrale") === "taglio" && o.subcategory === m);
  return op?.id ?? null;
}

/** Vero se la lavorazione viene ancora dal simulatore: a tempo, e coi minuti che il simulatore ci ha scritto. */
export const dalSimulatore = (pp: Lavorazione): boolean => !!pp.simMacchina && !!pp.timeMode && pp.timeMinutes === pp.simMinutes;

/**
 * Mette sul pezzo i file di taglio e allinea le lavorazioni a tempo.
 * `crea`: vero quando l'utente ha appena aggiunto un file (allora la lavorazione che manca si crea);
 * falso quando cambia i pezzi o toglie un file (una lavorazione tolta a mano non ricompare).
 */
export function sincronizzaTaglio(
  pezzo: PieceLine,
  files: FileTaglio[],
  listino: Pick<Catalog, "perimeterOps">,
  opzioni: { crea: boolean; nuovoId: () => string },
): PieceLine {
  let lavorazioni = [...pezzo.perimeters];
  for (const m of MACCHINE_TAGLIO) {
    const minuti = minutiMacchina(files, m);
    const i = lavorazioni.findIndex((pp) => pp.simMacchina === m);
    if (minuti > 0) {
      if (i >= 0) {
        if (dalSimulatore(lavorazioni[i])) lavorazioni[i] = { ...lavorazioni[i], timeMinutes: minuti, simMinutes: minuti };
        continue;
      }
      const opId = opzioni.crea ? lavorazioneTaglio(listino, m) : null;
      if (!opId) continue;
      const tariffa = files.find((f) => f.macchina === m && (f.tariffaOra ?? 0) > 0)?.tariffaOra ?? 60;
      lavorazioni.push({ id: opzioni.nuovoId(), opId, sides: [], timeMode: true, timeScope: "total", timeMinutes: minuti, timeRate: tariffa, simMacchina: m, simMinutes: minuti });
    } else if (i >= 0 && dalSimulatore(lavorazioni[i])) {
      // l'ultimo file di quella macchina è stato tolto: via anche il suo costo
      lavorazioni = lavorazioni.filter((_, j) => j !== i);
    }
  }
  return { ...pezzo, cutFiles: files, perimeters: lavorazioni };
}
