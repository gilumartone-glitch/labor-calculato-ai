/**
 * Costo di una spedizione coi due corrieri di Tecnofra, dai loro listini:
 *  - ARCO Spedizioni, offerta 2024-192-000168 del 18/09/2024 (tariffe a peso, per 100 kg, per provincia);
 *  - TNT/FedEx, «Tariffe di spedizione nazionali» (Express; Economy Express per Calabria, Sicilia e Sardegna).
 * Qui solo aritmetica, senza letture o scritture. Importi in euro, IVA esclusa.
 * Quello che i listini lasciano fuori (supplemento carburante, ZTL, sponda idraulica, isole minori, località
 * disagiate…) non si indovina: il carburante è una percentuale che scrive l'utente, il resto finisce negli avvisi.
 */

export type Collo = { quanti: number; pesoKg: number; lunghezzaCm: number; larghezzaCm: number; altezzaCm: number };
export type Corriere = "arco" | "tnt";
export const NOME_CORRIERE: Record<Corriere, string> = { arco: "Arco Spedizioni", tnt: "TNT" };

const cent = (n: number) => Math.round(n * 100) / 100;

/* ------------------------------- ARCO -------------------------------- */
/** Euro per 100 kg, per provincia di destinazione (inoltro compreso). */
const perRegione = (tariffa: number, sigle: string): [string, number][] => sigle.split(" ").map((s) => [s, tariffa]);
export const TARIFFE_ARCO: Record<string, number> = Object.fromEntries([
  ["AO", 25.8],
  ...perRegione(22.4, "TO AL AT BI CN NO VB VC"),
  ...perRegione(19.6, "MI BG BS CO LC LO MB PV VA"), ["CR", 19.7], ["MN", 20.9], ["SO", 20.9],
  ...perRegione(20.9, "VE PD RO TV VI VR"), ["BL", 23.1],
  ["TN", 23.9], ["BZ", 23.9],
  ...perRegione(23.9, "UD GO PN TS"),
  ...perRegione(23.1, "GE IM SP SV"),
  ...perRegione(19.6, "BO FE FC MO PR PC RA RE RN"), ["SM", 20.9],
  ...perRegione(19.6, "FI AR GR LI LU MS PI PT PO SI"),
  ["PG", 19.1], ["TR", 19.1],
  ...perRegione(18.1, "RM FR LT RI VT"),
  ...perRegione(19.0, "AN AP FM MC PU"),
  ["PE", 19.0], ["TE", 19.0], ["AQ", 19.6], ["CH", 19.6],
  ["CB", 19.0], ["IS", 19.0],
  ...perRegione(13.2, "NA AV BN CE SA"),
  ...perRegione(20.9, "BA BR FG TA BT"), ["LE", 22.4],
  ["PZ", 19.6], ["MT", 20.9],
  ...perRegione(20.3, "RC CS CZ KR VV"),
  ...perRegione(24.6, "PA AG CL CT EN ME RG SR TP"),
  ...perRegione(28.8, "CA NU OR SS SU"),
]);
/** Province in ordine alfabetico, per la scelta. */
export const PROVINCE: string[] = Object.keys(TARIFFE_ARCO).sort();

export const ARCO = {
  minimoKg: 100,          // 05) minimo tassabile
  kgPerMetroCubo: 300,    // 06) volume
  dirittoFisso: 3,        // 02) per singola spedizione
  pesoMinimoPiccoloCollo: 8,   // 08) colli sotto i 10 kg
  altezzaNonSovrapponibileCm: 201, supplementoNonSovrapponibile: 0.4,   // 07) e 35)
  /** Deciso dal titolare (23/12/2026): il listino è del 2024, a tutte le sue voci si aggiunge il 15%. */
  aumentoListino: 0.15,
};
/** 35) Fuori misura, sulla lunghezza del collo più lungo: maggiorazione sulla tariffa base e importo fisso. */
export function fuoriMisuraArco(lunghezzaCm: number): { pct: number; fisso: number; alCosto: boolean } {
  if (lunghezzaCm <= 200) return { pct: 0, fisso: 0, alCosto: false };
  if (lunghezzaCm <= 300) return { pct: 0.5, fisso: 0, alCosto: false };
  if (lunghezzaCm <= 400) return { pct: 1, fisso: 50, alCosto: false };
  if (lunghezzaCm <= 500) return { pct: 1, fisso: 75, alCosto: false };
  if (lunghezzaCm <= 600) return { pct: 1, fisso: 100, alCosto: false };
  if (lunghezzaCm <= 700) return { pct: 1, fisso: 150, alCosto: false };
  if (lunghezzaCm <= 750) return { pct: 1, fisso: 250, alCosto: false };
  return { pct: 1, fisso: 250, alCosto: true };   // oltre: «al costo», questo è il minimo
}

/* -------------------------------- TNT -------------------------------- */
/** Consegna a domicilio: [fino a kg, tutta Italia (Express), Calabria-Sicilia-Sardegna (Economy Express)]. */
const SCAGLIONI_TNT: [number, number, number][] = [
  [1, 7.53, 9.82], [3, 8.8, 11.44], [5, 9.73, 12.66], [10, 10.87, 14.12], [20, 12.32, 16.03],
  [30, 13.8, 17.93], [40, 16.3, 21.18], [50, 18.71, 24.33], [70, 24.47, 31.81], [100, 34.49, 44.83],
];
export const TNT = {
  kgPerMetroCubo: 250,
  /** Deciso dal titolare (23/12/2026): con TNT non si spediscono colli più lunghi di 200 cm. */
  lunghezzaMaxCm: 200,
  ogni50Kg: [19.55, 25.42] as [number, number],     // oltre 100 e fino a 1000 kg
  ogni500Kg: 205.39,                                // oltre 1000 kg
  sudIsole: new Set("RC CS CZ KR VV PA AG CL CT EN ME RG SR TP CA NU OR SS SU".split(" ")),
};

/* ----------------------------- calcolo ------------------------------- */
export type Misure = { colli: number; pesoRealeKg: number; volumeM3: number; lunghezzaMaxCm: number; altezzaMaxCm: number; /** il lato più lungo in assoluto, altezza compresa */ latoMaxCm: number; pesoArcoKg: number };

/** Somma i colli: peso vero, volume, il lato più lungo e l'altezza più alta. Le righe vuote non contano. */
export function misuraColli(colli: Collo[]): Misure {
  let n = 0, peso = 0, volume = 0, lungo = 0, alto = 0, pesoArco = 0;
  for (const c of colli) {
    const q = Math.max(0, Math.floor(c.quanti || 0));
    if (q === 0 || !(c.pesoKg > 0)) continue;
    n += q; peso += q * c.pesoKg;
    volume += q * Math.max(0, c.lunghezzaCm) * Math.max(0, c.larghezzaCm) * Math.max(0, c.altezzaCm) / 1e6;
    lungo = Math.max(lungo, c.lunghezzaCm || 0, c.larghezzaCm || 0);
    alto = Math.max(alto, c.altezzaCm || 0);
    // Arco, 08): un collo sotto i 10 kg vale almeno 8 kg
    pesoArco += q * (c.pesoKg < 10 ? Math.max(c.pesoKg, ARCO.pesoMinimoPiccoloCollo) : c.pesoKg);
  }
  return { colli: n, pesoRealeKg: cent(peso), volumeM3: Math.round(volume * 1000) / 1000, lunghezzaMaxCm: lungo, altezzaMaxCm: alto, latoMaxCm: Math.max(lungo, alto), pesoArcoKg: cent(pesoArco) };
}

export type Voce = { nome: string; importo: number };
export type Preventivo = {
  corriere: Corriere;
  /** false = questo corriere non si può calcolare (provincia non in listino, niente da spedire) */
  disponibile: boolean;
  pesoTassabileKg: number;
  voci: Voce[];
  /** costo per Tecnofra, IVA esclusa */
  costo: number;
  /** quello che il listino non dice o che va verificato col corriere */
  avvisi: string[];
};
const VUOTO = (corriere: Corriere, avviso: string): Preventivo => ({ corriere, disponibile: false, pesoTassabileKg: 0, voci: [], costo: 0, avvisi: [avviso] });
const somma = (voci: Voce[]) => cent(voci.reduce((s, v) => s + v.importo, 0));
const carburante = (voci: Voce[], base: number, pct: number) => { if (pct > 0 && base > 0) voci.push({ nome: `Supplemento carburante ${String(pct).replace(".", ",")}%`, importo: cent(base * pct / 100) }); };

export function preventivoArco(m: Misure, provincia: string, carburantePct = 0): Preventivo {
  const sigla = provincia.trim().toUpperCase();
  const tariffa = TARIFFE_ARCO[sigla];
  if (!(m.colli > 0)) return VUOTO("arco", "Scrivi almeno un collo con il suo peso.");
  if (!tariffa) return VUOTO("arco", sigla ? `La provincia ${sigla} non è nel listino Arco.` : "Scegli la provincia di destinazione.");
  const volumetrico = m.volumeM3 * ARCO.kgPerMetroCubo;
  const tassabile = Math.max(ARCO.minimoKg, m.pesoArcoKg, volumetrico);
  const base = cent(tariffa * tassabile / 100);
  const voci: Voce[] = [{ nome: `Tariffa ${sigla}: ${String(tariffa).replace(".", ",")} € ogni 100 kg × ${Math.round(tassabile * 10) / 10} kg`, importo: base }];
  const avvisi: string[] = [];
  const fm = fuoriMisuraArco(m.lunghezzaMaxCm);
  if (fm.pct > 0) voci.push({ nome: `Fuori misura (collo lungo ${m.lunghezzaMaxCm} cm): +${fm.pct * 100}% della tariffa${fm.fisso ? ` + ${fm.fisso} €` : ""}`, importo: cent(base * fm.pct + fm.fisso) });
  if (fm.alCosto) avvisi.push("Oltre 750 cm di lunghezza Arco fattura «al costo»: questo è il minimo, chiedi la quotazione.");
  if (m.altezzaMaxCm >= ARCO.altezzaNonSovrapponibileCm) voci.push({ nome: `Altezza da 201 cm (non sovrapponibile): +40% della tariffa`, importo: cent(base * ARCO.supplementoNonSovrapponibile) });
  const trasporto = somma(voci);
  voci.push({ nome: "Diritto fisso per spedizione", importo: ARCO.dirittoFisso });
  const aumento = cent(somma(voci) * ARCO.aumentoListino);
  voci.push({ nome: `Aumento sul listino 2024: +${ARCO.aumentoListino * 100}%`, importo: aumento });
  // il carburante si paga sul trasporto (aumento compreso), non sul diritto fisso
  carburante(voci, cent(trasporto * (1 + ARCO.aumentoListino)), carburantePct);
  if (tassabile === ARCO.minimoKg && m.pesoArcoKg < ARCO.minimoKg && volumetrico < ARCO.minimoKg) avvisi.push("Arco fattura almeno 100 kg: sotto quel peso il prezzo non scende.");
  avvisi.push("Listino Arco del 2024 con il 15% in più: quando arriva il listino nuovo va aggiornato.");
  avvisi.push("Non compresi: ZTL e centri storici (+50%), sponda idraulica (15 €), preavviso telefonico (3 €), consegna al piano, località disagiate e isole minori.");
  return { corriere: "arco", disponibile: true, pesoTassabileKg: Math.round(tassabile * 10) / 10, voci, costo: somma(voci), avvisi };
}

export function preventivoTnt(m: Misure, provincia: string, carburantePct = 0): Preventivo {
  const sigla = provincia.trim().toUpperCase();
  if (!(m.colli > 0)) return VUOTO("tnt", "Scrivi almeno un collo con il suo peso.");
  if (!sigla) return VUOTO("tnt", "Scegli la provincia di destinazione.");
  if (sigla === "SM") return VUOTO("tnt", "San Marino non è nel listino nazionale TNT.");
  if (m.latoMaxCm > TNT.lunghezzaMaxCm) return VUOTO("tnt", `Un collo è lungo ${m.latoMaxCm} cm: con TNT non si spediscono colli più lunghi di ${TNT.lunghezzaMaxCm} cm.`);
  const z = TNT.sudIsole.has(sigla) ? 1 : 0;
  const tassabile = Math.max(m.pesoRealeKg, m.volumeM3 * TNT.kgPerMetroCubo);
  const fino100 = (kg: number) => (SCAGLIONI_TNT.find(([fino]) => kg <= fino) ?? SCAGLIONI_TNT[SCAGLIONI_TNT.length - 1])[1 + z];
  const servizio = z ? "Economy Express (Calabria, Sicilia, Sardegna)" : "Express";
  const voci: Voce[] = [];
  if (tassabile <= 100) {
    const scaglione = SCAGLIONI_TNT.find(([fino]) => tassabile <= fino)![0];
    voci.push({ nome: `${servizio}, a domicilio: fino a ${scaglione} kg`, importo: fino100(tassabile) });
  } else {
    const fino1000 = (kg: number) => cent(fino100(100) + Math.ceil((kg - 100) / 50) * TNT.ogni50Kg[z]);
    voci.push({ nome: `${servizio}, a domicilio: fino a 100 kg`, importo: fino100(100) });
    const oltre = Math.min(tassabile, 1000);
    voci.push({ nome: `Oltre 100 kg: ${Math.ceil((oltre - 100) / 50)} × 50 kg`, importo: cent(fino1000(oltre) - fino100(100)) });
    if (tassabile > 1000) voci.push({ nome: `Oltre 1000 kg: ${Math.ceil((tassabile - 1000) / 500)} × 500 kg`, importo: cent(Math.ceil((tassabile - 1000) / 500) * TNT.ogni500Kg) });
  }
  carburante(voci, somma(voci), carburantePct);
  const avvisi = ["Non compresi: servizi accessori e supplementi per isole minori, Venezia e Livigno."];
  return { corriere: "tnt", disponibile: true, pesoTassabileKg: Math.round(tassabile * 10) / 10, voci, costo: somma(voci), avvisi };
}

/** Il prezzo al cliente: il costo col ricarico, arrotondato al centesimo. */
export const prezzoCliente = (costo: number, ricaricoPct: number): number => cent(costo * (1 + Math.max(0, ricaricoPct) / 100));

/** Come si scrive sul preventivo: corriere, destinazione, colli e peso. Niente costi interni. */
export function descrizioneSpedizione(corriere: Corriere, m: Misure, destinazione: string): { nome: string; dettagli: string } {
  return {
    nome: `Spedizione con corriere ${NOME_CORRIERE[corriere]}`,
    dettagli: [destinazione.trim() ? `destinazione ${destinazione.trim()}` : "", `${m.colli} ${m.colli === 1 ? "collo" : "colli"}`, `${String(Math.round(m.pesoRealeKg * 10) / 10).replace(".", ",")} kg`].filter(Boolean).join(" · "),
  };
}
