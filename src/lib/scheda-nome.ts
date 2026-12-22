import { supabase } from "@/integrations/supabase/client";

/**
 * Il nome della scheda di Progettazione segue il cliente: «CLIENTE» finché il preventivo non ha il numero,
 * poi «CLIENTE · Prev. 3091/2026». Lo si può sempre cambiare a mano dalla matita: il nome automatico torna
 * solo quando si sceglie un cliente o un preventivo prende il numero.
 */
const SEGNO = " · Prev. ";
const CON_NUMERO = /\s·\sPrev\.\s(\S.*)$/;
const LUNGHEZZA_MASSIMA = 90;

/** Il numero di preventivo scritto in fondo al nome di una scheda, se c'è. */
export const preventivoNelNome = (nome: string): string | null => CON_NUMERO.exec(nome.trim())?.[1]?.trim() || null;

/** Il nome della scheda per questo cliente, col numero del preventivo se lo ha già. */
export function nomeScheda(cliente: string, preventivo?: string | null): string {
  const numero = preventivo?.trim() || "";
  const coda = numero ? `${SEGNO}${numero}` : "";
  const nome = cliente.replace(/\s+/g, " ").trim() || "Progetto";
  // se è lungo si accorcia il cliente, mai il numero
  const spazio = Math.max(10, LUNGHEZZA_MASSIMA - coda.length);
  return `${nome.length > spazio ? `${nome.slice(0, spazio - 1).trimEnd()}…` : nome}${coda}`;
}

/** Cambiato il cliente: il nome nuovo tiene il numero di preventivo che la scheda aveva già. */
export const nomeConCliente = (nomeAttuale: string, cliente: string): string => nomeScheda(cliente, preventivoNelNome(nomeAttuale));

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const schedaAperta = (): string | null => {
  try { const id = localStorage.getItem("officina:active-draft"); return id && RE_UUID.test(id) ? id : null; } catch { return null; }
};

/**
 * Dà alla scheda il nome del cliente (e del preventivo, quando ha preso il numero) e avvisa la barra delle schede.
 * Senza `preventivo` resta quello già nel nome. Non fa mai fallire chi la chiama: se non riesce, il nome resta com'era.
 */
export async function rinominaSchedaPerCliente(dati: { cliente: string; preventivo?: string | null }, draftId: string | null = schedaAperta()): Promise<string | null> {
  if (!draftId || !dati.cliente.trim()) return null;
  try {
    const { data } = await supabase.from("design_drafts").select("name").eq("id", draftId).maybeSingle();
    if (!data) return null;
    const attuale = String((data as { name?: string }).name ?? "");
    const nome = dati.preventivo ? nomeScheda(dati.cliente, dati.preventivo) : nomeConCliente(attuale, dati.cliente);
    if (nome === attuale) return nome;
    const { error } = await supabase.from("design_drafts").update({ name: nome }).eq("id", draftId);
    if (error) return null;
    window.dispatchEvent(new CustomEvent("officina:scheda-rinominata", { detail: { id: draftId, nome } }));
    return nome;
  } catch { return null; }
}
