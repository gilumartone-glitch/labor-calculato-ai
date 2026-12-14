/**
 * Il listino del Gestionale è il listino generale: ogni articolo dice in quali reparti di Vendite
 * si può usare, e ogni reparto vede solo i propri. Qui si mettono insieme articolo e variante
 * in una voce sola, quella che i reparti mostrano e scelgono.
 *
 * Solo aritmetica e filtri: niente letture e niente scritture.
 */
import { REPARTI, type Articolo, type Reparto, type Variante } from "./types";

/** Una riga del listino come la vede un reparto: l'articolo con la sua variante. */
export type VoceListino = {
  /** Identificativo della voce: è la variante, perché è lei che porta misure e prezzo. */
  id: string;
  articoloId: string;
  codice: string;
  codiceVariante: string;
  nome: string;
  um: "m" | "m2" | "pz";
  categoria: string;
  reparti: Reparto[];
  colore: string | null;
  spessoreMm: number | null;
  altezzaCm: number | null;
  formatoMm: { larghezza: number; altezza: number } | null;
  prezzoUm: number | null;
};

const numero = (v: unknown): number | null => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Mette insieme articolo e variante. Torna null se l'articolo non c'è più. */
export function voceDi(articolo: Articolo | undefined, variante: Variante): VoceListino | null {
  if (!articolo) return null;
  const largMm = numero(variante.formato_larghezza_mm);
  const altMm = numero(variante.formato_altezza_mm);
  return {
    id: variante.id,
    articoloId: articolo.id,
    codice: articolo.codice,
    codiceVariante: variante.codice,
    nome: [articolo.nome?.trim(), variante.colore?.trim()].filter(Boolean).join(" · ") || articolo.codice,
    um: articolo.um,
    categoria: articolo.categoria,
    reparti: articolo.reparti ?? [],
    colore: variante.colore?.trim() || null,
    spessoreMm: numero(variante.spessore_mm),
    altezzaCm: numero(variante.altezza_cm),
    formatoMm: largMm && altMm ? { larghezza: largMm, altezza: altMm } : null,
    prezzoUm: numero(variante.prezzo_um),
  };
}

/** Le voci che un reparto può usare, in ordine di nome. */
export function vociDelReparto(articoli: Articolo[], varianti: Variante[], reparto: Reparto): VoceListino[] {
  const ammessi = new Map(articoli.filter((a) => (a.reparti ?? []).includes(reparto)).map((a) => [a.id, a]));
  return varianti
    .map((v) => voceDi(ammessi.get(v.articolo_id), v))
    .filter((v): v is VoceListino => v != null)
    .sort((a, b) => a.nome.localeCompare(b.nome, "it") || a.codiceVariante.localeCompare(b.codiceVariante, "it"));
}

/** Quanti articoli ha ogni reparto: serve a dire subito dove il listino è ancora vuoto. */
export function contaPerReparto(articoli: Articolo[]): Record<Reparto, number> {
  const conto = Object.fromEntries(REPARTI.map((r) => [r, 0])) as Record<Reparto, number>;
  for (const a of articoli) for (const r of a.reparti ?? []) if (r in conto) conto[r] += 1;
  return conto;
}

/** Cerca per nome, codice articolo, codice variante o colore. Query vuota = tutto. */
export function cercaVoci(voci: VoceListino[], query: string): VoceListino[] {
  const q = query.trim().toLowerCase();
  if (!q) return voci;
  const parole = q.split(/\s+/);
  return voci.filter((v) => {
    const testo = `${v.nome} ${v.codice} ${v.codiceVariante} ${v.colore ?? ""}`.toLowerCase();
    return parole.every((p) => testo.includes(p));
  });
}

/** I reparti dopo aver acceso o spento uno: senza doppioni e nell'ordine fisso. */
export function conReparto(reparti: Reparto[], reparto: Reparto, acceso: boolean): Reparto[] {
  const insieme = new Set(reparti);
  if (acceso) insieme.add(reparto); else insieme.delete(reparto);
  return REPARTI.filter((r) => insieme.has(r));
}
