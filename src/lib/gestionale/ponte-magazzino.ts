/**
 * Il ponte fra il magazzino del Gestionale e quello dell'officina.
 *
 * Sono due anagrafiche nate separate: il Gestionale tiene articoli e varianti (carichi, scarichi,
 * giacenza, valore), l'officina tiene i suoi articoli con pezzi interi, sfridi, posizione e
 * prenotazioni delle commesse. `gest_varianti.inventory_item_id` le lega: una variante e un
 * articolo d'officina che si corrispondono sono la stessa cosa vista da due parti.
 *
 * Qui si propone l'abbinamento, non lo si impone: si accostano solo le coppie sicure
 * (stesso codice, oppure stesso nome e stesso colore), il resto resta da decidere a mano.
 *
 * Solo confronti: niente letture e niente scritture.
 */
import type { Articolo, Variante } from "./types";

/** Quel poco che serve qui di un articolo del magazzino d'officina. */
export type ArticoloOfficina = {
  id: string;
  code: string;
  nome: string;
  um: string;
  reparto?: string | null;
  material_name?: string | null;
  material_color?: string | null;
};

export type Coppia = {
  varianteId: string;
  articoloOfficinaId: string;
  /** Come si sono riconosciute: serve a spiegarlo a chi conferma. */
  motivo: "codice" | "nome e colore";
  etichettaGestionale: string;
  etichettaOfficina: string;
};

export type Ponte = {
  /** Già legate: non si toccano. */
  gia: { varianteId: string; articoloOfficinaId: string }[];
  /** Coppie sicure proposte, da confermare. */
  proposte: Coppia[];
  /** Varianti del Gestionale senza corrispondente in officina. */
  soloGestionale: { varianteId: string; etichetta: string; codice: string }[];
  /** Articoli d'officina senza corrispondente nel Gestionale. */
  soloOfficina: { articoloOfficinaId: string; etichetta: string; codice: string }[];
};

/** Confronto indulgente: niente accenti, niente maiuscole, niente segni, spazi normalizzati. */
export const normalizza = (t: string | null | undefined): string =>
  String(t ?? "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Come si legge una variante del Gestionale. */
export const etichettaVariante = (a: Articolo | undefined, v: Variante): string =>
  [a?.nome?.trim() || a?.codice || "?", v.colore?.trim(), v.codice].filter(Boolean).join(" · ");

/** Come si legge un articolo d'officina. */
export const etichettaOfficina = (i: ArticoloOfficina): string =>
  [i.nome?.trim() || i.material_name?.trim() || i.code, i.material_color?.trim()].filter(Boolean).join(" · ");

/** Il nome con cui un articolo d'officina si fa riconoscere. */
const nomeOfficina = (i: ArticoloOfficina) => normalizza(i.material_name || i.nome);
const coloreOfficina = (i: ArticoloOfficina) => normalizza(i.material_color);

/**
 * Accosta le due anagrafiche. Un articolo d'officina si propone a una sola variante e viceversa:
 * se due varianti si contendono lo stesso articolo, nessuna delle due lo prende, perché un
 * abbinamento sbagliato sposterebbe giacenze vere.
 */
export function costruisciPonte(articoli: Articolo[], varianti: Variante[], officina: ArticoloOfficina[]): Ponte {
  const perArticolo = new Map(articoli.map((a) => [a.id, a]));
  const vive = varianti.filter((v) => !v.archiviato_il);
  const ponte: Ponte = { gia: [], proposte: [], soloGestionale: [], soloOfficina: [] };

  const presi = new Set<string>();
  const daAbbinare: Variante[] = [];
  for (const v of vive) {
    if (v.inventory_item_id) {
      ponte.gia.push({ varianteId: v.id, articoloOfficinaId: v.inventory_item_id });
      presi.add(v.inventory_item_id);
    } else {
      daAbbinare.push(v);
    }
  }
  const liberi = officina.filter((i) => !presi.has(i.id));

  // chi si candida a chi: prima per codice, poi per nome e colore
  const candidati = new Map<string, { item: ArticoloOfficina; motivo: Coppia["motivo"] }[]>();
  for (const v of daAbbinare) {
    const art = perArticolo.get(v.articolo_id);
    const codici = new Set([normalizza(v.codice), normalizza(`${art?.codice ?? ""} ${v.codice}`), normalizza(`${art?.codice ?? ""}${v.codice}`)].filter(Boolean));
    const nome = normalizza(art?.nome);
    const colore = normalizza(v.colore);
    const trovati: { item: ArticoloOfficina; motivo: Coppia["motivo"] }[] = [];
    for (const i of liberi) {
      if (codici.has(normalizza(i.code))) { trovati.push({ item: i, motivo: "codice" }); continue; }
      // il colore deve esserci da tutte e due le parti: senza, il nome da solo non basta
      if (nome && nome === nomeOfficina(i) && colore && colore === coloreOfficina(i)) trovati.push({ item: i, motivo: "nome e colore" });
    }
    candidati.set(v.id, trovati);
  }

  // un articolo d'officina conteso da più varianti non si assegna a nessuna
  const quanteVolte = new Map<string, number>();
  for (const lista of candidati.values()) {
    const unici = new Set(lista.map((x) => x.item.id));
    for (const id of unici) quanteVolte.set(id, (quanteVolte.get(id) ?? 0) + 1);
  }

  const assegnati = new Set<string>();
  for (const v of daAbbinare) {
    const art = perArticolo.get(v.articolo_id);
    const lista = (candidati.get(v.id) ?? []).filter((x) => (quanteVolte.get(x.item.id) ?? 0) === 1 && !assegnati.has(x.item.id));
    // una variante con due candidati diversi resta da decidere a mano
    const perCodice = lista.filter((x) => x.motivo === "codice");
    const scelta = perCodice.length === 1 ? perCodice[0] : lista.length === 1 ? lista[0] : null;
    if (!scelta) {
      ponte.soloGestionale.push({ varianteId: v.id, etichetta: etichettaVariante(art, v), codice: v.codice });
      continue;
    }
    assegnati.add(scelta.item.id);
    ponte.proposte.push({
      varianteId: v.id,
      articoloOfficinaId: scelta.item.id,
      motivo: scelta.motivo,
      etichettaGestionale: etichettaVariante(art, v),
      etichettaOfficina: etichettaOfficina(scelta.item),
    });
  }

  for (const i of liberi) {
    if (assegnati.has(i.id)) continue;
    ponte.soloOfficina.push({ articoloOfficinaId: i.id, etichetta: etichettaOfficina(i), codice: i.code });
  }

  return ponte;
}

/** Il riassunto da mostrare prima di confermare. */
export function riassuntoPonte(p: Ponte): string {
  return [
    `${p.gia.length} già collegate`,
    `${p.proposte.length} da collegare`,
    p.soloGestionale.length ? `${p.soloGestionale.length} solo nel Gestionale` : "",
    p.soloOfficina.length ? `${p.soloOfficina.length} solo in officina` : "",
  ].filter(Boolean).join(" · ");
}
