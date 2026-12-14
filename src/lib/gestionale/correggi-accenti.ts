/**
 * Rimette a posto gli accenti dei dati già importati da Mexal.
 *
 * I file di Mexal sono in windows-1252 e per un po' sono stati letti come UTF-8: ogni lettera
 * accentata è diventata il carattere di sostituzione «�». Quel carattere non si può
 * riconvertire — il byte di partenza è perduto — quindi il testo giusto si riprende dal file
 * originale, letto adesso nel modo corretto.
 *
 * Qui si prepara solo l'elenco delle correzioni: nessuna lettura e nessuna scrittura.
 */

/** Il carattere che prende il posto di un byte che non si è saputo leggere. */
export const ROTTO = "�";

/** Un testo rovinato dalla lettura sbagliata. */
export const eRotto = (t: string | null | undefined): boolean => String(t ?? "").includes(ROTTO);

/** Quante volte compare il carattere di sostituzione. */
export const quantiRotti = (t: string | null | undefined): number =>
  (String(t ?? "").match(/�/g) ?? []).length;

export type Correzione = {
  id: string;
  codice: string;
  campo: string;
  da: string;
  a: string;
};

export type EsitoConfronto = {
  /** Si sistemano: il file dice qual è il testo giusto. */
  correzioni: Correzione[];
  /** Rotti ma senza riscontro nel file: il testo giusto non c'è da nessuna parte. */
  senzaRiscontro: { id: string; codice: string; campo: string; da: string }[];
  /** Rotti di cui il file porta un testo rotto anche lui: non c'è niente da prendere. */
  rottiAnchePrima: { id: string; codice: string; campo: string }[];
};

type Riga = { id: string; codice: string; campi: Record<string, string | null | undefined> };

/**
 * Confronta quello che è in archivio con quello che dice il file, campo per campo.
 *
 * Si tocca solo quello che è rotto: un testo sano che nel file è scritto diverso resta com'è,
 * perché potrebbe essere stato corretto a mano dopo l'importazione. Il confronto dei codici
 * ignora maiuscole e spazi.
 */
export function confronta(righe: Riga[], dalFile: Map<string, Record<string, string | null | undefined>>): EsitoConfronto {
  const chiave = (c: string) => c.trim().toUpperCase();
  const perCodice = new Map([...dalFile].map(([c, v]) => [chiave(c), v]));
  const esito: EsitoConfronto = { correzioni: [], senzaRiscontro: [], rottiAnchePrima: [] };

  for (const riga of righe) {
    const dal = perCodice.get(chiave(riga.codice));
    for (const [campo, valore] of Object.entries(riga.campi)) {
      if (!eRotto(valore)) continue;
      const da = String(valore);
      if (!dal) { esito.senzaRiscontro.push({ id: riga.id, codice: riga.codice, campo, da }); continue; }
      const giusto = dal[campo];
      if (giusto == null || String(giusto).trim() === "") { esito.senzaRiscontro.push({ id: riga.id, codice: riga.codice, campo, da }); continue; }
      if (eRotto(giusto)) { esito.rottiAnchePrima.push({ id: riga.id, codice: riga.codice, campo }); continue; }
      const a = String(giusto);
      if (a === da) { esito.rottiAnchePrima.push({ id: riga.id, codice: riga.codice, campo }); continue; }
      // il testo giusto deve somigliare a quello rotto, lettera per lettera dove non c'è l'accento:
      // così un codice che nel file sta su un'altra riga non sovrascrive il nome sbagliato
      if (!somigliano(da, a)) { esito.senzaRiscontro.push({ id: riga.id, codice: riga.codice, campo, da }); continue; }
      esito.correzioni.push({ id: riga.id, codice: riga.codice, campo, da, a });
    }
  }
  return esito;
}

/**
 * Il testo rotto e quello giusto sono lo stesso testo?
 * Si confrontano i pezzi fra un carattere di sostituzione e l'altro: devono comparire tutti,
 * nell'ordine, e la lunghezza non deve cambiare più di quanto spieghino i caratteri perduti.
 */
export function somigliano(rotto: string, giusto: string): boolean {
  const pezzi = rotto.split(ROTTO);
  let da = 0;
  for (const pezzo of pezzi) {
    if (pezzo === "") continue;
    const dove = giusto.indexOf(pezzo, da);
    if (dove < 0) return false;
    da = dove + pezzo.length;
  }
  // ogni carattere perduto vale una lettera: tolleranza di due, per i segni che si fondono
  const perduti = pezzi.length - 1;
  return Math.abs(giusto.length - (rotto.length - perduti + perduti)) <= perduti + 2;
}

/** Il riassunto da mostrare prima di correggere. */
export function riassuntoCorrezioni(e: EsitoConfronto): string {
  return [
    `${e.correzioni.length} da correggere`,
    e.senzaRiscontro.length ? `${e.senzaRiscontro.length} senza riscontro nel file` : "",
    e.rottiAnchePrima.length ? `${e.rottiAnchePrima.length} rotti anche nel file` : "",
  ].filter(Boolean).join(" · ");
}
