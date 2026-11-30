// Articoli di Mexal → articoli e varianti del Gestionale. Solo la proposta: chi la usa decide cosa salvare.
// La variante prende SEMPRE il codice di Mexal, così giacenze e documenti vecchi si ritrovano per codice.
import { leggiFoglioXml } from "./mexal-export";
import type { Categoria, UnitaMisura } from "./types";

export type ArticoloMexal = { codice: string; descrizione: string; um: string; costo: number | null; iva: string | null };

/** Legge la stampa «Anagrafica Articoli per Excel» di Mexal. */
export function leggiArticoliMexal(xml: string): ArticoloMexal[] {
  const righe = leggiFoglioXml(xml);
  const testata = righe.findIndex((r) => r[3] === "Codice" && r[4] === "Descrizione");
  if (testata < 0 || !righe.some((r) => Object.values(r).some((v) => v.startsWith("Anagrafica Articoli")))) {
    throw new Error("Non è la stampa «Anagrafica Articoli per Excel» di Mexal.");
  }
  const costo = (s: string | undefined) => (s && /^\d+(\.\d+)?$/.test(s) ? Number(s) : null);
  return righe.slice(testata + 1)
    .filter((r) => r[1] === "A" && r[3] && r[4])
    .map((r) => ({ codice: r[3], descrizione: r[4].replace(/\s+/g, " ").trim(), um: (r[6] ?? "").toUpperCase(), costo: costo(r[13]) ?? costo(r[11]), iva: r[9] ?? null }));
}

export type VarianteProposta = { codice: string; colore: string | null; costo_um: number | null; note: string };
export type ArticoloProposto = { codice: string; nome: string; categoria: Categoria; um: UnitaMisura; note: string | null; varianti: VarianteProposta[] };

const UM: Record<string, UnitaMisura> = { MT: "m", M: "m", ML: "m", MQ: "m2", M2: "m2" };
const TESSUTO = /VELLUT|MOLTON|TELA\b|TULLE|VOILE|RASO|TNT|TESSUT|COTONE|JUTA|GARZA|OSCURANTE|BUIO|MOQUETTE|FELTRO|VELOUR|CANVAS|LYCRA|SATIN/i;
const PANNELLO = /FOREX|MDF|PANNELL|COMPENSATO|MULTISTRATO|PLEXI|LEXAN|POLICARB|D-?BOND|DIBOND|TRUCIOLARE|OSB\b|POLIONDA|CARTONGESSO/i;
/** «ELEA POLYANE-251_TEATRO»: stesso materiale, tanti colori. È l'unico schema abbastanza chiaro da raggruppare da soli. */
const SCHEMA_COLORE = /^(.+?)\s*-\s*(\w+)_(.+)$/;

/**
 * Propone articoli e varianti. Raggruppa in un solo articolo solo le descrizioni «NOME-numero_COLORE»;
 * tutto il resto diventa un articolo con una variante, da riunire a mano dopo se serve.
 * `soloCodici`: se indicato (es. i codici presenti nell'inventario) gli altri si saltano.
 */
export function proponiArticoli(mexal: ArticoloMexal[], soloCodici?: Set<string>): ArticoloProposto[] {
  const gruppi = new Map<string, ArticoloProposto>();
  const singoli: ArticoloProposto[] = [];
  for (const a of mexal) {
    if (soloCodici && !soloCodici.has(a.codice)) continue;
    const um = UM[a.um] ?? "pz";
    const nota = `Da Mexal: ${a.descrizione}${UM[a.um] || ["PZ", "NR", ""].includes(a.um) ? "" : ` · unità in Mexal: ${a.um}`}`;
    const categoria: Categoria = PANNELLO.test(a.descrizione) ? "pannello" : TESSUTO.test(a.descrizione) ? "tessuto" : "altro";
    const m = SCHEMA_COLORE.exec(a.descrizione);
    if (m) {
      const nome = m[1].trim();
      const chiave = `${nome.toUpperCase()}|${um}`;
      let g = gruppi.get(chiave);
      if (!g) {
        g = { codice: nome.toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, ""), nome, categoria, um, note: "Raggruppato da Mexal per colore", varianti: [] };
        gruppi.set(chiave, g);
      }
      let colore = `${m[3].trim()} (${m[2]})`;
      if (g.varianti.some((v) => v.colore === colore)) colore = `${colore} ${a.codice}`;
      g.varianti.push({ codice: a.codice, colore, costo_um: a.costo, note: nota });
    } else {
      singoli.push({ codice: a.codice, nome: a.descrizione, categoria, um, note: null, varianti: [{ codice: a.codice, colore: null, costo_um: a.costo, note: nota }] });
    }
  }
  // un «gruppo» con un solo colore resta un articolo normale, con il suo codice di Mexal
  const esito = [...gruppi.values()].map((g) => (g.varianti.length > 1 ? g : { ...g, codice: g.varianti[0].codice, note: null }));
  return [...esito, ...singoli].sort((x, y) => x.nome.localeCompare(y.nome, "it", { numeric: true }));
}

const k = (s: string) => s.trim().toUpperCase();
/** Toglie dalla proposta quello che c'è già (per codice), contando cosa resta da creare. */
export function daCreare(proposta: ArticoloProposto[], codiciArticoli: string[], codiciVarianti: string[]) {
  const art = new Set(codiciArticoli.map(k));
  const varianti = new Set(codiciVarianti.map(k));
  const articoli = proposta
    .map((a) => ({ ...a, esiste: art.has(k(a.codice)), varianti: a.varianti.filter((v) => !varianti.has(k(v.codice))) }))
    .filter((a) => a.varianti.length > 0);
  return { articoli, nuoviArticoli: articoli.filter((a) => !a.esiste).length, nuoveVarianti: articoli.reduce((s, a) => s + a.varianti.length, 0) };
}
