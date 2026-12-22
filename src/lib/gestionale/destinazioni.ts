import { supabase } from "@/integrations/supabase/client";

/**
 * Il luogo di destinazione di una spedizione. I clienti ne hanno più d'uno (sede, teatri, magazzini): stanno in
 * `gest_destinazioni`, si gestiscono dalla scheda del cliente e non si cancellano, si archiviano.
 * Quando un lavoro va al Flow il luogo scelto si COPIA sull'ordine di produzione (`production_orders.destinazione`):
 * la Logistica lo legge da lì, senza passare dal Gestionale, e resta quello anche se l'indirizzo del cliente cambia.
 * Sull'ordine `null` vuol dire «da scegliere»: lo indica la Logistica prima di consegnare.
 */
export type Luogo = {
  nome: string;
  presso: string | null;
  indirizzo: string;
  cap: string | null;
  citta: string | null;
  provincia: string | null;
  nazione: string;
  telefono: string | null;
  note: string | null;
};
export type Destinazione = Luogo & { id: string; anagrafica_id: string; predefinita: boolean };

export const LUOGO_VUOTO: Luogo = { nome: "", presso: null, indirizzo: "", cap: null, citta: null, provincia: null, nazione: "IT", telefono: null, note: null };

const pulito = (v: unknown): string | null => { const t = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : ""; return t || null; };

/** Il luogo com'è scritto (anche da un ordine vecchio o da un modulo a metà), con i campi in ordine; null se non è un luogo. */
export function comeLuogo(v: unknown): Luogo | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const indirizzo = pulito(o.indirizzo);
  if (!indirizzo) return null;
  return {
    nome: pulito(o.nome) ?? "", presso: pulito(o.presso), indirizzo, cap: pulito(o.cap), citta: pulito(o.citta),
    provincia: pulito(o.provincia)?.toUpperCase() ?? null, nazione: (pulito(o.nazione) ?? "IT").toUpperCase(), telefono: pulito(o.telefono), note: pulito(o.note),
  };
}

/** Che cosa manca per poter spedire a questo luogo: senza via e città il corriere non parte. */
export function mancaNelLuogo(l: Partial<Luogo> | null | undefined): string[] {
  const manca: string[] = [];
  if (!pulito(l?.indirizzo)) manca.push("l'indirizzo");
  if (!pulito(l?.citta)) manca.push("la città");
  return manca;
}

/** Il luogo su una riga, come si legge in Logistica: «Teatro Bellini · Via Conte di Ruvo 14, 80135 Napoli (NA)». */
export function testoLuogo(l: Luogo): string {
  const citta = [l.cap, l.citta].filter(Boolean).join(" ") + (l.provincia ? ` (${l.provincia})` : "");
  const via = [l.indirizzo, citta.trim()].filter(Boolean).join(", ");
  return [l.nome, via + (l.nazione && l.nazione !== "IT" ? ` - ${l.nazione}` : "")].filter(Boolean).join(" · ");
}

/** La sede del cliente come luogo di destinazione, se ha almeno la via. */
export function luogoDaSede(a: { ragione_sociale: string; indirizzo: string | null; cap: string | null; citta: string | null; provincia: string | null; nazione: string | null; telefono: string | null } | null | undefined): Luogo | null {
  if (!a) return null;
  return comeLuogo({ nome: "Sede", indirizzo: a.indirizzo, cap: a.cap, citta: a.citta, provincia: a.provincia, nazione: a.nazione, telefono: a.telefono });
}

export type Consegna = "ritiro" | "mezzo_proprio" | "corriere" | "spedizione";
/**
 * Mandando un lavoro al Flow: con una consegna a domicilio serve il luogo, oppure la scelta esplicita «lo scelgo dopo».
 * Torna il motivo per cui non si può procedere, o null se va bene. Col ritiro del cliente il luogo non serve.
 */
export function controllaDestinazione(consegna: Consegna, luogo: Partial<Luogo> | null, dopo: boolean): string | null {
  if (consegna === "ritiro" || dopo) return null;
  if (!luogo) return "Scegli il luogo di destinazione, oppure segna «Lo scelgo dopo».";
  const manca = mancaNelLuogo(luogo);
  return manca.length ? `Al luogo di destinazione manca ${manca.join(" e ")}: completalo, oppure segna «Lo scelgo dopo».` : null;
}

/* ---- archivio degli indirizzi del cliente ---- */
// Accesso tipizzato a mano: vedi nota in ./api.ts
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const comeDestinazione = (r: any): Destinazione => ({ ...(comeLuogo(r) ?? { ...LUOGO_VUOTO }), nome: String(r.nome ?? ""), id: r.id, anagrafica_id: r.anagrafica_id, predefinita: r.predefinita === true });

/** Gli indirizzi di spedizione del cliente, prima il predefinito, poi per nome. Vuoto anche se la tabella non c'è ancora sul server. */
export async function elencoDestinazioni(anagraficaId: string): Promise<Destinazione[]> {
  const { data, error } = await db.from("gest_destinazioni").select("*").eq("anagrafica_id", anagraficaId).is("archiviata_il", null).order("predefinita", { ascending: false }).order("nome");
  if (error || !data) return [];
  return (data as unknown[]).map(comeDestinazione);
}

/** Crea o aggiorna un indirizzo del cliente. Se diventa il predefinito, lo toglie prima all'altro. */
export async function salvaDestinazione(anagraficaId: string, luogo: Luogo, opzioni: { id?: string; predefinita?: boolean } = {}): Promise<Destinazione> {
  const l = comeLuogo(luogo);
  if (!l) throw new Error("All'indirizzo di spedizione manca la via.");
  const dati = { ...l, nome: l.nome || l.citta || "Indirizzo", anagrafica_id: anagraficaId, predefinita: opzioni.predefinita === true, updated_at: new Date().toISOString() };
  if (dati.predefinita) {
    let q = db.from("gest_destinazioni").update({ predefinita: false }).eq("anagrafica_id", anagraficaId).eq("predefinita", true);
    if (opzioni.id) q = q.neq("id", opzioni.id);
    const { error } = await q;
    if (error) throw new Error(error.message);
  }
  const esito = opzioni.id
    ? await db.from("gest_destinazioni").update(dati).eq("id", opzioni.id).select("*").single()
    : await db.from("gest_destinazioni").insert(dati).select("*").single();
  if (esito.error) throw new Error(/gest_destinazioni/.test(esito.error.message) && /does not exist|schema cache/i.test(esito.error.message) ? "Gli indirizzi di spedizione non sono ancora attivi sul server." : esito.error.message);
  return comeDestinazione(esito.data);
}

/** Toglie un indirizzo dall'elenco del cliente (resta in archivio: gli ordini già partiti ne hanno la copia). */
export async function archiviaDestinazione(id: string): Promise<void> {
  const { error } = await db.from("gest_destinazioni").update({ archiviata_il: new Date().toISOString(), predefinita: false }).eq("id", id);
  if (error) throw new Error(error.message);
}
