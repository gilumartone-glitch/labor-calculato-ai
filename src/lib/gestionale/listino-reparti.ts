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

/* ====== Riempire in blocco le varianti di un articolo ====== */

/** I campi che si possono mettere su tutte le varianti insieme. Quelli lasciati fuori non si toccano. */
export type CampiInBlocco = {
  altezza_cm?: number | null;
  spessore_mm?: number | null;
  prezzo_um?: number | null;
  costo_um?: number | null;
};

/**
 * Quali varianti cambierebbero davvero, e come.
 *
 * Con `soloVuoti` si riempiono solo i campi che oggi non hanno un valore: così non si sovrascrive
 * un prezzo giusto con uno uguale per tutti. Senza, si sostituisce quello che c'è.
 * Le varianti che resterebbero identiche non compaiono: non ha senso riscriverle.
 */
export function varantiDaCambiare(
  varianti: Variante[],
  articoloId: string,
  campi: CampiInBlocco,
  soloVuoti: boolean,
): { id: string; codice: string; patch: CampiInBlocco }[] {
  const chiavi = (Object.keys(campi) as (keyof CampiInBlocco)[]).filter((k) => campi[k] != null && Number(campi[k]) > 0);
  if (chiavi.length === 0) return [];
  const esito: { id: string; codice: string; patch: CampiInBlocco }[] = [];
  for (const v of varianti) {
    if (v.articolo_id !== articoloId || v.archiviato_il) continue;
    const patch: CampiInBlocco = {};
    for (const k of chiavi) {
      const attuale = v[k];
      const vuoto = attuale == null || Number(attuale) === 0;
      if (soloVuoti && !vuoto) continue;
      if (Number(attuale) === Number(campi[k])) continue;
      patch[k] = campi[k];
    }
    if (Object.keys(patch).length > 0) esito.push({ id: v.id, codice: v.codice, patch });
  }
  return esito;
}

/** Che cosa fare dei reparti di più articoli insieme. */
export type ModoReparti = "lascia" | "aggiungi" | "togli" | "imposta";
export type RichiestaMassiva = { modoReparti: ModoReparti; reparti: Reparto[]; campi: CampiInBlocco; soloVuoti: boolean };
export type PianoMassivo = {
  /** Gli articoli a cui cambiano davvero i reparti, con prima e dopo. */
  reparti: { id: string; nome: string; prima: Reparto[]; dopo: Reparto[] }[];
  /** Le varianti a cui cambia davvero qualcosa. */
  varianti: { id: string; codice: string; articolo_id: string; patch: CampiInBlocco }[];
  /** In quanti articoli stanno quelle varianti. */
  articoliConVarianti: number;
};

/**
 * Modifica di più articoli insieme: prepara che cosa cambierebbe, senza scrivere niente.
 * Fa le stesse cose che si fanno su un articolo solo (reparti, e i valori di «Tutte le varianti»),
 * e lascia fuori quello che resterebbe uguale: così la conferma mostra i numeri veri.
 */
export function pianoMassivo(articoli: Articolo[], varianti: Variante[], r: RichiestaMassiva): PianoMassivo {
  const piano: PianoMassivo = { reparti: [], varianti: [], articoliConVarianti: 0 };
  const scelti = REPARTI.filter((x) => r.reparti.includes(x));
  for (const a of articoli) {
    if (a.archiviato_il) continue;
    const prima = REPARTI.filter((x) => (a.reparti ?? []).includes(x));
    const dopo = r.modoReparti === "aggiungi" ? REPARTI.filter((x) => prima.includes(x) || scelti.includes(x))
      : r.modoReparti === "togli" ? prima.filter((x) => !scelti.includes(x))
      : r.modoReparti === "imposta" ? scelti : prima;
    if (dopo.join(",") !== prima.join(",")) piano.reparti.push({ id: a.id, nome: a.nome, prima, dopo });
    const sue = varantiDaCambiare(varianti, a.id, r.campi, r.soloVuoti);
    if (sue.length > 0) piano.articoliConVarianti += 1;
    for (const v of sue) piano.varianti.push({ ...v, articolo_id: a.id });
  }
  return piano;
}
