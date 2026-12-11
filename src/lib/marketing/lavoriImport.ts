// Marketing › Lavori svolti — elenco della vecchia galleria Envira della pagina «In Scena» di tecnofra.it,
// raggruppata per spettacolo, da importare una volta nel Lab. Categoria e anno sono una prima ipotesi
// da verificare nella scheda di ogni lavoro.
import type { CategoriaLavoro } from "./lavori";

export const UPLOADS_SITO = "https://tecnofra.it/wp-content/uploads/";

export type LavoroDaImportare = {
  spettacolo: string;
  categoria: CategoriaLavoro;
  anno: number | null;
  foto: string[]; // percorsi relativi a UPLOADS_SITO
  /** Non è uno spettacolo (campione di lavorazione): non selezionato di base. */
  lavorazione?: boolean;
  /** Proposto «in evidenza» (apertura della galleria del sito). */
  evidenza?: boolean;
};

const m = (nome: string) => `2025/06/${nome}`;

export const GALLERIA_ENVIRA: LavoroDaImportare[] = [
  { spettacolo: "Agorà", categoria: "Televisione", anno: null, foto: [m("Agora.webp")] },
  { spettacolo: "Ape Maia – Il musical", categoria: "Teatro", anno: null, foto: [m("Ape-maia-musical.png")] },
  { spettacolo: "Bar Stella", categoria: "Televisione", anno: null, foto: [m("Bar-Stella-diretta-28-12.webp")] },
  { spettacolo: "B come Sabato", categoria: "Televisione", anno: null, evidenza: true, foto: [1, 2, 3, 4, 5, 6, 7].map((n) => m(`B-come-sabato-0${n}.webp`)) },
  { spettacolo: "Champions 21", categoria: "Altro", anno: null, foto: [m("Champions-21.png")] },
  { spettacolo: "Check-Up", categoria: "Televisione", anno: null, foto: [m("check-up.webp")] },
  { spettacolo: "Cuori – Rai1", categoria: "Televisione", anno: null, foto: [m("Cuori-Rai1.webp")] },
  { spettacolo: "Destinazione Sanremo", categoria: "Televisione", anno: null, foto: [m("Destinazione-San-Remo-01.webp"), m("destinazione-san-remo-02.webp")] },
  { spettacolo: "Freeze", categoria: "Altro", anno: null, foto: [m("Freeze.png")] },
  { spettacolo: "Guarda… Stupisci", categoria: "Televisione", anno: null, foto: [m("Guarda.Stupisci.webp")] },
  { spettacolo: "L’amica geniale", categoria: "Televisione", anno: null, evidenza: true, foto: [m("Lamica-geniale-01.webp"), m("Lamica-geniale-02.webp")] },
  { spettacolo: "L’anno che verrà", categoria: "Televisione", anno: null, foto: [m("Lanno-che-verra.webp")] },
  { spettacolo: "Made in Sud – Conferenza stampa", categoria: "Televisione", anno: 2019, foto: [m("Conferenza-stampa-di-Made-in-Sud-2019.webp")] },
  { spettacolo: "Mine vaganti", categoria: "Teatro", anno: null, foto: [m("Mine-Vaganti-foto-di-Romolo-Eucalitto_da-sx-Mimma-Lovoi_Francesco-Pannofino_Sarah-Falanga_Caterina-Vertova_Paola-Minaccioni_Roberta-Astuti_Arturo-Muselli.webp")] },
  { spettacolo: "Prix Italia 2025", categoria: "Eventi e fiere", anno: 2025, foto: [m("Prix-Italia-2025.png")] },
  { spettacolo: "Reazione a catena 2020", categoria: "Televisione", anno: 2020, foto: [m("reazione-a-catena-2020-01.webp"), m("reazione-a-catena-2020-02.webp")] },
  { spettacolo: "Reazione a catena 2022", categoria: "Televisione", anno: 2022, foto: [m("reazione-a-catena-2022.webp")] },
  { spettacolo: "Salone del Libro", categoria: "Eventi e fiere", anno: null, foto: [m("Salone-del-Libro.webp")] },
  { spettacolo: "Sbandati", categoria: "Televisione", anno: null, foto: [m("sbandati.webp")] },
  { spettacolo: "Scanzonissima", categoria: "Televisione", anno: null, foto: [m("scanzonissima-01.webp"), m("scanzonissima-02.webp")] },
  { spettacolo: "Stasera tutto è possibile", categoria: "Televisione", anno: null, foto: [m("stasera-tutto-e-possibile.webp")] },
  { spettacolo: "Una storia da cantare", categoria: "Televisione", anno: null, foto: [m("una-storia-da-cantare.webp")] },
  { spettacolo: "Una vita da cantare", categoria: "Televisione", anno: null, foto: [m("una-vita-da-cantare.webp")] },
  { spettacolo: "Un posto al sole", categoria: "Televisione", anno: null, evidenza: true, foto: [m("un-posto-al-sole-01.webp")] },
  { spettacolo: "STEP 26", categoria: "Altro", anno: null, foto: [m("SCENOGRAFIA-STEP-26.png"), m("CIELO-STELLATO-STEP-26.png")] },
  { spettacolo: "Stanza inclinata", categoria: "Altro", anno: null, foto: [m("STANZA-INCLINATA-1-.png"), ...[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => m(`STANZA-INCLINATA-${n}.png`))] },
  { spettacolo: "Quadrotte laccate", categoria: "Altro", anno: null, foto: [m("Quadrotte-laccate.png")], lavorazione: true },
  { spettacolo: "Stampa su vinile", categoria: "Altro", anno: null, foto: [m("Stampa-su-vinile.png")], lavorazione: true },
];

/** Tipo MIME dall'estensione del file (serve al browser per decodificare l'immagine). */
export const tipoDaNome = (nome: string) => {
  const ext = nome.split(".").pop()?.toLowerCase();
  return ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
};
