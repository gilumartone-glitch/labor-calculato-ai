import { supabase } from "@/integrations/supabase/client";
import { codiceDaNome, pulisciUnita, type Attributo, type AttributoBozza, type ValoreAttributo, type ValorePronto } from "./attributi";
import type {
  Articolo, Variante, NuovoArticolo, NuovaVariante, GiacenzaVariante, GiacenzaBagno,
  PezzaGiacenza, Movimento,
} from "./types";
import { REPARTI, type Reparto, type RepartoScheda } from "./types";

// Le tabelle gest_* non sono ancora nei tipi generati (src/integrations/supabase/types.ts):
// finché non vengono rigenerati, l'accesso passa da qui con i tipi dichiarati a mano.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const num = (v: unknown): number => (v == null ? 0 : Number(v));
const numNull = (v: unknown): number | null => (v == null ? null : Number(v));

const esito = <T,>(res: { data: T | null; error: { message: string } | null }): T => {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
};

const normalizzaVariante = (r: Variante): Variante => ({
  ...r,
  altezza_cm: numNull(r.altezza_cm),
  peso_gm2: numNull(r.peso_gm2),
  spessore_mm: numNull(r.spessore_mm),
  costo_um: numNull(r.costo_um),
  prezzo_um: numNull(r.prezzo_um),
  prezzo_taglio_um: numNull(r.prezzo_taglio_um),
});

/** I reparti arrivano sempre come elenco, anche da un articolo scritto prima che il campo esistesse. */
const normalizzaArticolo = (a: Articolo): Articolo => ({
  ...a,
  reparti: Array.isArray(a?.reparti) ? REPARTI.filter((r) => a.reparti.includes(r)) : [],
  peso_gm2: numNull(a?.peso_gm2),
  altezza_pezzo: a?.altezza_pezzo === "verticale" ? "verticale" : "orizzontale",
  figlio_maggiore: a?.figlio_maggiore || null,
  caratteristiche: a?.caratteristiche && typeof a.caratteristiche === "object" ? a.caratteristiche : {},
});

export async function elencoArticoli(): Promise<Articolo[]> {
  return esito<Articolo[]>(
    await db.from("gest_articoli").select("*").is("archiviato_il", null).order("nome"),
  ).map(normalizzaArticolo);
}

/** Cambia i reparti che possono usare un articolo. Non tocca nient'altro della scheda. */
export async function impostaRepartiArticolo(articoloId: string, reparti: Reparto[]): Promise<void> {
  // senza doppioni e nell'ordine fisso dei reparti, così il campo resta leggibile
  const puliti = REPARTI.filter((r) => reparti.includes(r));
  esito(await db.from("gest_articoli").update({ reparti: puliti }).eq("id", articoloId));
}

export async function elencoVarianti(): Promise<Variante[]> {
  const righe = esito<Variante[]>(
    await db.from("gest_varianti").select("*").is("archiviato_il", null).order("codice"),
  );
  return righe.map(normalizzaVariante);
}

/** Cerca nel listino: il database filtra gli articoli sulla parola più lunga (nome o codice), così
 *  funziona anche con migliaia di articoli; le altre parole si confrontano poi con la variante
 *  (colore, spessore, codice) da chi mostra i risultati. */
export async function cercaNelListino(testo: string): Promise<{ articoli: Articolo[]; varianti: Variante[] }> {
  let q = db.from("gest_articoli").select("*").is("archiviato_il", null).order("nome").order("id").limit(60);
  const parola = testo.split(/\s+/).filter(Boolean).sort((a, b) => b.length - a.length)[0];
  if (parola) q = q.or(`nome.ilike.%${parola}%,codice.ilike.%${parola}%`);
  const articoli = esito<Articolo[]>(await q).map(normalizzaArticolo);
  if (!articoli.length) return { articoli, varianti: [] };
  const varianti = esito<Variante[]>(
    await db.from("gest_varianti").select("*").is("archiviato_il", null)
      .in("articolo_id", articoli.map((a) => a.id)).order("codice").order("id").limit(1000),
  ).map(normalizzaVariante);
  return { articoli, varianti };
}

export async function creaArticolo(dati: NuovoArticolo): Promise<Articolo> {
  const reparti = REPARTI.filter((r) => (dati.reparti ?? []).includes(r));
  // fornitore e «usa codice fornitore» si nominano solo se indicati: così funziona anche dove le colonne non ci sono ancora
  const { fornitore_id, usa_codice_fornitore, peso_gm2, caratteristiche, ...resto } = dati;
  const riga: Record<string, unknown> = { ...resto, reparti };
  if (fornitore_id) riga.fornitore_id = fornitore_id;
  if (usa_codice_fornitore) riga.usa_codice_fornitore = true;
  if (peso_gm2 != null) riga.peso_gm2 = peso_gm2;
  if (caratteristiche && Object.keys(caratteristiche).length > 0) riga.caratteristiche = caratteristiche;
  return normalizzaArticolo(esito<Articolo>(await db.from("gest_articoli").insert(riga).select("*").single()));
}

/** Mette gli stessi valori su più varianti in un colpo solo. Scrive solo i campi passati. */
export async function aggiornaVariantiInBlocco(ids: string[], patch: Record<string, number | null>): Promise<void> {
  if (ids.length === 0 || Object.keys(patch).length === 0) return;
  // a blocchi, per non mandare una richiesta sterminata quando le varianti sono tante
  for (let i = 0; i < ids.length; i += 100) {
    esito(await db.from("gest_varianti").update(patch).in("id", ids.slice(i, i + 100)));
  }
}

/** Lega una variante del listino all'articolo del magazzino d'officina: sono la stessa cosa. */
export async function collegaVarianteAInventario(varianteId: string, inventoryItemId: string | null): Promise<void> {
  esito(await db.from("gest_varianti").update({ inventory_item_id: inventoryItemId }).eq("id", varianteId));
}

/** Cambia i dati di una variante dalla sua scheda: prezzi, codice del fornitore, note. Scrive solo i campi passati. */
export async function aggiornaVariante(id: string, patch: Partial<Pick<Variante, "prezzo_um" | "prezzo_taglio_um" | "costo_um" | "codice_fornitore" | "note">>): Promise<void> {
  if (Object.keys(patch).length === 0) return;
  esito(await db.from("gest_varianti").update(patch).eq("id", id));
}

/** Cambia le note di un articolo (per le vernici: consumo e classe raggiunta). */
export async function aggiornaNoteArticolo(id: string, note: string | null): Promise<void> {
  esito(await db.from("gest_articoli").update({ note }).eq("id", id));
}

/** Cambia il peso al m² del prodotto (vale per tutte le varianti). */
export async function aggiornaPesoArticolo(id: string, peso_gm2: number | null): Promise<void> {
  esito(await db.from("gest_articoli").update({ peso_gm2 }).eq("id", id));
}

/** Tessuti: cambia come si mette l'altezza del rotolo nel pezzo. */
export async function aggiornaAltezzaPezzo(id: string, altezza_pezzo: "orizzontale" | "verticale"): Promise<void> {
  esito(await db.from("gest_articoli").update({ altezza_pezzo }).eq("id", id));
}

/** Cambia la caratteristica che raggruppa le varianti sotto il prodotto (null = colore). */
export async function aggiornaFiglioMaggiore(id: string, figlio_maggiore: string | null): Promise<void> {
  esito(await db.from("gest_articoli").update({ figlio_maggiore }).eq("id", id));
}

/** Corregge il nome di un articolo che esiste già. Non tocca nient'altro della scheda. */
export async function rinominaArticolo(id: string, nome: string): Promise<void> {
  esito(await db.from("gest_articoli").update({ nome }).eq("id", id));
}

export async function creaVariante(dati: NuovaVariante): Promise<Variante> {
  // senza attributi aggiunti la colonna non si nomina: così funziona anche dove non esiste ancora
  const { attributi, codice_fornitore, ...resto } = dati;
  const riga: Record<string, unknown> = attributi && Object.keys(attributi).length > 0 ? { ...resto, attributi } : { ...resto };
  if (codice_fornitore) riga.codice_fornitore = codice_fornitore;
  return normalizzaVariante(esito<Variante>(await db.from("gest_varianti").insert(riga).select("*").single()));
}

/** Gli attributi dell'azienda, ognuno con i suoi valori registrati. null = il modulo non è ancora attivo sul server. */
export async function elencoAttributi(): Promise<Attributo[] | null> {
  const [a, v] = await Promise.all([
    db.from("gest_attributi").select("*").order("ordine").order("nome"),
    db.from("gest_attributi_valori").select("id, attributo_id, etichetta, chiave, numero, numero2, unita, ordine, archiviato_il").order("ordine").limit(5000),
  ]);
  if (a.error || v.error) return null;
  const valori = (v.data as ValoreAttributo[]).map((x) => ({ ...x, numero: numNull(x.numero), numero2: numNull(x.numero2), ordine: Number(x.ordine) || 0 }));
  return (a.data as Attributo[]).map((x) => ({
    ...x, unita_ammesse: x.unita_ammesse ?? [], categorie: x.categorie ?? [], dipende_valori: x.dipende_valori ?? [], ordine: Number(x.ordine) || 0,
    valori: valori.filter((y) => y.attributo_id === x.id),
  }));
}
const campiAttributo = (a: AttributoBozza) => ({
  nome: a.nome.replace(/\s+/g, " ").trim(), unita_ammesse: a.tipo === "testo" ? [] : pulisciUnita(a.unita_ammesse), categorie: a.categorie,
  dipende_da: a.dipende_da || null, dipende_valori: a.dipende_da ? a.dipende_valori : [], ruolo: a.ruolo || null,
});
export async function creaAttributo(a: AttributoBozza, presi: string[], ordine: number): Promise<string> {
  const riga = esito<{ id: string }>(await db.from("gest_attributi").insert({ codice: codiceDaNome(a.nome, presi), tipo: a.tipo, ordine, ...campiAttributo(a) }).select("id").single());
  return riga.id;
}
/** Di un attributo esistente si cambia tutto tranne la chiave e il tipo: le varianti e i valori registrati li usano. */
export async function aggiornaAttributo(id: string, a: AttributoBozza): Promise<void> {
  esito(await db.from("gest_attributi").update(campiAttributo(a)).eq("id", id));
}
export async function ordinaAttributo(id: string, ordine: number): Promise<void> {
  esito(await db.from("gest_attributi").update({ ordine }).eq("id", id));
}
/** Archiviato non si propone più sui prodotti nuovi; i valori già scelti sulle varianti restano. */
export async function archiviaAttributo(id: string, archivia = true): Promise<void> {
  esito(await db.from("gest_attributi").update({ archiviato_il: archivia ? new Date().toISOString() : null }).eq("id", id));
}
/** Registra un valore nuovo di un attributo e lo restituisce. La scritta arriva già composta da `componiValore`. */
export async function creaValoreAttributo(attributoId: string, v: ValorePronto, ordine = 0): Promise<ValoreAttributo> {
  const r = esito<ValoreAttributo>(await db.from("gest_attributi_valori").insert({ attributo_id: attributoId, ...v, ordine }).select("id, attributo_id, etichetta, chiave, numero, numero2, unita, ordine, archiviato_il").single());
  return { ...r, numero: numNull(r.numero), numero2: numNull(r.numero2), ordine: Number(r.ordine) || 0 };
}
/** Corregge un valore registrato: le varianti che lo usano mostrano subito la scritta nuova. */
export async function aggiornaValoreAttributo(id: string, v: ValorePronto): Promise<void> {
  esito(await db.from("gest_attributi_valori").update(v).eq("id", id));
}
export async function archiviaValoreAttributo(id: string, archivia = true): Promise<void> {
  esito(await db.from("gest_attributi_valori").update({ archiviato_il: archivia ? new Date().toISOString() : null }).eq("id", id));
}


/** Archiviazione: il record resta nel database e nello storico, ma esce dagli elenchi. */
export async function archiviaArticolo(id: string): Promise<void> {
  esito(await db.from("gest_articoli").update({ archiviato_il: new Date().toISOString() }).eq("id", id));
}

export async function archiviaVariante(id: string): Promise<void> {
  esito(await db.from("gest_varianti").update({ archiviato_il: new Date().toISOString() }).eq("id", id));
}

export async function giacenzeVarianti(): Promise<GiacenzaVariante[]> {
  const righe = esito<GiacenzaVariante[]>(await db.from("gest_giacenze_varianti").select("variante_id, giacenza, impegnato, disponibile"));
  return righe.map((r) => ({ variante_id: r.variante_id, giacenza: num(r.giacenza), impegnato: num(r.impegnato), disponibile: num(r.disponibile) }));
}

export async function giacenzeBagni(varianteId: string): Promise<GiacenzaBagno[]> {
  const righe = esito<GiacenzaBagno[]>(
    await db.from("gest_giacenze_bagno").select("*").eq("variante_id", varianteId).order("codice_bagno"),
  );
  return righe.map((r) => ({
    ...r,
    pezze: num(r.pezze),
    metri: num(r.metri),
    pezza_piu_lunga_m: numNull(r.pezza_piu_lunga_m),
  }));
}

export async function elencoPezze(varianteId: string): Promise<PezzaGiacenza[]> {
  const righe = esito<PezzaGiacenza[]>(
    await db.from("gest_giacenze_pezze").select("*").eq("variante_id", varianteId).order("created_at", { ascending: false }),
  );
  return righe.map((r) => ({
    ...r,
    lunghezza_iniziale_m: num(r.lunghezza_iniziale_m),
    residuo_m: num(r.residuo_m),
  }));
}

/** Cerca una pezza dal codice letto sull'etichetta. */
export async function trovaPezza(codice: string): Promise<PezzaGiacenza | null> {
  const { data, error } = await db.from("gest_giacenze_pezze").select("*").eq("codice", codice.trim().toUpperCase()).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? { ...data, lunghezza_iniziale_m: num(data.lunghezza_iniziale_m), residuo_m: num(data.residuo_m) } : null;
}

export async function caricaPezza(p: {
  varianteId: string;
  metri: number;
  codiceBagno?: string | null;
  posizione?: string | null;
  fornitore?: string | null;
  nota?: string | null;
}): Promise<{ id: string; codice: string }> {
  return esito<{ id: string; codice: string }>(
    await db.rpc("gest_carica_pezza", {
      _variante_id: p.varianteId,
      _metri: p.metri,
      _codice_bagno: p.codiceBagno ?? null,
      _posizione: p.posizione ?? null,
      _fornitore: p.fornitore ?? null,
      _nota: p.nota ?? null,
    }),
  );
}

/** Registra un taglio e restituisce i metri residui della pezza. */
export async function tagliaPezza(p: {
  pezzaId: string;
  metri: number;
  rifTipo?: string | null;
  rifId?: string | null;
  nota?: string | null;
}): Promise<number> {
  return num(
    esito<number>(
      await db.rpc("gest_taglia_pezza", {
        _pezza_id: p.pezzaId,
        _metri: p.metri,
        _rif_tipo: p.rifTipo ?? null,
        _rif_id: p.rifId ?? null,
        _nota: p.nota ?? null,
      }),
    ),
  );
}

export async function elencoMovimenti(limite = 200): Promise<Movimento[]> {
  const righe = esito<Movimento[]>(
    await db.from("gest_movimenti").select("*").order("id", { ascending: false }).limit(limite),
  );
  return righe.map((r) => ({ ...r, quantita: num(r.quantita) }));
}

export async function stornaMovimento(movimentoId: number, nota?: string): Promise<void> {
  esito(await db.rpc("gest_storna_movimento", { _movimento_id: movimentoId, _nota: nota ?? null }));
}
/** Aggiunge un'unità di misura a quelle dell'attributo (da un prodotto, mentre si registra un valore). */
export async function impostaUnitaAttributo(id: string, unita: string[]): Promise<void> {
  esito(await db.from("gest_attributi").update({ unita_ammesse: pulisciUnita(unita) }).eq("id", id));
}
/** L'ordine in cui un valore compare nell'elenco del suo attributo (0 = ordine naturale: alfabetico o dal più piccolo). */
export async function ordinaValoreAttributo(id: string, ordine: number): Promise<void> {
  esito(await db.from("gest_attributi_valori").update({ ordine }).eq("id", id));
}

/** I reparti del listino, anche quelli archiviati. null = la tabella non c'è ancora sul server (valgono i sei di sempre). */
export async function elencoReparti(): Promise<RepartoScheda[] | null> {
  const { data, error } = await db.from("gest_reparti").select("codice, nome, sigla, ordine, archiviato_il").order("ordine").order("nome");
  if (error) return null;
  return (data as RepartoScheda[]).map((r) => ({ ...r, ordine: Number(r.ordine) || 0 }));
}
export async function creaReparto(r: { codice: string; nome: string; sigla: string; ordine: number }): Promise<void> {
  esito(await db.from("gest_reparti").insert({ codice: r.codice, nome: r.nome.replace(/\s+/g, " ").trim(), sigla: r.sigla.trim().toUpperCase(), ordine: r.ordine }));
}
/** Di un reparto si cambiano nome, sigla e ordine: la chiave no, gli articoli la usano. */
export async function aggiornaReparto(codice: string, r: { nome?: string; sigla?: string; ordine?: number; archiviato_il?: string | null }): Promise<void> {
  const riga: Record<string, unknown> = {};
  if (r.nome !== undefined) riga.nome = r.nome.replace(/\s+/g, " ").trim();
  if (r.sigla !== undefined) riga.sigla = r.sigla.trim().toUpperCase();
  if (r.ordine !== undefined) riga.ordine = r.ordine;
  if (r.archiviato_il !== undefined) riga.archiviato_il = r.archiviato_il;
  esito(await db.from("gest_reparti").update(riga).eq("codice", codice));
}

export type RigaStoria = {
  id: string; variante_id: string; quantita: number; prezzo_unitario: number; sconto_pct: number; um: string | null;
  documento_id: string; tipo: string; numero: number | null; anno: number | null; data: string; riferimento_esterno: string | null; controparte: string;
};
/** La storia di un prodotto: le righe dei documenti confermati (non i preventivi) in cui compaiono le sue varianti, dalla più recente. */
export async function storiaProdotto(variantiIds: string[]): Promise<RigaStoria[]> {
  if (variantiIds.length === 0) return [];
  const { data, error } = await db.from("gest_documenti_righe")
    .select("id, variante_id, quantita, prezzo_unitario, sconto_pct, um, documento:gest_documenti!inner(id, tipo, numero, anno, data, stato, riferimento_esterno, intestatario)")
    .in("variante_id", variantiIds).eq("documento.stato", "confermato").neq("documento.tipo", "preventivo").limit(2000);
  if (error) throw new Error(error.message);
  type R = { id: string; variante_id: string; quantita: number; prezzo_unitario: number; sconto_pct: number; um: string | null; documento: { id: string; tipo: string; numero: number | null; anno: number | null; data: string; riferimento_esterno: string | null; intestatario: { ragione_sociale?: string } | null } };
  return (data as R[]).map((r) => ({
    id: r.id, variante_id: r.variante_id, quantita: Number(r.quantita), prezzo_unitario: Number(r.prezzo_unitario), sconto_pct: Number(r.sconto_pct) || 0, um: r.um,
    documento_id: r.documento.id, tipo: r.documento.tipo, numero: r.documento.numero, anno: r.documento.anno, data: r.documento.data,
    riferimento_esterno: r.documento.riferimento_esterno, controparte: r.documento.intestatario?.ragione_sociale ?? "",
  })).sort((a, b) => b.data.localeCompare(a.data));
}

/** Il fornitore abituale di un articolo e se sui documenti deve uscire col codice del fornitore. */
export async function impostaFornitoreArticolo(id: string, fornitoreId: string | null, usaCodiceFornitore: boolean): Promise<void> {
  esito(await db.from("gest_articoli").update({ fornitore_id: fornitoreId, usa_codice_fornitore: usaCodiceFornitore }).eq("id", id));
}
/** Sulla scheda di un fornitore: per i suoi articoli vale sempre il suo codice. */
export async function impostaUsaCodiceFornitore(anagraficaId: string, usa: boolean): Promise<void> {
  esito(await db.from("gest_anagrafiche").update({ usa_codice_fornitore: usa }).eq("id", anagraficaId));
}
/** Da chi è stata comprata ogni variante: dai DDT in entrata e dalle fatture fornitori confermati. Chiave = id della variante. */
export async function fornitoriDegliAcquisti(): Promise<Record<string, string[]>> {
  const { data, error } = await db.from("gest_documenti_righe")
    .select("variante_id, documento:gest_documenti!inner(tipo, stato, intestatario)")
    .not("variante_id", "is", null).eq("documento.stato", "confermato").in("documento.tipo", ["bolla_carico", "fattura_fornitore"]).limit(5000);
  if (error) return {};
  const esitoMappa: Record<string, string[]> = {};
  for (const r of data as { variante_id: string; documento: { intestatario: { ragione_sociale?: string } | null } }[]) {
    const nome = r.documento.intestatario?.ragione_sociale?.trim();
    if (!nome) continue;
    const l = (esitoMappa[r.variante_id] ??= []);
    if (!l.includes(nome)) l.push(nome);
  }
  return esitoMappa;
}
