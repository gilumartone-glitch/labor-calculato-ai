// Prima nota degli anni precedenti, importata dalle stampe di Mexal: si consulta, non si modifica.
import { supabase } from "@/integrations/supabase/client";
import type { PrimaNotaMexal, RegistrazioneMexal } from "./mexal-export";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
const esito = <T,>(res: { data: T | null; error: { message: string } | null }): T => {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
};
const manca = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message ?? ""));

export type RegistrazioneStorica = RegistrazioneMexal & { id: string };

/** Le righe da salvare, ognuna con la chiave che ne impedisce il doppione e il testo per la ricerca. */
export function registrazioniDaSalvare(prima: PrimaNotaMexal) {
  const viste = new Map<string, number>();
  return prima.registrazioni.map((r) => {
    const base = [r.data, r.causale, r.numero_documento ?? "", r.protocollo ?? "", r.dare.toFixed(2), r.avere.toFixed(2), r.righe[0]?.conto ?? ""].join("|");
    const k = (viste.get(base) ?? 0) + 1;
    viste.set(base, k);
    const testo = [r.causale_descrizione, r.numero_documento, r.protocollo, r.descrizione, ...r.righe.flatMap((x) => [x.conto, x.descrizione])].filter(Boolean).join(" ").toLowerCase();
    return {
      chiave: `${base}|${k}`, data: r.data, causale: r.causale, causale_descrizione: r.causale_descrizione, numero_documento: r.numero_documento,
      data_documento: r.data_documento, descrizione: r.descrizione, protocollo: r.protocollo, dare: r.dare, avere: r.avere, righe: r.righe, iva: r.iva, testo,
    };
  });
}

export async function importaPrimaNotaStorica(prima: PrimaNotaMexal, progresso?: (fatte: number, totale: number) => void): Promise<{ importate: number; giaPresenti: number }> {
  const righe = registrazioniDaSalvare(prima);
  let importate = 0;
  for (let i = 0; i < righe.length; i += 300) {
    const fatte = esito<{ id: string }[]>(await db.from("gest_registrazioni_storiche").upsert(righe.slice(i, i + 300), { onConflict: "chiave", ignoreDuplicates: true }).select("id"));
    importate += fatte.length;
    progresso?.(Math.min(i + 300, righe.length), righe.length);
  }
  return { importate, giaPresenti: righe.length - importate };
}

export type AnnoStorico = { anno: number; registrazioni: number; dare: number; avere: number; sbilanciate: number };
/** null se la tabella non è ancora attiva sul server. */
export async function anniPrimaNotaStorica(): Promise<AnnoStorico[] | null> {
  const res = await db.from("gest_registrazioni_storiche_anni").select("*").order("anno", { ascending: false });
  if (manca(res.error)) return null;
  return esito<AnnoStorico[]>(res).map((a) => ({ ...a, dare: Number(a.dare), avere: Number(a.avere) }));
}

export type FiltroStorico = { anno: number | null; causale: string; cerca: string; soloSbilanciate?: boolean };
export async function elencoPrimaNotaStorica(f: FiltroStorico, limite = 300): Promise<{ voci: RegistrazioneStorica[]; totale: number }> {
  let q = db.from("gest_registrazioni_storiche").select("id, data, causale, causale_descrizione, numero_documento, data_documento, descrizione, protocollo, dare, avere, righe, iva", { count: "exact" });
  if (f.anno) q = q.gte("data", `${f.anno}-01-01`).lte("data", `${f.anno}-12-31`);
  if (f.causale) q = q.eq("causale", f.causale);
  for (const parola of f.cerca.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 5)) q = q.ilike("testo", `%${parola.replace(/[%_\\]/g, "\\$&")}%`);
  const res = await q.order("data", { ascending: false }).order("id").limit(limite);
  if (manca(res.error)) return { voci: [], totale: 0 };
  const voci = esito<RegistrazioneStorica[]>(res).map((v) => ({ ...v, dare: Number(v.dare), avere: Number(v.avere) }));
  return { voci: f.soloSbilanciate ? voci.filter((v) => v.dare !== v.avere) : voci, totale: res.count ?? voci.length };
}

export const CAUSALI_MEXAL: Record<string, string> = {
  FE: "Fattura emessa", FR: "Fattura ricevuta", NE: "Nota di credito emessa", NR: "Nota di credito ricevuta", PG: "Incasso / pagamento", AP: "Apertura", AB: "Chiusura", BA: "Saldo d'apertura",
};
