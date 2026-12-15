/**
 * Come Falegnameria entra nel Riepilogo e nel preventivo: i materiali divisi per settore,
 * il «Costo costruzione» (materiali, manodopera e montaggio in cantiere) e il trasporto sempre a parte.
 * Il margine è quello scritto in Falegnameria e sta già nei prezzi delle voci.
 * Solo aritmetica: niente letture e niente scritture.
 */
export type SettoreFalegnameria = "legno" | "plastica" | "accessori" | "libera";
export type ModoPreventivo = "insieme" | "dettaglio";

export const NOME_SETTORE: Record<SettoreFalegnameria, string> = {
  legno: "Legno", plastica: "Plastica", accessori: "Accessori", libera: "Sezione libera",
};
const ORDINE: SettoreFalegnameria[] = ["legno", "plastica", "accessori", "libera"];

/** Il trasporto passa al cliente a costo: il margine di Falegnameria vale solo sul costo costruzione (scelta del titolare). */
export const MARGINE_SUL_TRASPORTO = false;

export type RigaIngresso = { /** identificativo della riga, per poterla togliere dal preventivo */ id?: string; settore: SettoreFalegnameria; nome: string; unita: string; quantita: number; prezzo: number };
/** Chiave della manodopera nell'elenco delle voci tolte dal preventivo. */
export const VOCE_MANODOPERA = "manodopera";
export type RigaMateriale = RigaIngresso & { totale: number; /** in dettaglio: la voce non si legge nel preventivo, il suo importo sta nella riga «Costo costruzione» */ nascosta: boolean };
export type RigaTrasporto = { descrizione: string; quantita: number; prezzo: number; totale: number };
/** Una riga del preventivo: `prezzo` è il totale della riga, margine compreso. */
export type VoceReparto = { descrizione: string; dettagli: string | null; um: string | null; quantita: number; prezzo: number };

export type DettaglioFalegnameria = {
  settori: { key: SettoreFalegnameria; label: string; righe: RigaMateriale[]; subtotale: number }[];
  materiali: number;
  manodopera: number;
  manodoperaNascosta: boolean;
  ore: number;
  montaggio: number;
  /** materiali + manodopera + montaggio in cantiere, prima del margine */
  costoCostruzione: number;
  trasporti: RigaTrasporto[];
  costoTrasporto: number;
  marginePct: number;
  prezzoCostruzione: number;
  prezzoTrasporto: number;
  totale: number;
  modo: ModoPreventivo;
  voci: VoceReparto[];
};

const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };

export function dettaglioFalegnameria(input: {
  righe: RigaIngresso[];
  manodopera: number;
  ore: number;
  montaggio: number;
  trasporti: { descrizione: string; quantita: number; prezzo: number }[];
  marginePct: unknown;
  modo?: ModoPreventivo;
  /** Voci che in dettaglio non devono leggersi nel preventivo: id delle righe e `VOCE_MANODOPERA`. Il totale non cambia. */
  nascoste?: string[];
}): DettaglioFalegnameria {
  const marginePct = Math.max(0, n(input.marginePct));
  const k = 1 + marginePct / 100;
  const kTrasporto = MARGINE_SUL_TRASPORTO ? k : 1;
  const modo: ModoPreventivo = input.modo === "dettaglio" ? "dettaglio" : "insieme";

  const nascoste = new Set(modo === "dettaglio" ? input.nascoste ?? [] : []);
  const righe: RigaMateriale[] = input.righe.map((r) => ({ ...r, quantita: n(r.quantita), prezzo: n(r.prezzo), totale: n(r.quantita) * n(r.prezzo), nascosta: !!r.id && nascoste.has(r.id) }));
  const settori = ORDINE.map((key) => {
    const sue = righe.filter((r) => r.settore === key);
    return { key, label: NOME_SETTORE[key], righe: sue, subtotale: sue.reduce((s, r) => s + r.totale, 0) };
  });
  const materiali = settori.reduce((s, x) => s + x.subtotale, 0);
  const manodopera = n(input.manodopera);
  const montaggio = n(input.montaggio);
  const costoCostruzione = materiali + manodopera + montaggio;
  const trasporti: RigaTrasporto[] = input.trasporti.map((t) => ({ descrizione: t.descrizione, quantita: n(t.quantita), prezzo: n(t.prezzo), totale: n(t.quantita) * n(t.prezzo) }));
  const costoTrasporto = trasporti.reduce((s, t) => s + t.totale, 0);
  const prezzoCostruzione = costoCostruzione * k;
  const prezzoTrasporto = costoTrasporto * kTrasporto;

  const voci: VoceReparto[] = [];
  if (modo === "insieme") {
    if (prezzoCostruzione > 0) voci.push({ descrizione: "Costo costruzione", dettagli: null, um: null, quantita: 1, prezzo: prezzoCostruzione });
  } else {
    // Le voci tolte dal preventivo non spariscono dal prezzo: stanno insieme nella riga «Costo costruzione».
    const raccolto = righe.filter((r) => r.nascosta).reduce((s, r) => s + r.totale, 0) + (nascoste.has(VOCE_MANODOPERA) ? manodopera : 0) ;
    if (raccolto > 0) voci.push({ descrizione: "Costo costruzione", dettagli: null, um: null, quantita: 1, prezzo: raccolto * k });
    for (const r of righe) {
      if (r.totale <= 0 || r.nascosta) continue;
      voci.push({ descrizione: r.nome || "Materiale", dettagli: NOME_SETTORE[r.settore], um: r.unita || null, quantita: r.quantita, prezzo: r.totale * k });
    }
    if (manodopera > 0 && !nascoste.has(VOCE_MANODOPERA)) voci.push({ descrizione: "Manodopera", dettagli: null, um: input.ore > 0 ? "h" : null, quantita: input.ore > 0 ? n(input.ore) : 1, prezzo: manodopera * k });
    if (montaggio > 0) voci.push({ descrizione: "Montaggio in cantiere", dettagli: null, um: null, quantita: 1, prezzo: montaggio * k });
  }
  // Il trasporto è sempre una riga a parte, qualunque sia il modo scelto.
  for (const t of trasporti) {
    if (t.totale <= 0) continue;
    const nome = t.descrizione.trim();
    voci.push({ descrizione: !nome ? "Trasporto" : /trasport/i.test(nome) ? nome : `Trasporto — ${nome}`, dettagli: null, um: null, quantita: t.quantita, prezzo: t.totale * kTrasporto });
  }

  return {
    settori, materiali, manodopera, manodoperaNascosta: nascoste.has(VOCE_MANODOPERA), ore: n(input.ore), montaggio, costoCostruzione, trasporti, costoTrasporto,
    marginePct, prezzoCostruzione, prezzoTrasporto, totale: prezzoCostruzione + prezzoTrasporto, modo, voci,
  };
}
