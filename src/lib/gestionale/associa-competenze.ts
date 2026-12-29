/**
 * Associazione a mano delle scadenze rimaste fuori dalla Contabilità (quasi tutte arrivate da Mexal) alle voci
 * in competenza che in Contabilità ci sono già. Sezione TEMPORANEA: serve una volta, al passaggio da Mexal, poi si toglie
 * (scheda «Associa competenze» in Gestionale.tsx, questo file, AssociaCompetenzeTab e le tre funzioni gest_*_competenz*).
 * Qui le regole per proporre la voce giusta; decide sempre la persona.
 */
import { supabase } from "@/integrations/supabase/client";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export type VoceCompetenza = {
  id: string; chiave: string; anno: number; date: string; description: string; category: string; type: "entrata" | "uscita";
  amount: number; acconto: number; invoiceNumber: string | null;
};
export type ScadenzaDaAssociare = {
  id: string; verso: "incasso" | "pagamento"; ragione_sociale: string | null; data_scadenza: string; importo: number; residuo: number;
  /** il numero del documento com'è scritto (anche quello di Mexal) */
  numero: string;
};
export type Candidato = { voce: VoceCompetenza; punti: number; motivi: string[]; residuoVoce: number };

const RUMORE = new Set(["SRL", "SRLS", "SPA", "SAS", "SNC", "SS", "SOC", "SOCIETA", "COOP", "COOPERATIVA", "ARL", "A", "R", "L", "DI", "DEL", "DELLA", "E", "IL", "LA", "LE", "I", "FATTURA", "FATT", "FT", "N", "NR", "RATA", "SALDO", "ACCONTO"]);
/** Le parole che contano di un nome o di una descrizione: maiuscole, senza accenti, senza forme societarie. */
export function paroleUtili(testo: string | null | undefined): string[] {
  return (testo ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").split(" ")
    .filter((p) => p.length >= 2 && !RUMORE.has(p) && !/^\d{1,2}$/.test(p));
}
const cifre = (s: string) => (s.match(/\d+/g) ?? []).map((x) => x.replace(/^0+(?=\d)/, ""));

/**
 * Le voci in competenza che possono essere quella della scadenza, dalla più probabile. Stesso verso, non già collegate.
 * Contano: stesso importo (del residuo o della rata), numero della fattura, parole del nome, data vicina.
 */
export function candidati(s: ScadenzaDaAssociare, voci: VoceCompetenza[], giaCollegate: Set<string>): Candidato[] {
  const tipo = s.verso === "incasso" ? "entrata" : "uscita";
  const nome = new Set(paroleUtili(s.ragione_sociale));
  const numeri = cifre(s.numero).filter((n) => n.length >= 1);
  const numeroPrincipale = numeri[numeri.length > 1 && numeri[0].length <= 2 ? 1 : 0];   // «1/856» → 856
  const giorno = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86400000;
  const esito: Candidato[] = [];
  for (const v of voci) {
    if (v.type !== tipo || giaCollegate.has(v.id)) continue;
    const residuoVoce = Math.round((v.amount - v.acconto) * 100) / 100;
    const motivi: string[] = []; let punti = 0;
    if (Math.abs(residuoVoce - s.residuo) < 0.011 || Math.abs(v.amount - s.residuo) < 0.011) { punti += 50; motivi.push("stesso importo"); }
    else if (Math.abs(v.amount - s.importo) < 0.011) { punti += 40; motivi.push("stesso importo della rata"); }
    const testoVoce = `${v.description} ${v.invoiceNumber ?? ""}`;
    const numeriVoce = new Set([...cifre(v.invoiceNumber ?? ""), ...cifre(v.description)]);
    if (numeroPrincipale && numeroPrincipale.length >= 2 && numeriVoce.has(numeroPrincipale)) { punti += 25; motivi.push(`numero ${numeroPrincipale}`); }
    const paroleVoce = new Set(paroleUtili(testoVoce));
    const comuni = [...nome].filter((p) => paroleVoce.has(p));
    if (nome.size > 0 && comuni.length > 0) { punti += Math.round(30 * comuni.length / nome.size); motivi.push(comuni.length === nome.size ? "stesso nome" : `nome simile (${comuni.join(" ")})`); }
    if (punti > 0 && /^\d{4}-\d{2}-\d{2}/.test(v.date) && Math.abs(giorno(v.date) - giorno(s.data_scadenza)) <= 31) { punti += 5; motivi.push("data vicina"); }
    if (punti > 0) esito.push({ voce: v, punti, motivi, residuoVoce });
  }
  return esito.sort((a, b) => b.punti - a.punti || a.voce.date.localeCompare(b.voce.date));
}

/** Le voci che contengono il testo cercato (nome, numero, importo): per quando la proposta giusta non c'è. */
export function cercaVoci(testo: string, verso: "incasso" | "pagamento", voci: VoceCompetenza[], giaCollegate: Set<string>): VoceCompetenza[] {
  const parole = testo.toLowerCase().split(/\s+/).filter(Boolean);
  if (parole.length === 0) return [];
  const tipo = verso === "incasso" ? "entrata" : "uscita";
  return voci.filter((v) => v.type === tipo && !giaCollegate.has(v.id) && parole.every((p) => `${v.description} ${v.invoiceNumber ?? ""} ${v.category} ${v.amount.toFixed(2).replace(".", ",")}`.toLowerCase().includes(p)))
    .sort((a, b) => a.date.localeCompare(b.date)).slice(0, 40);
}

/* ---------------- letture e scritture ---------------- */
const ANNO_BASE = 2026;
const chiaveAnno = (anno: number) => (anno === ANNO_BASE ? "main" : `main-${anno}`);

/** Le voci in competenza (stato «previsto») degli anni chiesti. Un anno non ancora aperto in Contabilità non dà voci. */
export async function vociInCompetenza(anni: number[]): Promise<VoceCompetenza[]> {
  const tutte: VoceCompetenza[] = [];
  for (const anno of anni) {
    const chiave = chiaveAnno(anno);
    let dati: { movements?: unknown[] } | null = null;
    const diretta = await db.from("contabilita_state").select("data").eq("key", chiave).maybeSingle();
    if (!diretta.error && diretta.data?.data) dati = diretta.data.data;
    else {
      const via = await db.rpc("get_contabilita_state_public", { _key: chiave });
      const riga = Array.isArray(via.data) ? via.data[0] ?? null : via.data ?? null;
      dati = riga?.data ?? null;
    }
    for (const m of (dati?.movements ?? []) as Record<string, unknown>[]) {
      if (m.status !== "previsto" || (m.type !== "entrata" && m.type !== "uscita")) continue;
      tutte.push({
        id: String(m.id), chiave, anno, date: String(m.date ?? ""), description: String(m.description ?? ""), category: String(m.category ?? ""),
        type: m.type, amount: Number(m.amount) || 0, acconto: Math.max(0, Number(m.acconto) || 0), invoiceNumber: m.invoiceNumber ? String(m.invoiceNumber) : null,
      });
    }
  }
  return tutte;
}

/** Id delle voci già collegate a una scadenza. `disponibile` falso finché le funzioni non sono nel database. */
export async function vociGiaCollegate(): Promise<{ disponibile: boolean; id: Set<string> }> {
  const { data, error } = await db.rpc("gest_competenze_collegate");
  if (error) return { disponibile: false, id: new Set() };
  return { disponibile: true, id: new Set((data as { movimento_id: string }[]).map((x) => x.movimento_id)) };
}
export async function associaScadenza(scadenzaId: string, voce: Pick<VoceCompetenza, "id" | "chiave">): Promise<void> {
  const { error } = await db.rpc("gest_associa_scadenza_competenza", { _scadenza_id: scadenzaId, _chiave: voce.chiave, _movimento_id: voce.id });
  if (error) throw new Error(error.message);
}
export async function scollegaScadenza(scadenzaId: string): Promise<void> {
  const { error } = await db.rpc("gest_scollega_scadenza_competenza", { _scadenza_id: scadenzaId });
  if (error) throw new Error(error.message);
}
