import { supabase } from "@/integrations/supabase/client";

const PREFISSO = "email_firma:";
export type FirmeEmail = Record<string, string>;

export async function leggiFirmeEmail(): Promise<FirmeEmail> {
  const { data, error } = await supabase.from("gest_impostazioni").select("chiave, valore").like("chiave", `${PREFISSO}%`);
  if (error) throw new Error("Non è stato possibile leggere le firme delle email. Riprova.");
  return Object.fromEntries((data ?? []).map((r) => [r.chiave.slice(PREFISSO.length), r.valore]));
}

export async function salvaFirmaEmail(indirizzo: string, firma: string): Promise<void> {
  const { error } = await supabase.from("gest_impostazioni").upsert({
    chiave: `${PREFISSO}${indirizzo.trim().toLowerCase()}`, valore: firma.trim(),
    descrizione: "Firma delle email della casella",
  }, { onConflict: "chiave" });
  if (error) throw new Error(error.message);
}

/** La chiusura precompilata può essere sostituita dalla firma della casella. */
export function firmaPredefinita(testo: string): string {
  const m = [...testo.matchAll(/\nCordiali saluti\n/gi)].pop();
  const inizio = m ? m.index! : -1;
  return inizio < 0 ? "" : testo.slice(inizio + 1).trimEnd();
}

/** Cambiare mittente non deve duplicare firme né cancellare modifiche manuali. */
export function cambiaFirma(testo: string, precedente: string, successiva: string): string {
  const t = testo.trimEnd();
  if (precedente && !t.endsWith(precedente)) return testo;
  const corpo = precedente ? t.slice(0, -precedente.length).trimEnd() : t;
  return successiva ? `${corpo}\n\n${successiva}` : corpo;
}