/**
 * Copia notturna automatica: tutto il database, ogni notte alle 2, in uno spazio esterno (S3) fuori da Lovable.
 * La fa la funzione `gestionale-copia`; qui ci sono solo le chiamate e la regola dell'avviso.
 * Spazio, chiavi e parola si scrivono in Impostazioni › Copia di sicurezza e non tornano mai al browser.
 */
import { supabase } from "@/integrations/supabase/client";

export type CopiaFatta = {
  id: number; giorno: string; origine: "automatica" | "manuale"; stato: "in_corso" | "ok" | "errore";
  avviata_il: string; finita_il: string | null; tabelle: number; righe: number; byte: number; parti: number; tolte: number; errore: string | null;
};
export type StatoCopiaNotturna = {
  indirizzo: string; bucket: string; regione: string;
  chiave_presente: boolean; parola_presente: boolean; pronta: boolean; attiva: boolean; ultime: CopiaFatta[];
};

async function chiama<T>(corpo: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("gestionale-copia", { body: corpo });
  if (error) {
    // la funzione risponde con un messaggio anche quando rifiuta: va letto dal corpo
    const ctx = (error as { context?: Response }).context;
    const dett = ctx && typeof ctx.json === "function" ? await ctx.json().catch(() => null) : null;
    throw new Error(dett?.error ?? "Il servizio della copia notturna non risponde.");
  }
  if (data?.error && !("ok" in data)) throw new Error(data.error);
  return data as T;
}

export const statoCopiaNotturna = () => chiama<StatoCopiaNotturna>({ azione: "stato" });
export const salvaCopiaNotturna = (d: { indirizzo: string; bucket: string; regione: string; chiave_id?: string; chiave_segreta?: string; parola?: string; cambia_parola?: boolean }) =>
  chiama<StatoCopiaNotturna>({ azione: "salva", ...d });
export const provaCopiaNotturna = () => chiama<{ ok: boolean; error?: string }>({ azione: "prova" });
export const attivaCopiaNotturna = (attiva: boolean) => chiama<StatoCopiaNotturna>({ azione: "attiva", attiva });
export const copiaAdesso = () => chiama<StatoCopiaNotturna>({ azione: "adesso" });
/** Porta avanti di un giro la copia in corso (la pagina aperta la fa procedere senza aspettare il minuto del pianificatore). */
export const avanzaCopia = () => chiama<StatoCopiaNotturna>({ azione: "avanza" });

/** Quanto pesa, scritto per le persone. */
export function pesoLeggibile(byte: number): string {
  if (byte < 1024 * 1024) return `${Math.max(1, Math.round(byte / 1024))} KB`;
  return `${(byte / 1024 / 1024).toLocaleString("it-IT", { maximumFractionDigits: 1 })} MB`;
}

/**
 * Che cosa dire in alto nel Gestionale: niente se va tutto bene.
 * Avvisa se la copia automatica è accesa e l'ultima è fallita, oppure se da più di 36 ore non ce n'è una riuscita.
 */
export function allarmeCopia(stato: Pick<StatoCopiaNotturna, "attiva" | "ultime"> | null, adesso: Date): string | null {
  if (!stato || !stato.attiva) return null;
  const finite = stato.ultime.filter((c) => c.stato !== "in_corso");
  const ultima = finite[0];
  const riuscita = finite.find((c) => c.stato === "ok");
  if (ultima && ultima.stato === "errore") return `L'ultima copia notturna non è riuscita: ${ultima.errore ?? "errore"}`;
  const ore = riuscita ? (adesso.getTime() - new Date(riuscita.finita_il ?? riuscita.avviata_il).getTime()) / 3_600_000 : Infinity;
  if (!riuscita) {
    // appena accesa: si aspetta la prima notte prima di allarmare
    return null;
  }
  if (ore > 36) return `Da ${Math.floor(ore / 24)} giorni non c'è una copia notturna riuscita.`;
  return null;
}
