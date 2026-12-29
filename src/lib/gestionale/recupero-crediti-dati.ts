/** Letture e scritture del recupero crediti: il registro degli avvisi e la spunta di esonero. Le regole stanno in `recupero-crediti.ts`. */
import { supabase } from "@/integrations/supabase/client";
import { inBase64, type ContestoEmail } from "./invio-email";
import type { SollecitoPassato } from "./recupero-crediti";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

/** Gli avvisi già inviati. `disponibile` falso finché la tabella non c'è (migrazione non ancora applicata). */
export async function elencoSolleciti(): Promise<{ disponibile: boolean; solleciti: (SollecitoPassato & { id: number; totale: number; destinatari: string[] })[] }> {
  const { data, error } = await db.from("gest_solleciti").select("id, anagrafica_id, numero_avviso, scadenze, creato_il, totale, destinatari").order("creato_il", { ascending: false }).limit(5000);
  if (error) return { disponibile: false, solleciti: [] };
  return { disponibile: true, solleciti: (data as { id: number; anagrafica_id: string; numero_avviso: number; scadenze: string[]; creato_il: string; totale: number; destinatari: string[] }[]).map((x) => ({ ...x, totale: Number(x.totale) })) };
}

/** Segna l'avviso come inviato: il numero lo decide il database e lo restituisce. */
export async function registraSollecito(s: { anagrafica_id: string; scadenze: string[]; totale: number; alGiorno: string; destinatari: string[]; mittente: string }): Promise<number> {
  const { data, error } = await db.rpc("gest_registra_sollecito", {
    _anagrafica_id: s.anagrafica_id, _scadenze: s.scadenze, _totale: s.totale, _al_giorno: s.alGiorno, _destinatari: s.destinatari, _mittente: s.mittente,
  });
  if (error) throw new Error(error.message);
  return Number(data);
}

export async function impostaEsonero(anagraficaId: string, esonera: boolean): Promise<void> {
  const { error } = await db.from("gest_anagrafiche").update({ esonera_recupero_crediti: esonera }).eq("id", anagraficaId);
  if (error) throw new Error(error.message);
}

/** Spedisce l'avviso: più PDF insieme e l'impaginazione del sollecito (carattere dei documenti, logo dopo i saluti, dati in calce). */
export async function inviaSollecito(m: {
  anagrafica_id: string; da: string; a: string[]; oggetto: string; testo: string; allegati: { nome: string; byte: Uint8Array }[];
}): Promise<void> {
  const contesto: ContestoEmail = "estratto_conto";
  const { data, error } = await supabase.functions.invoke("gestionale-invia-email", {
    body: {
      azione: "invia", stile: "sollecito", contesto, anagrafica_id: m.anagrafica_id, da: m.da, a: m.a, cc: [], oggetto: m.oggetto, testo: m.testo,
      allegati: m.allegati.map((x) => ({ nome: x.nome, base64: inBase64(x.byte) })),
    },
  });
  if (error) {
    let motivo = error.message;
    try { const corpo = await (error as { context?: Response }).context?.json(); if (corpo?.error) motivo = corpo.error; } catch { /* resta il messaggio generico */ }
    throw new Error(motivo);
  }
  if (!data?.inviata) throw new Error(data?.error ?? "Il server non ha confermato l'invio.");
}
