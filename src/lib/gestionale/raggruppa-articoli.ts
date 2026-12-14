/**
 * Raggruppare i prodotti dello stesso tipo.
 *
 * Nel Gestionale un prodotto è un articolo con le sue varianti: l'articolo è il tipo
 * («Velluto ignifugo»), le varianti sono le versioni in cui lo si compra. Le varianti si
 * distinguono per cinque cose, e solo per quelle:
 *   colore · altezza se è un rotolo o misure se è una lastra · peso g/m² · spessore · ignifugo o no.
 *
 * L'importazione da Mexal ha creato quasi sempre un articolo per ogni codice, quindi i prodotti
 * dello stesso tipo stanno sparsi. Qui si prepara l'unione: le varianti passano sotto un articolo
 * solo, e gli articoli rimasti vuoti si archiviano — non si cancellano, perché le varianti
 * portano con sé giacenze e movimenti.
 *
 * Solo confronti e proposte: niente letture e niente scritture.
 */
import type { Articolo, Variante } from "./types";

/** Le cinque cose per cui due varianti dello stesso prodotto sono diverse. */
export type Attributi = {
  colore: string | null;
  /** Rotolo: l'altezza della pezza in cm. */
  altezzaCm: number | null;
  /** Lastra: le misure in mm. */
  formato: { larghezza: number; altezza: number } | null;
  pesoGm2: number | null;
  spessoreMm: number | null;
  ignifugo: boolean;
};

const numero = (v: unknown): number | null => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) && n > 0 ? n : null;
};

export function attributiDi(v: Variante): Attributi {
  const l = numero(v.formato_larghezza_mm);
  const a = numero(v.formato_altezza_mm);
  return {
    colore: v.colore?.trim() || null,
    altezzaCm: numero(v.altezza_cm),
    formato: l && a ? { larghezza: l, altezza: a } : null,
    pesoGm2: numero(v.peso_gm2),
    spessoreMm: numero(v.spessore_mm),
    ignifugo: !!v.ignifugo,
  };
}

/** Come si legge una variante: solo quello che la distingue dalle altre. */
export function descriviAttributi(at: Attributi): string {
  const pezzi = [
    at.colore,
    at.formato ? `${at.formato.larghezza} × ${at.formato.altezza} mm` : at.altezzaCm ? `h ${at.altezzaCm} cm` : null,
    at.pesoGm2 ? `${at.pesoGm2} g/m²` : null,
    at.spessoreMm ? `${at.spessoreMm} mm` : null,
    at.ignifugo ? "ignifugo" : null,
  ].filter(Boolean);
  return pezzi.length > 0 ? pezzi.join(" · ") : "senza differenze indicate";
}

/** Due varianti che non si distinguono per nessuno dei cinque attributi sono doppioni. */
export const stessiAttributi = (a: Attributi, b: Attributi): boolean =>
  a.colore === b.colore && a.altezzaCm === b.altezzaCm && a.pesoGm2 === b.pesoGm2 &&
  a.spessoreMm === b.spessoreMm && a.ignifugo === b.ignifugo &&
  JSON.stringify(a.formato) === JSON.stringify(b.formato);

/** Il nome senza quello che è una variante e non il tipo: colore, misure, peso, spessore. */
export function radiceNome(nome: string): string {
  return nome
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\u00B2/g, "2") // il ² di g/m² non è un segno diacritico: va tolto a parte
    // misure, pesi, spessori e altezze attaccati al nome
    .replace(/\b\d+([.,]\d+)?\s*(mm|cm|gr?\s*\/\s*m2?|gsm|kg|m)\b/g, " ")
    .replace(/\b\d+\s*[x×]\s*\d+\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type GruppoProposto = {
  radice: string;
  /** Il nome da dare all'articolo unico: il più corto fra quelli del gruppo. */
  nome: string;
  articoli: { id: string; codice: string; nome: string; varianti: number }[];
};

/**
 * Propone i gruppi: articoli il cui nome, tolte misure e numeri, è lo stesso.
 * Solo gruppi di almeno due articoli — uno solo non è un gruppo.
 */
export function proponiGruppi(articoli: Articolo[], varianti: Variante[]): GruppoProposto[] {
  const quante = new Map<string, number>();
  for (const v of varianti) if (!v.archiviato_il) quante.set(v.articolo_id, (quante.get(v.articolo_id) ?? 0) + 1);

  const per = new Map<string, GruppoProposto>();
  for (const a of articoli) {
    if (a.archiviato_il) continue;
    const radice = radiceNome(a.nome);
    if (!radice) continue;
    const g = per.get(radice) ?? { radice, nome: a.nome, articoli: [] };
    g.articoli.push({ id: a.id, codice: a.codice, nome: a.nome, varianti: quante.get(a.id) ?? 0 });
    // il nome più corto è quello che descrive il tipo, non la singola versione
    if (a.nome.length < g.nome.length) g.nome = a.nome;
    per.set(radice, g);
  }
  return [...per.values()]
    .filter((g) => g.articoli.length > 1)
    .sort((x, y) => y.articoli.length - x.articoli.length || x.nome.localeCompare(y.nome, "it"));
}

export type PianoUnione = {
  /** Le varianti che cambiano articolo, col codice che avranno. */
  daSpostare: { varianteId: string; daArticolo: string; codice: string; codiceNuovo: string; descrizione: string }[];
  /** Gli articoli che restano senza varianti e si archiviano. */
  daArchiviare: { id: string; codice: string; nome: string }[];
  /** Varianti che finirebbero identiche a un'altra: si spostano lo stesso, ma vanno distinte. */
  doppioni: { varianteId: string; codice: string; descrizione: string }[];
};

/**
 * Prepara l'unione sotto `destinazione`. Le varianti non si toccano nel contenuto: cambiano solo
 * articolo, e il codice solo se un'altra variante dello stesso articolo ce l'ha già.
 */
export function pianoUnione(
  destinazioneId: string,
  daUnire: Articolo[],
  varianti: Variante[],
): PianoUnione {
  const vive = varianti.filter((v) => !v.archiviato_il);
  const presi = new Set(vive.filter((v) => v.articolo_id === destinazioneId).map((v) => v.codice.toUpperCase()));
  const attributiPresenti = vive.filter((v) => v.articolo_id === destinazioneId).map(attributiDi);
  const piano: PianoUnione = { daSpostare: [], daArchiviare: [], doppioni: [] };

  for (const a of daUnire) {
    if (a.id === destinazioneId) continue;
    const sue = vive.filter((v) => v.articolo_id === a.id);
    for (const v of sue) {
      let codiceNuovo = v.codice;
      let n = 2;
      while (presi.has(codiceNuovo.toUpperCase())) { codiceNuovo = `${v.codice}-${n}`; n += 1; }
      presi.add(codiceNuovo.toUpperCase());
      const at = attributiDi(v);
      if (attributiPresenti.some((x) => stessiAttributi(x, at))) {
        piano.doppioni.push({ varianteId: v.id, codice: codiceNuovo, descrizione: descriviAttributi(at) });
      }
      attributiPresenti.push(at);
      piano.daSpostare.push({ varianteId: v.id, daArticolo: a.id, codice: v.codice, codiceNuovo, descrizione: descriviAttributi(at) });
    }
    piano.daArchiviare.push({ id: a.id, codice: a.codice, nome: a.nome });
  }
  return piano;
}

/** Il riassunto da mostrare prima di unire. */
export function riassuntoUnione(p: PianoUnione): string {
  return [
    `${p.daSpostare.length} varianti sotto un articolo solo`,
    `${p.daArchiviare.length} articoli da archiviare`,
    p.doppioni.length ? `${p.doppioni.length} non si distinguono fra loro` : "",
  ].filter(Boolean).join(" · ");
}
