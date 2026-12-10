// Invio delle fatture elettroniche allo SDI tramite l'intermediario (Openapi).
// Tutto passa dalla funzione sul server "gestionale-sdi": la chiave non arriva mai al browser.
import { supabase } from "@/integrations/supabase/client";

// deno-lint-ignore no-explicit-any
const db = supabase as any; // eslint-disable-line @typescript-eslint/no-explicit-any

export type AmbienteSdi = "prova" | "produzione";
export type StatoInvioSdi = "inviata" | "consegnata" | "mancata_consegna" | "scartata" | "errore";
export type NotificaSdi = { tipo: string; messaggio: string; data: string | null; file: string | null };
export type InvioSdi = {
  id: string; ambiente: AmbienteSdi; documento_id: string | null; autofattura_id: string | null; nome_file: string;
  uuid_esterno: string | null; stato: StatoInvioSdi; messaggio: string | null; notifiche: NotificaSdi[]; inviata_il: string; aggiornata_il: string;
};
export type StatoSdi = { disponibile: boolean; ambiente: AmbienteSdi; chiave_prova: boolean; chiave_produzione: boolean; pronto: boolean; motivo?: string };
export type AziendaSdi = { ambiente: AmbienteSdi; registrata: boolean; firma?: boolean; conservazione?: boolean; email?: string | null };
export type Riferimento = { documento_id: string } | { autofattura_id: string };

export const STATO_SDI: Record<StatoInvioSdi, { etichetta: string; spiegazione: string; tono: "attesa" | "bene" | "male" }> = {
  inviata: { etichetta: "Inviata, in attesa dello SDI", spiegazione: "Lo SDI di solito risponde in pochi minuti, al massimo entro 5 giorni.", tono: "attesa" },
  consegnata: { etichetta: "Consegnata", spiegazione: "Lo SDI ha accettato la fattura e l'ha consegnata al destinatario.", tono: "bene" },
  mancata_consegna: { etichetta: "Emessa, consegna non riuscita", spiegazione: "La fattura è valida ed è nel cassetto fiscale del cliente, ma lo SDI non è riuscito a recapitarla: conviene mandargli la copia.", tono: "attesa" },
  scartata: { etichetta: "Scartata dallo SDI", spiegazione: "Per il fisco la fattura non è stata emessa: va corretto l'errore e rinviata, con lo stesso numero, entro 5 giorni.", tono: "male" },
  errore: { etichetta: "Invio non riuscito", spiegazione: "Il file non è arrivato allo SDI: si può riprovare.", tono: "male" },
};

/** Un documento si può (ri)inviare? In produzione solo se non c'è già un invio andato a buon fine o in attesa. */
export function siPuoInviare(invii: Pick<InvioSdi, "ambiente" | "stato">[], ambiente: AmbienteSdi): boolean {
  if (ambiente === "prova") return true;
  return !invii.some((i) => i.ambiente === "produzione" && i.stato !== "scartata" && i.stato !== "errore");
}
/** L'invio che conta da mostrare: l'ultimo dell'ambiente attivo. */
export function invioCorrente(invii: InvioSdi[], ambiente: AmbienteSdi): InvioSdi | null {
  return [...invii].filter((i) => i.ambiente === ambiente).sort((a, b) => b.inviata_il.localeCompare(a.inviata_il))[0] ?? null;
}

async function chiama<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("gestionale-sdi", { body });
  if (error) {
    let motivo = error.message;
    try { const corpo = await (error as { context?: Response }).context?.json(); if (corpo?.error) motivo = corpo.error; else if (corpo?.invio?.messaggio) motivo = corpo.invio.messaggio; } catch { /* resta il messaggio generico */ }
    throw new Error(motivo);
  }
  return data as T;
}

export async function statoSdi(): Promise<StatoSdi> {
  try {
    const s = await chiama<Partial<StatoSdi>>({ azione: "stato" });
    if (typeof s?.pronto !== "boolean") throw new Error("La funzione sul server non è aggiornata.");
    return { disponibile: true, ambiente: s.ambiente === "produzione" ? "produzione" : "prova", chiave_prova: Boolean(s.chiave_prova), chiave_produzione: Boolean(s.chiave_produzione), pronto: s.pronto };
  } catch (e) {
    return { disponibile: false, ambiente: "prova", chiave_prova: false, chiave_produzione: false, pronto: false, motivo: e instanceof Error ? e.message : String(e) };
  }
}
export const salvaChiaveSdi = (ambiente: AmbienteSdi, chiave: string) => chiama<{ salvata: boolean }>({ azione: "chiave", ambiente, chiave });
export const scegliAmbienteSdi = (ambiente: AmbienteSdi) => chiama<{ ambiente: AmbienteSdi }>({ azione: "ambiente", ambiente });
type Azienda = { partita_iva: string; denominazione: string; email: string };
export const aziendaSdi = (a: Azienda) => chiama<AziendaSdi>({ azione: "azienda", partita_iva: a.partita_iva });
export const registraAziendaSdi = (a: Azienda, opzioni: { firma: boolean; conservazione: boolean }) =>
  chiama<AziendaSdi>({ azione: "registra_azienda", partita_iva: a.partita_iva, denominazione: a.denominazione, email: a.email, ...opzioni });

export async function inviiDi(rif: Riferimento): Promise<InvioSdi[]> {
  let q = db.from("gest_sdi_invii").select("*").order("inviata_il", { ascending: false });
  q = "documento_id" in rif ? q.eq("documento_id", rif.documento_id) : q.eq("autofattura_id", rif.autofattura_id);
  const { data, error } = await q;
  if (error) throw new Error("Il registro degli invii allo SDI non è ancora attivo sul server.");
  return (data ?? []) as InvioSdi[];
}
export async function inviaSdi(rif: Riferimento, nome_file: string, xml: string): Promise<InvioSdi> {
  return (await chiama<{ invio: InvioSdi }>({ azione: "invia", ...rif, nome_file, xml })).invio;
}
export async function aggiornaInvioSdi(invio_id: string): Promise<InvioSdi> {
  return (await chiama<{ invio: InvioSdi }>({ azione: "aggiorna", invio_id })).invio;
}

export type RicevuteSdi = { ambiente: AmbienteSdi; file: { nome: string; byte: Uint8Array }[]; falliti: number };
/** Scarica dall'intermediario le fatture dei fornitori arrivate dallo SDI a partire da una data (tutte le pagine, con un tetto di sicurezza). */
export async function scaricaRicevuteSdi(partita_iva: string, dal: string, avanzamento?: (scaricate: number) => void): Promise<RicevuteSdi> {
  const visti = new Set<string>(); const file: RicevuteSdi["file"] = []; let falliti = 0; let ambiente: AmbienteSdi = "prova";
  for (let pagina = 1; pagina <= 40; pagina++) {
    const r = await chiama<{ ambiente: AmbienteSdi; trovate: number; file: { uuid: string; nome: string; xml: string }[]; falliti: string[] }>({ azione: "ricevute", partita_iva, dal, pagina });
    ambiente = r.ambiente; falliti += r.falliti?.length ?? 0;
    const nuovi = (r.file ?? []).filter((f) => !visti.has(f.uuid));
    for (const f of nuovi) { visti.add(f.uuid); file.push({ nome: /\.xml$/i.test(f.nome) ? f.nome : `${f.nome}.xml`, byte: new TextEncoder().encode(f.xml) }); }
    avanzamento?.(file.length);
    // fine dell'elenco: pagina vuota, oppure l'intermediario ripete la stessa pagina
    if (!r.trovate || (nuovi.length === 0 && (r.falliti?.length ?? 0) === 0)) break;
  }
  return { ambiente, file, falliti };
}
