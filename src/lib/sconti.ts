/**
 * Sconti del preventivo: uno per reparto e uno finale su tutto.
 * Sul documento ogni riga porta una percentuale sola, quella del suo reparto unita a quella finale;
 * il Riepilogo usa la stessa percentuale, così dice lo stesso imponibile del documento.
 * Solo aritmetica: niente letture e niente scritture.
 */
export type Sconti = { reparti?: Record<string, number>; finale?: number };

const arrotonda2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Una percentuale di sconto valida: fra 0 e 100, con due decimali. */
export const pctSconto = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, arrotonda2(n))) : 0;
};

/** Lo sconto di una riga: quello del reparto e poi quello finale, in una percentuale sola. */
export const scontoRiga = (reparto: unknown, finale: unknown): number =>
  arrotonda2(100 * (1 - (1 - pctSconto(reparto) / 100) * (1 - pctSconto(finale) / 100)));

/** Gli sconti salvati con la scheda, ripuliti: una scheda vecchia non ne ha. */
export const leggiSconti = (v: unknown): Sconti => {
  const o = v && typeof v === "object" ? (v as Sconti) : {};
  const reparti: Record<string, number> = {};
  for (const [k, p] of Object.entries(o.reparti && typeof o.reparti === "object" ? o.reparti : {})) if (pctSconto(p) > 0) reparti[k] = pctSconto(p);
  return { reparti, finale: pctSconto(o.finale) };
};

export const haSconti = (s?: Sconti | null): boolean =>
  pctSconto(s?.finale) > 0 || Object.values(s?.reparti ?? {}).some((v) => pctSconto(v) > 0);

export type TotaliScontati = {
  reparti: { key: string; pieno: number; scontoPct: number; scontato: number }[];
  /** tutto a prezzo pieno */
  pieno: number;
  /** dopo gli sconti dei reparti, prima di quello finale */
  subtotale: number;
  scontoReparti: number;
  finalePct: number;
  scontoFinale: number;
  /** imponibile del preventivo */
  netto: number;
};

/** `lavorazioni`: le lavorazioni di prodotto, che non sono di un reparto e prendono solo lo sconto finale. */
export function totaliScontati(reparti: { key: string; totale: number }[], lavorazioni: number, sconti?: Sconti | null): TotaliScontati {
  const finalePct = pctSconto(sconti?.finale);
  const righe = reparti.map((r) => {
    const scontoPct = pctSconto(sconti?.reparti?.[r.key]);
    return { key: r.key, pieno: r.totale, scontoPct, scontato: r.totale * (1 - scontoPct / 100) };
  });
  const pieno = righe.reduce((s, r) => s + r.pieno, 0) + lavorazioni;
  const subtotale = righe.reduce((s, r) => s + r.scontato, 0) + lavorazioni;
  const netto = righe.reduce((s, r) => s + r.pieno * (1 - scontoRiga(r.scontoPct, finalePct) / 100), 0) + lavorazioni * (1 - finalePct / 100);
  return { reparti: righe, pieno, subtotale, scontoReparti: pieno - subtotale, finalePct, scontoFinale: subtotale - netto, netto };
}
