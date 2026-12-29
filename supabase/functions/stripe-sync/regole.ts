// Le regole pure della lettura di Stripe: provate in src/lib/stripe-sync.test.ts.

export type MovimentoSaldoStripe = {
  id: string; amount: number; net: number; fee: number; currency: string; type: string; created: number;
  description?: string | null;
  source?: string | null | {
    description?: string | null; receipt_email?: string | null;
    billing_details?: { name?: string | null; email?: string | null } | null;
    metadata?: Record<string, string> | null;
  };
};

const TIPI: Record<string, string> = {
  charge: "Incasso", payment: "Incasso", refund: "Rimborso", payment_refund: "Rimborso", payout: "Accredito sul conto bancario",
  payout_cancel: "Accredito annullato", payout_failure: "Accredito non riuscito", stripe_fee: "Commissione Stripe",
  adjustment: "Rettifica", dispute: "Contestazione", application_fee: "Commissione", transfer: "Trasferimento", topup: "Ricarica",
};
export const etichettaStripe = (tipo: string): string => TIPI[tipo] ?? "Movimento Stripe";

/** La data del movimento, nel giorno italiano (Stripe dà i secondi dal 1970 in UTC). */
export const giornoItaliano = (secondi: number): string =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(secondi * 1000));

/**
 * Da un movimento del saldo Stripe alla riga di banca: importo NETTO in euro (l'incasso meno la commissione,
 * come arriva davvero sul saldo), data italiana, descrizione leggibile. Null se non va importato.
 */
export function movimentoStripe(t: MovimentoSaldoStripe, dataInizio: string): { data: string; importo: number; descrizione: string } | null {
  if (!t?.id || String(t.currency).toLowerCase() !== "eur" || !Number.isFinite(t.net) || !Number.isFinite(t.created)) return null;
  const importo = Math.round(t.net) / 100;
  if (importo === 0) return null;
  const data = giornoItaliano(t.created);
  if (data < dataInizio) return null;
  const s = t.source && typeof t.source === "object" ? t.source : null;
  const chi = s?.billing_details?.name || s?.billing_details?.email || s?.receipt_email || "";
  const cosa = s?.description || t.description || "";
  const codice = s?.metadata?.codice ? `rif. ${s.metadata.codice}` : "";
  const commissione = t.fee ? `commissione ${(Math.abs(t.fee) / 100).toFixed(2).replace(".", ",")} € su ${(Math.abs(t.amount) / 100).toFixed(2).replace(".", ",")} €` : "";
  const descrizione = [etichettaStripe(t.type), chi, cosa, codice, commissione].filter(Boolean).join(" · ").toLocaleUpperCase("it-IT").slice(0, 2000);
  return { data, importo, descrizione };
}

/** Il saldo in euro: disponibile più in arrivo, com'è nel cruscotto di Stripe. Null se Stripe non dà euro. */
export function saldoStripe(corpo: { available?: { amount: number; currency: string }[]; pending?: { amount: number; currency: string }[] }): string | null {
  const voci = [...(corpo?.available ?? []), ...(corpo?.pending ?? [])].filter((v) => String(v.currency).toLowerCase() === "eur" && Number.isFinite(v.amount));
  if (voci.length === 0) return null;
  return (voci.reduce((s, v) => s + v.amount, 0) / 100).toFixed(2);
}
