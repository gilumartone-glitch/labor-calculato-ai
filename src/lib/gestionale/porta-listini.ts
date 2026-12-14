/**
 * Porta nel listino generale i prodotti che oggi stanno nei listini dei reparti di Vendite.
 *
 * Aggiunge, non sostituisce: i listini dei reparti restano dove sono e continuano a funzionare,
 * qui si creano gli articoli corrispondenti nel Gestionale, già assegnati al loro reparto.
 * Un prodotto che è già nel listino generale non si tocca e non si duplica.
 *
 * Questo file prepara soltanto il piano: non legge e non scrive niente. Lo esegue chi lo chiama.
 */
import type { Articolo, Categoria, NuovaVariante, NuovoArticolo, Reparto, UnitaMisura } from "./types";

/** Un prodotto di un listino di reparto, ridotto a quello che serve per farne un articolo. */
export type ProdottoDiReparto = {
  /** Identificativo nel listino del reparto: serve solo a ritrovarlo nel referto. */
  id: string;
  nome: string;
  reparto: Reparto;
  categoria: Categoria;
  um: UnitaMisura;
  /** Le varianti: colori, misure di latta, tipi. Vuoto = una variante sola, «STD». */
  varianti: { codice: string; colore?: string | null; prezzo?: number | null; costo?: number | null;
    altezzaCm?: number | null; spessoreMm?: number | null; nota?: string | null }[];
  nota?: string | null;
};

export type VoceDaCreare = {
  origineId: string;
  articolo: NuovoArticolo;
  varianti: Omit<NuovaVariante, "articolo_id">[];
};

export type Piano = {
  daCreare: VoceDaCreare[];
  /** Prodotti che nel listino generale ci sono già: si lasciano stare. */
  giaPresenti: { origineId: string; articoloId: string; nome: string; codice: string; reparto: Reparto; repartiAttuali: Reparto[]; haIlReparto: boolean }[];
  /** Prodotti che non si possono portare, col motivo. */
  scartati: { origineId: string; nome: string; motivo: string }[];
};

/** Un codice leggibile ricavato dal nome: lettere e cifre, al massimo dieci caratteri. */
export function codiceDa(nome: string, prefisso: string): string {
  const pulito = nome
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toUpperCase().replace(/[^A-Z0-9]+/g, "")
    .slice(0, 10 - prefisso.length);
  return `${prefisso}${pulito || "X"}`;
}

const PREFISSO: Record<Reparto, string> = {
  danza: "DNZ", pavimenti: "PAV", ignifugo: "IGN", stampa: "STP", tessuti: "TSS", nastri: "NST",
};

/** Lo stesso nome, scritto in modo diverso, resta lo stesso prodotto. */
const chiaveNome = (n: string) => n.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Prepara il piano: che cosa si crea, che cosa c'è già, che cosa non si può portare.
 * Non modifica niente e si può rileggere quante volte si vuole.
 */
export function preparaPiano(prodotti: ProdottoDiReparto[], esistenti: Articolo[]): Piano {
  const perNome = new Map(esistenti.map((a) => [chiaveNome(a.nome), a]));
  const codiciPresi = new Set(esistenti.map((a) => a.codice.toUpperCase()));
  const piano: Piano = { daCreare: [], giaPresenti: [], scartati: [] };

  for (const p of prodotti) {
    const nome = p.nome.trim();
    if (!nome) {
      piano.scartati.push({ origineId: p.id, nome: "(senza nome)", motivo: "non ha un nome" });
      continue;
    }
    const gia = perNome.get(chiaveNome(nome));
    if (gia) {
      piano.giaPresenti.push({ origineId: p.id, articoloId: gia.id, nome, codice: gia.codice, reparto: p.reparto, repartiAttuali: gia.reparti ?? [], haIlReparto: (gia.reparti ?? []).includes(p.reparto) });
      continue;
    }

    // un codice che non esiste già, nemmeno fra quelli che stiamo per creare
    const base = codiceDa(nome, PREFISSO[p.reparto]);
    let codice = base;
    let n = 2;
    while (codiciPresi.has(codice)) { codice = `${base.slice(0, 9)}${n}`; n += 1; }
    codiciPresi.add(codice);

    const varianti = (p.varianti.length > 0 ? p.varianti : [{ codice: "STD" }]).map((v, i) => {
      const cod = (v.codice ?? "").trim().toUpperCase().replace(/[^A-Z0-9]+/g, "").slice(0, 10) || `V${i + 1}`;
      return {
        codice: cod,
        colore: v.colore?.trim() || null,
        prezzo_um: v.prezzo != null && v.prezzo > 0 ? v.prezzo : null,
        costo_um: v.costo != null && v.costo > 0 ? v.costo : null,
        altezza_cm: v.altezzaCm != null && v.altezzaCm > 0 ? v.altezzaCm : null,
        spessore_mm: v.spessoreMm != null && v.spessoreMm > 0 ? v.spessoreMm : null,
        note: v.nota?.trim() || null,
      } as Omit<NuovaVariante, "articolo_id">;
    });

    // due varianti non possono avere lo stesso codice nello stesso articolo
    const visti = new Set<string>();
    for (const v of varianti) {
      let c = v.codice;
      let k = 2;
      while (visti.has(c)) { c = `${v.codice.slice(0, 8)}${k}`; k += 1; }
      visti.add(c);
      v.codice = c;
    }

    piano.daCreare.push({
      origineId: p.id,
      articolo: { codice, nome, categoria: p.categoria, um: p.um, reparti: [p.reparto], note: p.nota?.trim() || null },
      varianti,
    });
    perNome.set(chiaveNome(nome), { id: "", codice, nome, categoria: p.categoria, um: p.um, note: null, reparti: [p.reparto], archiviato_il: null });
  }

  return piano;
}

/** Il riassunto da mostrare prima di procedere. */
export function riassunto(piano: Piano): string {
  const nuoviReparti = piano.giaPresenti.filter((g) => !g.haIlReparto).length;
  const pezzi = [
    `${piano.daCreare.length} da creare`,
    piano.giaPresenti.length ? `${piano.giaPresenti.length} già nel listino${nuoviReparti ? ` (${nuoviReparti} da assegnare al reparto)` : ""}` : "",
    piano.scartati.length ? `${piano.scartati.length} da saltare` : "",
  ].filter(Boolean);
  return pezzi.join(" · ");
}
