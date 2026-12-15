/**
 * Una voce del listino del Gestionale diventa una riga di materiale di Falegnameria.
 * La riga è una fotografia (nome, unità, costo): il listino non viene toccato e la riga
 * resta modificabile nel progetto. Solo conversioni: niente letture e niente scritture.
 */
import type { Articolo, Variante } from "./gestionale/types";
import type { WorkshopFreeMaterial, WorkshopMaterialCategory } from "./workshop-shared";

const UNITA: Record<string, string> = { m: "m", m2: "m²", pz: "pz" };

const positivo = (v: unknown): number | null => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Nome leggibile: articolo, colore, spessore e formato, saltando quello che manca. */
export function nomeVoceListino(articolo: Pick<Articolo, "nome" | "codice">, variante: Variante): string {
  const sp = positivo(variante.spessore_mm);
  const l = positivo(variante.formato_larghezza_mm);
  const a = positivo(variante.formato_altezza_mm);
  const h = positivo(variante.altezza_cm);
  return [
    articolo.nome?.trim() || articolo.codice,
    variante.colore?.trim(),
    sp ? `${sp} mm` : null,
    l && a ? `${l}×${a} mm` : h ? `h ${h} cm` : null,
  ].filter(Boolean).join(" · ");
}

/** In Falegnameria i materiali sono costi: vale il costo d'acquisto; se manca, il prezzo di listino. */
export function costoVoceListino(variante: Pick<Variante, "costo_um" | "prezzo_um">): { valore: number; origine: "costo" | "prezzo" | "nessuno" } {
  const costo = positivo(variante.costo_um);
  if (costo) return { valore: costo, origine: "costo" };
  const prezzo = positivo(variante.prezzo_um);
  if (prezzo) return { valore: prezzo, origine: "prezzo" };
  return { valore: 0, origine: "nessuno" };
}

export function materialeDaListino(
  articolo: Pick<Articolo, "nome" | "codice" | "um">,
  variante: Variante,
  category: WorkshopMaterialCategory,
  libera = false,
): { custom: WorkshopFreeMaterial; unitCost: number } {
  return {
    custom: {
      name: nomeVoceListino(articolo, variante),
      unit: UNITA[articolo.um] ?? "pz",
      category,
      listinoVarianteId: variante.id,
      listinoCodice: variante.codice || articolo.codice,
      ...(libera ? { libera: true } : {}),
    },
    unitCost: costoVoceListino(variante).valore,
  };
}

/** Testo di ricerca senza i caratteri che romperebbero il filtro. */
export const puliziaRicerca = (q: string): string => q.replace(/[,()%*\\"]/g, " ").replace(/\s+/g, " ").trim();

/** Tiene le varianti in cui compaiono tutte le parole cercate, fra nome, colore, misure e codici. */
export function filtraVarianti(articoli: Articolo[], varianti: Variante[], testo: string): Variante[] {
  const parole = puliziaRicerca(testo).toLowerCase().split(" ").filter(Boolean);
  const perId = new Map(articoli.map((a) => [a.id, a]));
  return varianti.filter((v) => {
    const a = perId.get(v.articolo_id);
    if (!a) return false;
    const dove = `${nomeVoceListino(a, v)} ${a.codice} ${v.codice}`.toLowerCase();
    return parole.every((p) => dove.includes(p));
  });
}
