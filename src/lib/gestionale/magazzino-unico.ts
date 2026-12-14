/**
 * Il magazzino, uno solo, visto in un elenco solo.
 *
 * Mette insieme quello che è stato portato da Mexal (articoli e varianti del Gestionale, con la
 * giacenza che viene dai movimenti) e quello che c'era già in officina (pezzi interi, sfridi,
 * posizione). Dove le due parti sono collegate (`gest_varianti.inventory_item_id`) fanno una riga
 * sola: la giacenza è quella del Gestionale, lo sfrido e la posizione vengono dall'officina.
 * Quello che non è ancora collegato compare lo stesso, e dice da dove viene.
 *
 * Ogni riga porta i suoi reparti: quelli di vendita dell'articolo e quello di officina. Una riga
 * senza reparti finisce fra i «senza reparto», che è il modo per accorgersene.
 *
 * Solo conti e raggruppamenti: niente letture e niente scritture.
 */
import { REPARTI, REPARTO_LABEL, type Articolo, type Reparto, type Variante } from "./types";
import type { ArticoloOfficina } from "./ponte-magazzino";

/** I reparti di officina, che stanno su `inventory_items.reparto`. */
export const REPARTI_OFFICINA = ["stampa", "tappezzeria", "falegnameria"] as const;
export type RepartoOfficina = (typeof REPARTI_OFFICINA)[number];

export const REPARTO_OFFICINA_LABEL: Record<RepartoOfficina, string> = {
  stampa: "Stampa", tappezzeria: "Tappezzeria", falegnameria: "Falegnameria",
};

/** Il nome con cui si mostra un reparto, di vendita o di officina. */
export function nomeReparto(chiave: string): string {
  if ((REPARTI as readonly string[]).includes(chiave)) return REPARTO_LABEL[chiave as Reparto];
  if ((REPARTI_OFFICINA as readonly string[]).includes(chiave)) return REPARTO_OFFICINA_LABEL[chiave as RepartoOfficina];
  return chiave;
}

/** L'articolo d'officina, con le quantità che il Gestionale non ha. */
export type GiacenzaOfficina = ArticoloOfficina & {
  qty_intera?: number | null;
  qty_sfrido?: number | null;
  posizione?: string | null;
  soglia_minima?: number | null;
};

export type VoceMagazzino = {
  /** L'id della variante se c'è, altrimenti quello dell'articolo d'officina. */
  id: string;
  /** Da dove viene la riga: collegata, solo nel Gestionale, solo in officina. */
  origine: "collegata" | "gestionale" | "officina";
  codice: string;
  nome: string;
  um: string;
  reparti: string[];
  /** Quanto ce n'è: dal Gestionale dove c'è, altrimenti dall'officina. */
  giacenza: number;
  /** Da dove viene il numero della giacenza: serve a non far credere che sia contabile. */
  giacenzaDa: "gestionale" | "officina";
  sfrido: number;
  posizione: string | null;
  sogliaMinima: number | null;
  costoUm: number | null;
  valore: number | null;
  varianteId: string | null;
  officinaId: string | null;
};

const arrotonda = (n: number, cifre = 3) => { const f = 10 ** cifre; return Math.round((n + Number.EPSILON) * f) / f; };
const numero = (v: unknown) => { const n = Number(v ?? 0); return Number.isFinite(n) ? n : 0; };

/**
 * Un elenco solo. `giacenze` è la quantità per variante, come la dà l'inventario del Gestionale.
 * Le varianti archiviate restano fuori; quelle a zero no, perché a magazzino lo zero è un'informazione.
 */
export function uniscoMagazzino(
  articoli: Articolo[],
  varianti: Variante[],
  giacenze: Map<string, number>,
  officina: GiacenzaOfficina[],
): VoceMagazzino[] {
  const perArticolo = new Map(articoli.map((a) => [a.id, a]));
  const perOfficina = new Map(officina.map((i) => [i.id, i]));
  const usati = new Set<string>();
  const voci: VoceMagazzino[] = [];

  for (const v of varianti) {
    if (v.archiviato_il) continue;
    const a = perArticolo.get(v.articolo_id);
    const inv = v.inventory_item_id ? perOfficina.get(v.inventory_item_id) : undefined;
    if (inv) usati.add(inv.id);
    const giacenza = arrotonda(giacenze.get(v.id) ?? 0);
    const costo = v.costo_um != null && Number(v.costo_um) > 0 ? Number(v.costo_um) : null;
    const repartiOfficina = inv?.reparto ? [String(inv.reparto)] : [];
    voci.push({
      id: v.id,
      origine: inv ? "collegata" : "gestionale",
      codice: [a?.codice, v.codice].filter(Boolean).join("/"),
      nome: [a?.nome?.trim() || a?.codice || "?", v.colore?.trim()].filter(Boolean).join(" · "),
      um: a?.um ?? "pz",
      reparti: [...(a?.reparti ?? []), ...repartiOfficina],
      giacenza,
      giacenzaDa: "gestionale",
      sfrido: arrotonda(numero(inv?.qty_sfrido)),
      posizione: inv?.posizione?.trim() || null,
      sogliaMinima: inv?.soglia_minima != null ? numero(inv.soglia_minima) : null,
      costoUm: costo,
      valore: costo == null ? null : arrotonda(giacenza * costo, 2),
      varianteId: v.id,
      officinaId: inv?.id ?? null,
    });
  }

  // quello che in officina c'è e nel Gestionale non è ancora arrivato
  for (const i of officina) {
    if (usati.has(i.id)) continue;
    const giacenza = arrotonda(numero(i.qty_intera));
    voci.push({
      id: i.id,
      origine: "officina",
      codice: i.code,
      nome: [i.nome?.trim() || i.material_name?.trim() || i.code, i.material_color?.trim()].filter(Boolean).join(" · "),
      um: i.um || "pz",
      reparti: i.reparto ? [String(i.reparto)] : [],
      giacenza,
      giacenzaDa: "officina",
      sfrido: arrotonda(numero(i.qty_sfrido)),
      posizione: i.posizione?.trim() || null,
      sogliaMinima: i.soglia_minima != null ? numero(i.soglia_minima) : null,
      costoUm: null,
      valore: null,
      varianteId: null,
      officinaId: i.id,
    });
  }

  return voci.sort((x, y) => x.nome.localeCompare(y.nome, "it") || x.codice.localeCompare(y.codice, "it"));
}

export type GruppoReparto = { chiave: string; nome: string; voci: VoceMagazzino[] };

/**
 * Le voci divise per reparto, tutti i reparti: prima quelli di vendita, poi quelli di officina,
 * poi i «senza reparto». Una voce che sta in più reparti compare in ognuno, perché in ognuno serve.
 * I reparti vuoti si mostrano lo stesso, per vedere dove il magazzino non è ancora assegnato.
 */
export function perReparto(voci: VoceMagazzino[], ancheVuoti = true): GruppoReparto[] {
  // «stampa» è insieme reparto di vendita e di officina: una scheda sola, non due uguali
  const chiavi = [...new Set([...REPARTI, ...REPARTI_OFFICINA] as string[])];
  const gruppi: GruppoReparto[] = chiavi.map((chiave) => ({
    chiave, nome: nomeReparto(chiave), voci: voci.filter((v) => v.reparti.includes(chiave)),
  }));
  const senza = voci.filter((v) => v.reparti.length === 0);
  if (senza.length > 0) gruppi.push({ chiave: "senza", nome: "Senza reparto", voci: senza });
  return ancheVuoti ? gruppi : gruppi.filter((g) => g.voci.length > 0);
}

/** Quanto c'è e quanto vale, per la riga di riepilogo. */
export function riepilogo(voci: VoceMagazzino[]) {
  const valore = voci.reduce((s, v) => s + (v.valore ?? 0), 0);
  return {
    voci: voci.length,
    collegate: voci.filter((v) => v.origine === "collegata").length,
    soloGestionale: voci.filter((v) => v.origine === "gestionale").length,
    soloOfficina: voci.filter((v) => v.origine === "officina").length,
    senzaReparto: voci.filter((v) => v.reparti.length === 0).length,
    sottoSoglia: voci.filter((v) => v.sogliaMinima != null && v.giacenza < v.sogliaMinima).length,
    inNegativo: voci.filter((v) => v.giacenza < 0).length,
    senzaCosto: voci.filter((v) => v.valore == null).length,
    valore: arrotonda(valore, 2),
  };
}

/** Cerca per nome, codice, colore o posizione. Query vuota = tutto. */
export function cercaVociMagazzino(voci: VoceMagazzino[], query: string): VoceMagazzino[] {
  const parole = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (parole.length === 0) return voci;
  return voci.filter((v) => {
    const testo = `${v.nome} ${v.codice} ${v.posizione ?? ""}`.toLowerCase();
    return parole.every((p) => testo.includes(p));
  });
}
