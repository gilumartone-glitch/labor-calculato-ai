import { supabase } from "@/integrations/supabase/client";

/** Gestionale › Impostazioni › Servizi: la chiave di Claude per il confronto prezzi della Stampa 3D.
 *  La chiave sta cifrata sul server (gest_segreti) e non torna mai al browser. */
export type StatoClaude = { disponibile: boolean; attivo: boolean; aggiornato_il: string | null; motivo?: string };

async function chiama<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("stampa3d-concorrenza", { body });
  if (error) {
    let motivo = error.message;
    try { const corpo = await (error as { context?: Response }).context?.json(); if (corpo?.error) motivo = corpo.error; } catch { /* resta il messaggio generico */ }
    throw new Error(motivo);
  }
  return data as T;
}

export async function statoChiaveClaude(): Promise<StatoClaude> {
  try {
    const s = await chiama<Partial<StatoClaude>>({ azione: "servizio_stato" });
    if (typeof s?.attivo !== "boolean") return { disponibile: false, attivo: false, aggiornato_il: null, motivo: "La funzione sul server non è aggiornata." };
    return { disponibile: s.disponibile !== false, attivo: s.attivo, aggiornato_il: s.aggiornato_il ?? null, motivo: s.disponibile === false ? "La tabella dei servizi non c'è ancora sul server." : undefined };
  } catch (e) { return { disponibile: false, attivo: false, aggiornato_il: null, motivo: e instanceof Error ? e.message : String(e) }; }
}

/** Salva la chiave (cifrata, sul server). Chiave vuota = confronto spento. */
export async function salvaChiaveClaude(chiave: string): Promise<void> {
  await chiama({ azione: "servizio_chiave", chiave: chiave.trim() });
}
