/**
 * Archivio delle fatture degli anni precedenti, importate dai file XML delle fatture elettroniche
 * (quelli scaricati da «Fatture e Corrispettivi» dell'Agenzia delle Entrate o dal vecchio gestionale).
 *
 * Sono storico: restano com'erano nel file. Non prendono numeri, non muovono il magazzino,
 * non generano scadenze. Si riconoscono da chi le ha emesse, tipo, numero e data: lo stesso file non entra due volte.
 */
import JSZip from "jszip";
import { supabase } from "@/integrations/supabase/client";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export type RigaStorica = { numero: number | null; descrizione: string; quantita: number | null; um: string | null; prezzo_unitario: number | null; importo: number | null; aliquota: number | null; natura: string | null };
export type RiepilogoStorico = { aliquota: number; natura: string | null; imponibile: number; imposta: number; esigibilita: string | null; riferimento: string | null };
export type RataStorica = { modalita: string | null; scadenza: string | null; importo: number | null; iban: string | null };
export type DatiStorici = {
  righe: RigaStorica[]; riepilogo: RiepilogoStorico[];
  pagamento: { condizioni: string | null; rate: RataStorica[] };
  riferimenti: { tipo: string; numero: string | null; data: string | null; cig: string | null; cup: string | null }[];
  ritenuta: number | null; bollo: number | null; arrotondamento: number | null;
  controparte_sede: string | null; allegati: string[];
};
export type FatturaStorica = {
  chiave: string; direzione: "emessa" | "ricevuta"; tipo_documento: string; nota_credito: boolean;
  numero: string; data: string; controparte: string; controparte_piva: string | null; controparte_cf: string | null;
  imponibile: number; imposta: number; totale: number; divisa: string; causale: string | null;
  dati: DatiStorici; xml: string; nome_file: string;
};

export const TIPO_DOCUMENTO_FE: Record<string, string> = {
  TD01: "Fattura", TD02: "Acconto su fattura", TD03: "Acconto su parcella", TD04: "Nota di credito", TD05: "Nota di debito", TD06: "Parcella",
  TD16: "Integrazione inversione contabile interna", TD17: "Integrazione/autofattura servizi dall'estero", TD18: "Integrazione acquisto beni UE", TD19: "Integrazione/autofattura beni art. 17 c. 2",
  TD20: "Autofattura per regolarizzazione", TD21: "Autofattura per splafonamento", TD22: "Estrazione beni da deposito IVA", TD23: "Estrazione beni da deposito IVA con versamento",
  TD24: "Fattura differita", TD25: "Fattura differita (triangolare)", TD26: "Cessione di beni ammortizzabili", TD27: "Autoconsumo o cessioni gratuite", TD28: "Acquisti da San Marino con IVA", TD29: "Comunicazione omessa o irregolare fatturazione",
};
export const MODALITA_PAGAMENTO_FE: Record<string, string> = {
  MP01: "Contanti", MP02: "Assegno", MP03: "Assegno circolare", MP05: "Bonifico", MP06: "Vaglia cambiario", MP08: "Carta di pagamento", MP09: "RID", MP12: "RIBA",
  MP13: "MAV", MP15: "Giroconto", MP16: "Domiciliazione bancaria", MP19: "SEPA Direct Debit", MP20: "SEPA Direct Debit CORE", MP21: "SEPA Direct Debit B2B", MP22: "Trattenuta su somme già riscosse", MP23: "PagoPA",
};
const NOTE_DI_CREDITO = ["TD04", "TD08"];

/* ------------------------------------------------------------------ */
/* File firmati (.p7m): l'XML sta dentro una busta CAdES               */
/* ------------------------------------------------------------------ */

const OID_SIGNED_DATA = [0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x02];

/** Legge un elemento ASN.1 (BER/DER) a partire da `i`: tag, intervallo del contenuto e posizione successiva. */
function elemento(b: Uint8Array, i: number): { tag: number; costruito: boolean; da: number; a: number; fine: number; indefinito: boolean } | null {
  if (i + 2 > b.length) return null;
  const tag = b[i]; let p = i + 1; let lung = b[p++]; let indefinito = false;
  if (lung === 0x80) indefinito = true;
  else if (lung & 0x80) {
    const n = lung & 0x7f; if (n > 4 || p + n > b.length) return null;
    lung = 0; for (let k = 0; k < n; k++) lung = lung * 256 + b[p++];
  }
  if (indefinito) {
    // contenuto fino al marcatore 00 00, che va cercato scendendo negli elementi
    let q = p;
    while (q + 1 < b.length && !(b[q] === 0 && b[q + 1] === 0)) { const e = elemento(b, q); if (!e) return null; q = e.fine; }
    return { tag, costruito: (tag & 0x20) !== 0, da: p, a: q, fine: q + 2, indefinito };
  }
  if (p + lung > b.length) return null;
  return { tag, costruito: (tag & 0x20) !== 0, da: p, a: p + lung, fine: p + lung, indefinito };
}
const figli = (b: Uint8Array, da: number, a: number) => { const v = []; let i = da; while (i < a) { const e = elemento(b, i); if (!e) break; v.push(e); i = e.fine; } return v; };

/** Byte di un OCTET STRING, anche se spezzato in più pezzi (forma costruita). */
function ottetti(b: Uint8Array, e: NonNullable<ReturnType<typeof elemento>>): Uint8Array {
  if (!e.costruito) return b.subarray(e.da, e.a);
  const pezzi = figli(b, e.da, e.a).filter((f) => (f.tag & 0x1f) === 0x04).map((f) => ottetti(b, f));
  const tutto = new Uint8Array(pezzi.reduce((s, p) => s + p.length, 0));
  let o = 0; for (const p of pezzi) { tutto.set(p, o); o += p.length; }
  return tutto;
}

/** Il contenuto firmato di un file .p7m (anche in base64). null se non è una busta firmata leggibile. */
export function estraiDaP7m(byte: Uint8Array): Uint8Array | null {
  let b = byte;
  // alcuni .p7m sono la busta in base64 (con o senza intestazioni PEM)
  if (b.length > 0 && b[0] !== 0x30) {
    try {
      const testo = new TextDecoder("latin1").decode(b).replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
      if (!/^[A-Za-z0-9+/=]+$/.test(testo)) return null;
      b = Uint8Array.from(atob(testo), (c) => c.charCodeAt(0));
    } catch { return null; }
  }
  const busta = elemento(b, 0);
  if (!busta || busta.tag !== 0x30) return null;
  const [oid, contenuto] = figli(b, busta.da, busta.a);
  if (!oid || oid.tag !== 0x06 || !contenuto || OID_SIGNED_DATA.some((x, i) => b[oid.da + i] !== x)) return null;
  const signedData = figli(b, contenuto.da, contenuto.a)[0];
  if (!signedData) return null;
  // SignedData: version, digestAlgorithms, encapContentInfo { eContentType, [0] eContent }
  const incapsulato = figli(b, signedData.da, signedData.a)[2];
  if (!incapsulato) return null;
  const eContent = figli(b, incapsulato.da, incapsulato.a)[1];
  if (!eContent) return null;
  const dentro = figli(b, eContent.da, eContent.a)[0];
  return dentro && (dentro.tag & 0x1f) === 0x04 ? ottetti(b, dentro) : null;
}

/** I byte di un file XML in testo, rispettando la codifica dichiarata (UTF-8 se non c'è). */
export function decodificaXml(byte: Uint8Array): string {
  const b = byte[0] === 0xef && byte[1] === 0xbb && byte[2] === 0xbf ? byte.subarray(3) : byte;
  const testa = new TextDecoder("latin1").decode(b.subarray(0, 200));
  const codifica = /encoding\s*=\s*["']([^"']+)["']/i.exec(testa)?.[1]?.toLowerCase() ?? "utf-8";
  try { return new TextDecoder(codifica === "utf8" ? "utf-8" : codifica).decode(b); } catch { return new TextDecoder("utf-8").decode(b); }
}

/* ------------------------------------------------------------------ */
/* Lettura della fattura                                               */
/* ------------------------------------------------------------------ */

const figlio = (el: Element | null | undefined, nome: string): Element | null => {
  if (!el) return null;
  for (const c of Array.from(el.children)) if (c.localName === nome) return c;
  return null;
};
const tutti = (el: Element | null | undefined, nome: string): Element[] => (el ? Array.from(el.children).filter((c) => c.localName === nome) : []);
const percorso = (el: Element | null | undefined, ...nomi: string[]): Element | null => nomi.reduce<Element | null>((e, n) => figlio(e, n), el ?? null);
const testo = (el: Element | null | undefined, ...nomi: string[]): string | null => {
  const t = percorso(el, ...nomi)?.textContent?.replace(/\s+/g, " ").trim();
  return t ? t : null;
};
const num = (el: Element | null | undefined, ...nomi: string[]): number | null => {
  const t = testo(el, ...nomi);
  if (t == null) return null;
  const n = Number(t.replace(",", "."));
  return Number.isFinite(n) ? n : null;
};
const centesimi = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

type Soggetto = { nome: string; piva: string | null; cf: string | null; sede: string | null };
function soggetto(el: Element | null): Soggetto {
  const ana = figlio(el, "DatiAnagrafici");
  const paese = testo(ana, "IdFiscaleIVA", "IdPaese");
  const codice = testo(ana, "IdFiscaleIVA", "IdCodice");
  const persona = [testo(ana, "Anagrafica", "Nome"), testo(ana, "Anagrafica", "Cognome")].filter(Boolean).join(" ");
  const sede = figlio(el, "Sede");
  return {
    nome: testo(ana, "Anagrafica", "Denominazione") ?? (persona || "Senza nome"),
    // la partita IVA italiana si tiene senza prefisso, quelle estere con il loro
    piva: codice ? (paese && paese !== "IT" ? `${paese}${codice}` : codice) : null,
    cf: testo(ana, "CodiceFiscale"),
    sede: sede ? [[testo(sede, "Indirizzo"), testo(sede, "NumeroCivico")].filter(Boolean).join(" "), [testo(sede, "CAP"), testo(sede, "Comune"), testo(sede, "Provincia")].filter(Boolean).join(" "), testo(sede, "Nazione") !== "IT" ? testo(sede, "Nazione") : ""].filter(Boolean).join(" - ") : null,
  };
}

/** Il file senza il contenuto degli allegati (di solito il PDF della fattura): resta il loro nome. */
export function senzaAllegati(xml: string): string {
  return xml.replace(/(<Attachment>)[\s\S]*?(<\/Attachment>)/g, "$1$2");
}

const soloCifre = (s: string | null | undefined) => (s ?? "").replace(/^IT/i, "").replace(/\D/g, "");

export type EsitoLettura = { fatture: FatturaStorica[]; scartato?: string };

/**
 * Legge un file di fattura elettronica. `azienda` serve a capire se è emessa o ricevuta:
 * emessa se il cedente siamo noi, ricevuta se siamo il cessionario.
 * Un file può contenere più fatture (lotto): escono tutte.
 */
export function leggiFatturaXml(xml: string, nomeFile: string, azienda: { partita_iva: string; codice_fiscale?: string | null }): EsitoLettura {
  let doc: Document;
  try { doc = new DOMParser().parseFromString(xml, "application/xml"); } catch { return { fatture: [], scartato: "non è un file XML leggibile" }; }
  const radice = doc.documentElement;
  if (!radice || radice.localName === "parsererror" || doc.getElementsByTagName("parsererror").length > 0) return { fatture: [], scartato: "non è un file XML leggibile" };
  if (radice.localName !== "FatturaElettronica") return { fatture: [], scartato: radice.localName === "FileMetadati" || /metadat/i.test(nomeFile) ? "file dei metadati, non una fattura" : "non è una fattura elettronica" };

  const testata = figlio(radice, "FatturaElettronicaHeader");
  const cedente = soggetto(figlio(testata, "CedentePrestatore"));
  const cessionario = soggetto(figlio(testata, "CessionarioCommittente"));
  const noi = [soloCifre(azienda.partita_iva), (azienda.codice_fiscale ?? "").trim().toUpperCase()].filter(Boolean);
  const siamo = (s: Soggetto) => noi.includes(soloCifre(s.piva)) || (!!s.cf && noi.includes(s.cf.toUpperCase()));
  const emessa = siamo(cedente); const ricevuta = siamo(cessionario);
  if (!emessa && !ricevuta) return { fatture: [], scartato: `non riguarda la nostra partita IVA (da ${cedente.nome} a ${cessionario.nome})` };
  // autofatture e integrazioni: cedente e cessionario coincidono, si archiviano tra le ricevute
  const direzione: "emessa" | "ricevuta" = emessa && !ricevuta ? "emessa" : emessa && ricevuta ? "ricevuta" : "ricevuta";
  const controparte = direzione === "emessa" ? cessionario : cedente;
  const pulito = senzaAllegati(xml);

  const fatture: FatturaStorica[] = [];
  for (const corpo of tutti(radice, "FatturaElettronicaBody")) {
    const generali = percorso(corpo, "DatiGenerali", "DatiGeneraliDocumento");
    const tipo = testo(generali, "TipoDocumento") ?? "TD01";
    const numero = testo(generali, "Numero"); const data = testo(generali, "Data");
    if (!numero || !data || !/^\d{4}-\d{2}-\d{2}/.test(data)) return { fatture: [], scartato: "mancano numero o data del documento" };

    const riepilogo: RiepilogoStorico[] = tutti(figlio(corpo, "DatiBeniServizi"), "DatiRiepilogo").map((r) => ({
      aliquota: num(r, "AliquotaIVA") ?? 0, natura: testo(r, "Natura"), imponibile: num(r, "ImponibileImporto") ?? 0, imposta: num(r, "Imposta") ?? 0,
      esigibilita: testo(r, "EsigibilitaIVA"), riferimento: testo(r, "RiferimentoNormativo"),
    }));
    const righe: RigaStorica[] = tutti(figlio(corpo, "DatiBeniServizi"), "DettaglioLinee").map((l) => ({
      numero: num(l, "NumeroLinea"), descrizione: testo(l, "Descrizione") ?? "", quantita: num(l, "Quantita"), um: testo(l, "UnitaMisura"),
      prezzo_unitario: num(l, "PrezzoUnitario"), importo: num(l, "PrezzoTotale"), aliquota: num(l, "AliquotaIVA"), natura: testo(l, "Natura"),
    }));
    const imponibile = centesimi(riepilogo.reduce((s, r) => s + r.imponibile, 0));
    const imposta = centesimi(riepilogo.reduce((s, r) => s + r.imposta, 0));
    const pagamenti = tutti(corpo, "DatiPagamento");
    const rate: RataStorica[] = pagamenti.flatMap((p) => tutti(p, "DettaglioPagamento").map((d) => ({
      modalita: testo(d, "ModalitaPagamento"), scadenza: testo(d, "DataScadenzaPagamento")?.slice(0, 10) ?? null, importo: num(d, "ImportoPagamento"), iban: testo(d, "IBAN"),
    })));
    const riferimenti = (["DatiOrdineAcquisto", "DatiContratto", "DatiConvenzione", "DatiDDT"] as const).flatMap((nome) => tutti(figlio(corpo, "DatiGenerali"), nome).map((r) => ({
      tipo: nome === "DatiDDT" ? "DDT" : nome === "DatiOrdineAcquisto" ? "Ordine" : nome === "DatiContratto" ? "Contratto" : "Convenzione",
      numero: testo(r, nome === "DatiDDT" ? "NumeroDDT" : "IdDocumento"), data: (testo(r, nome === "DatiDDT" ? "DataDDT" : "Data") ?? "").slice(0, 10) || null,
      cig: testo(r, "CodiceCIG"), cup: testo(r, "CodiceCUP"),
    })));
    const causali = tutti(generali, "Causale").map((c) => c.textContent?.trim() ?? "").filter(Boolean);
    const dataIso = data.slice(0, 10);
    const emittente = soloCifre(cedente.piva) || (cedente.cf ?? cedente.nome).toUpperCase();

    fatture.push({
      chiave: [direzione === "emessa" ? "E" : "R", emittente, tipo, dataIso, numero.replace(/\s+/g, "").toUpperCase()].join("|"),
      direzione, tipo_documento: tipo, nota_credito: NOTE_DI_CREDITO.includes(tipo), numero, data: dataIso,
      controparte: controparte.nome, controparte_piva: controparte.piva, controparte_cf: controparte.cf,
      imponibile, imposta, totale: num(generali, "ImportoTotaleDocumento") ?? centesimi(imponibile + imposta),
      divisa: testo(generali, "Divisa") ?? "EUR", causale: causali.join(" ") || null,
      dati: {
        righe, riepilogo, pagamento: { condizioni: testo(pagamenti[0], "CondizioniPagamento"), rate }, riferimenti,
        ritenuta: tutti(generali, "DatiRitenuta").reduce<number | null>((s, r) => (s ?? 0) + (num(r, "ImportoRitenuta") ?? 0), null),
        bollo: num(generali, "DatiBollo", "ImportoBollo"), arrotondamento: num(generali, "Arrotondamento"),
        controparte_sede: controparte.sede, allegati: tutti(corpo, "Allegati").map((a) => testo(a, "NomeAttachment") ?? "allegato"),
      },
      xml: pulito, nome_file: nomeFile,
    });
  }
  return fatture.length > 0 ? { fatture } : { fatture: [], scartato: "il file non contiene documenti" };
}

/* ------------------------------------------------------------------ */
/* Dai file scelti alle fatture                                        */
/* ------------------------------------------------------------------ */

export type FileGrezzo = { nome: string; byte: Uint8Array };
const estensione = (nome: string) => nome.toLowerCase().split(".").pop() ?? "";

/** Apre gli zip (anche uno dentro l'altro) e restituisce i file che possono essere fatture: .xml e .p7m. */
export async function spacchetta(file: FileGrezzo[], livello = 0): Promise<FileGrezzo[]> {
  const usciti: FileGrezzo[] = [];
  for (const f of file) {
    if (estensione(f.nome) === "zip" && livello < 3) {
      let zip: JSZip;
      try { zip = await JSZip.loadAsync(f.byte); } catch { continue; }
      const dentro: FileGrezzo[] = [];
      for (const voce of Object.values(zip.files)) {
        if (voce.dir || !["xml", "p7m", "zip"].includes(estensione(voce.name))) continue;
        dentro.push({ nome: voce.name.split("/").pop() ?? voce.name, byte: await voce.async("uint8array") });
      }
      usciti.push(...await spacchetta(dentro, livello + 1));
    } else if (["xml", "p7m"].includes(estensione(f.nome))) usciti.push(f);
  }
  return usciti;
}

export type Lettura = { fatture: FatturaStorica[]; scartati: { nome: string; motivo: string }[]; metadati: number };

/** Legge tutti i file: fatture pronte da importare e file scartati con il motivo. I doppioni dentro la stessa scelta si tengono una volta. */
export function leggiFile(file: FileGrezzo[], azienda: { partita_iva: string; codice_fiscale?: string | null }): Lettura {
  const viste = new Map<string, FatturaStorica>(); const scartati: Lettura["scartati"] = []; let metadati = 0;
  for (const f of file) {
    let byte: Uint8Array | null = f.byte;
    if (estensione(f.nome) === "p7m") { byte = estraiDaP7m(f.byte); if (!byte) { scartati.push({ nome: f.nome, motivo: "file firmato non leggibile" }); continue; } }
    const esito = leggiFatturaXml(decodificaXml(byte), f.nome, azienda);
    if (esito.scartato) { if (/metadati/.test(esito.scartato)) metadati++; else scartati.push({ nome: f.nome, motivo: esito.scartato }); continue; }
    for (const fattura of esito.fatture) if (!viste.has(fattura.chiave)) viste.set(fattura.chiave, fattura);
  }
  return { fatture: [...viste.values()].sort((a, b) => a.data.localeCompare(b.data) || a.numero.localeCompare(b.numero, "it", { numeric: true })), scartati, metadati };
}

/** Riepilogo di ciò che si sta per importare, per anno e direzione. */
export function riepilogoLettura(fatture: FatturaStorica[]): { anno: string; emesse: number; ricevute: number; totaleEmesse: number; totaleRicevute: number }[] {
  const perAnno = new Map<string, { anno: string; emesse: number; ricevute: number; totaleEmesse: number; totaleRicevute: number }>();
  for (const f of fatture) {
    const anno = f.data.slice(0, 4);
    const r = perAnno.get(anno) ?? { anno, emesse: 0, ricevute: 0, totaleEmesse: 0, totaleRicevute: 0 };
    const segno = f.nota_credito ? -1 : 1;
    if (f.direzione === "emessa") { r.emesse++; r.totaleEmesse = centesimi(r.totaleEmesse + segno * f.totale); } else { r.ricevute++; r.totaleRicevute = centesimi(r.totaleRicevute + segno * f.totale); }
    perAnno.set(anno, r);
  }
  return [...perAnno.values()].sort((a, b) => a.anno.localeCompare(b.anno));
}

/* ------------------------------------------------------------------ */
/* Database                                                            */
/* ------------------------------------------------------------------ */

const tabellaAssente = (e: { code?: string; message?: string }) => e.code === "42P01" || e.code === "PGRST205" || /does not exist|could not find the table/i.test(e.message ?? "");

/**
 * Salva le fatture nell'archivio, a piccoli gruppi. Quelle già presenti non vengono toccate.
 * `anagrafiche`: partita IVA o codice fiscale → scheda, per collegare la fattura al cliente o fornitore.
 */
/** Dalle schede clienti e fornitori alla mappa partita IVA / codice fiscale → scheda, per collegare le fatture importate. */
export function mappaAnagrafiche(anagrafiche: { id: string; partita_iva?: string | null; codice_fiscale?: string | null }[]): Map<string, string> {
  const mappa = new Map<string, string>();
  for (const a of anagrafiche) {
    const piva = (a.partita_iva ?? "").replace(/^IT/i, "").replace(/\D/g, "");
    if (piva) mappa.set(piva, a.id);
    if (a.partita_iva) mappa.set(a.partita_iva.trim().toUpperCase(), a.id);
    if (a.codice_fiscale) mappa.set(a.codice_fiscale.trim().toUpperCase(), a.id);
  }
  return mappa;
}

export async function importaFatture(fatture: FatturaStorica[], anagrafiche: Map<string, string>, avanzamento?: (fatte: number, totale: number) => void): Promise<{ importate: number; giaPresenti: number }> {
  let importate = 0;
  const GRUPPO = 25;
  for (let i = 0; i < fatture.length; i += GRUPPO) {
    const gruppo = fatture.slice(i, i + GRUPPO).map((f) => ({
      ...f, anagrafica_id: anagrafiche.get(soloCifre(f.controparte_piva)) ?? anagrafiche.get((f.controparte_cf ?? "").toUpperCase()) ?? anagrafiche.get(f.controparte_piva ?? "") ?? null,
    }));
    const { data, error } = await db.from("gest_fatture_storiche").upsert(gruppo, { onConflict: "chiave", ignoreDuplicates: true }).select("chiave");
    if (error) throw new Error(tabellaAssente(error) ? "L'archivio delle fatture non è ancora attivo sul server." : error.message);
    importate += (data as unknown[]).length;
    avanzamento?.(Math.min(i + GRUPPO, fatture.length), fatture.length);
  }
  return { importate, giaPresenti: fatture.length - importate };
}

export type VoceArchivio = Omit<FatturaStorica, "dati" | "xml" | "chiave"> & { id: string; anagrafica_id: string | null };
export type FiltroArchivio = { direzione: "emessa" | "ricevuta" | "tutte"; anno: number | null; cerca: string };
const COLONNE = "id, direzione, tipo_documento, nota_credito, numero, data, anagrafica_id, controparte, controparte_piva, controparte_cf, imponibile, imposta, totale, divisa, causale, nome_file";

/** Elenco dell'archivio (senza il file e le righe, che pesano). `disponibile` falso finché la tabella non c'è. */
export async function elencoArchivio(f: FiltroArchivio, limite = 500): Promise<{ disponibile: boolean; voci: VoceArchivio[]; totale: number }> {
  let q = db.from("gest_fatture_storiche").select(COLONNE, { count: "exact" }).order("data", { ascending: false }).order("numero", { ascending: false }).limit(limite);
  if (f.direzione !== "tutte") q = q.eq("direzione", f.direzione);
  if (f.anno) q = q.gte("data", `${f.anno}-01-01`).lte("data", `${f.anno}-12-31`);
  const cerca = f.cerca.trim().replace(/[%,()]/g, " ").trim();
  if (cerca) q = q.or(`controparte.ilike.%${cerca}%,numero.ilike.%${cerca}%,controparte_piva.ilike.%${cerca}%`);
  const { data, error, count } = await q;
  if (error) { if (tabellaAssente(error)) return { disponibile: false, voci: [], totale: 0 }; throw new Error(error.message); }
  return { disponibile: true, voci: (data as VoceArchivio[]).map((v) => ({ ...v, imponibile: Number(v.imponibile), imposta: Number(v.imposta), totale: Number(v.totale) })), totale: count ?? 0 };
}

export async function leggiFatturaStorica(id: string): Promise<VoceArchivio & { dati: DatiStorici; xml: string | null }> {
  const { data, error } = await db.from("gest_fatture_storiche").select(`${COLONNE}, dati, xml`).eq("id", id).single();
  if (error) throw new Error(error.message);
  return { ...data, imponibile: Number(data.imponibile), imposta: Number(data.imposta), totale: Number(data.totale) };
}

/** Quante fatture ci sono in archivio per anno e direzione: serve a controllare l'importazione contro Mexal. */
export async function conteggiArchivio(): Promise<{ anno: number; direzione: "emessa" | "ricevuta"; numero: number; totale: number }[]> {
  const righe: { data: string; direzione: "emessa" | "ricevuta"; totale: number; nota_credito: boolean }[] = [];
  for (let da = 0; ; da += 1000) {
    const { data, error } = await db.from("gest_fatture_storiche").select("data, direzione, totale, nota_credito").order("data").order("id").range(da, da + 999);
    if (error) { if (tabellaAssente(error)) return []; throw new Error(error.message); }
    righe.push(...data);
    if (data.length < 1000) break;
  }
  const mappa = new Map<string, { anno: number; direzione: "emessa" | "ricevuta"; numero: number; totale: number }>();
  for (const r of righe) {
    const anno = Number(r.data.slice(0, 4)); const k = `${anno}|${r.direzione}`;
    const v = mappa.get(k) ?? { anno, direzione: r.direzione, numero: 0, totale: 0 };
    v.numero++; v.totale = centesimi(v.totale + (r.nota_credito ? -1 : 1) * Number(r.totale));
    mappa.set(k, v);
  }
  return [...mappa.values()].sort((a, b) => b.anno - a.anno || a.direzione.localeCompare(b.direzione));
}

/* ------------------------------------------------------------------ */
/* L'archivio dentro Documenti                                         */
/* ------------------------------------------------------------------ */

/** In quale elenco di Documenti sta una fattura dell'archivio: emesse e ricevute, note di credito a parte. */
export const FILTRO_ARCHIVIO_PER_TIPO: Record<string, { direzione: "emessa" | "ricevuta"; nota_credito: boolean } | undefined> = {
  fattura: { direzione: "emessa", nota_credito: false },
  nota_credito: { direzione: "emessa", nota_credito: true },
  fattura_fornitore: { direzione: "ricevuta", nota_credito: false },
  nota_credito_fornitore: { direzione: "ricevuta", nota_credito: true },
};

/**
 * Le fatture dell'archivio che vanno mostrate nell'elenco dei documenti di quel tipo, ognuna nel suo mese.
 * Restano fuori quelle che sono già diventate un documento del Gestionale (le ricevute registrate dallo SDI): lì si vede il documento.
 * Solo lettura: stare nell'elenco non crea scadenze né registrazioni.
 */
export async function fattureArchivioDelTipo(tipo: string): Promise<VoceArchivio[]> {
  const filtro = FILTRO_ARCHIVIO_PER_TIPO[tipo];
  if (!filtro) return [];
  const tutte: VoceArchivio[] = [];
  const PAGINA = 1000;
  for (let da = 0; ; da += PAGINA) {
    const { data, error } = await db.from("gest_fatture_storiche").select(COLONNE)
      .eq("direzione", filtro.direzione).eq("nota_credito", filtro.nota_credito)
      .order("data", { ascending: false }).order("id").range(da, da + PAGINA - 1);
    if (error) { if (tabellaAssente(error)) return []; throw new Error(error.message); }
    tutte.push(...(data as VoceArchivio[]).map((v) => ({ ...v, imponibile: Number(v.imponibile), imposta: Number(v.imposta), totale: Number(v.totale) })));
    if ((data as unknown[]).length < PAGINA) break;
  }
  if (filtro.direzione === "emessa" || tutte.length === 0) return tutte;
  // quelle già registrate come documento: nell'elenco c'è il documento, non serve la copia d'archivio
  const registrate = new Set<string>();
  for (let da = 0; ; da += PAGINA) {
    const { data, error } = await db.from("gest_fatture_ricevute_registrate").select("storica_id").not("documento_id", "is", null).range(da, da + PAGINA - 1);
    if (error) break; // tabella non ancora presente: nessuna è registrata
    for (const r of data as { storica_id: string }[]) registrate.add(r.storica_id);
    if ((data as unknown[]).length < PAGINA) break;
  }
  return registrate.size ? tutte.filter((v) => !registrate.has(v.id)) : tutte;
}

const primoNumero = (s: string) => (/\d+/.exec(s ?? "")?.[0] ?? "").replace(/^0+(?=\d)/, "");
/** Chiave per riconoscere la stessa fattura vista due volte (file XML e registrazione di Mexal): data, totale e primo numero del documento. */
export const chiaveDoppione = (f: { data: string; numero: string; totale: number }) => `${f.data.slice(0, 10)}|${Math.abs(Math.round(f.totale * 100))}|${primoNumero(f.numero)}`;
/** Dall'elenco di Mexal toglie le fatture che ci sono anche in archivio: nel file c'è di più (righe, pagamento, XML), quindi si mostra quello. */
export function senzaQuelleInArchivio<T extends { data: string; numero: string; totale: number }>(diMexal: T[], archivio: { data: string; numero: string; totale: number }[]): T[] {
  if (archivio.length === 0) return diMexal;
  const presenti = new Set(archivio.map(chiaveDoppione));
  return diMexal.filter((f) => !presenti.has(chiaveDoppione(f)));
}
