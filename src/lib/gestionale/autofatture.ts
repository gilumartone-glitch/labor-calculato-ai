// Autofatture per gli acquisti dall'estero: il numero lo assegna il database, il file XML si rigenera dai dati salvati.
import { supabase } from "@/integrations/supabase/client";
import { totaliAutofattura, type DatiAutofattura, type RigaAutofattura, type TipoAutofattura } from "./fattura-pa";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export type AutofatturaSalvata = {
  id: string; anno: number; numero: number; tipo: TipoAutofattura; data: string; documento_id: string | null;
  fornitore: DatiAutofattura["fornitore"]; riferimento: DatiAutofattura["riferimento"]; righe: RigaAutofattura[];
  imponibile: number; imposta: number; totale: number; creata_il: string;
};
const pulita = (a: AutofatturaSalvata): AutofatturaSalvata => ({ ...a, imponibile: Number(a.imponibile), imposta: Number(a.imposta), totale: Number(a.totale) });
const manca = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || e.code === "PGRST202" || /does not exist|schema cache/i.test(e.message ?? ""));

/** I dati per il file XML, a partire da quelli salvati. */
export const datiDaSalvata = (a: AutofatturaSalvata): DatiAutofattura => ({ tipo: a.tipo, numero: a.numero, anno: a.anno, data: a.data, fornitore: a.fornitore, riferimento: a.riferimento, righe: a.righe });

/** L'autofattura già fatta per una fattura del fornitore, se c'è. `undefined` se la funzione non è ancora attiva sul server. */
export async function autofatturaDelDocumento(documentoId: string): Promise<AutofatturaSalvata | null | undefined> {
  const res = await db.from("gest_autofatture").select("*").eq("documento_id", documentoId).maybeSingle();
  if (manca(res.error)) return undefined;
  if (res.error) throw new Error(res.error.message);
  return res.data ? pulita(res.data) : null;
}

/** Crea l'autofattura: il numero progressivo dell'anno lo assegna il database. */
export async function creaAutofattura(documentoId: string, dati: Omit<DatiAutofattura, "numero" | "anno">): Promise<AutofatturaSalvata> {
  const t = totaliAutofattura(dati);
  const res = await db.rpc("gest_crea_autofattura", {
    _documento_id: documentoId, _tipo: dati.tipo, _data: dati.data, _fornitore: dati.fornitore, _riferimento: dati.riferimento, _righe: dati.righe,
    _imponibile: t.imponibile, _imposta: t.imposta, _totale: t.totale,
  });
  if (res.error) throw new Error(manca(res.error) ? "Le autofatture non sono ancora attive sul server." : res.error.message);
  return pulita(res.data as AutofatturaSalvata);
}
