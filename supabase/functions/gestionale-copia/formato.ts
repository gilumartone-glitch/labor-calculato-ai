// Copia notturna — il formato dei file e la regola di conservazione. Niente rete, niente database: si prova coi test.
// Ogni file depositato è: 8 byte «TFCOPIA1» · 16 byte di sale · 12 byte di vettore · il contenuto (gzip) cifrato AES-256-GCM.
// La chiave nasce dalla parola scelta dal titolare (PBKDF2-SHA256): senza quella parola i file non si aprono.

export const MAGIA = "TFCOPIA1";
export const GIRI_PBKDF2 = 210_000;
const enc = new TextEncoder();
// i tipi di TypeScript distinguono i byte «condivisi» da quelli normali: qui sono sempre normali
const bs = (b: Uint8Array) => b as unknown as BufferSource;

export const esadecimale = (b: Uint8Array) => Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join("");
export async function impronta(byte: Uint8Array): Promise<string> {
  return esadecimale(new Uint8Array(await crypto.subtle.digest("SHA-256", bs(byte))));
}

export const nuovoSale = () => crypto.getRandomValues(new Uint8Array(16));

export async function chiaveDaParola(parola: string, sale: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", enc.encode(parola), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt: bs(sale), iterations: GIRI_PBKDF2, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

async function attraverso(byte: Uint8Array, flusso: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const scrittore = flusso.writable.getWriter();
  void scrittore.write(bs(byte) as Uint8Array<ArrayBuffer>); void scrittore.close();
  return new Uint8Array(await new Response(flusso.readable).arrayBuffer());
}
export const comprimi = (byte: Uint8Array) => attraverso(byte, new CompressionStream("gzip"));
export const espandi = (byte: Uint8Array) => attraverso(byte, new DecompressionStream("gzip"));

/** Comprime e cifra: restituisce il file da depositare. */
export async function sigilla(chiave: CryptoKey, sale: Uint8Array, chiaro: Uint8Array): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cifrato = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, chiave, bs(await comprimi(chiaro))));
  const file = new Uint8Array(8 + 16 + 12 + cifrato.length);
  file.set(enc.encode(MAGIA), 0); file.set(sale, 8); file.set(iv, 24); file.set(cifrato, 36);
  return file;
}

/** Apre un file depositato con la parola. Parola sbagliata o file rovinato: errore. */
export async function apri(parola: string, file: Uint8Array): Promise<Uint8Array> {
  if (file.length < 37 || new TextDecoder().decode(file.subarray(0, 8)) !== MAGIA) throw new Error("Non è un file della copia notturna.");
  const chiave = await chiaveDaParola(parola, file.subarray(8, 24));
  let chiaro: ArrayBuffer;
  try { chiaro = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bs(file.subarray(24, 36)) }, chiave, bs(file.subarray(36))); }
  catch { throw new Error("Parola sbagliata oppure file rovinato."); }
  return espandi(new Uint8Array(chiaro));
}

export const RADICE = "copie";
export const cartellaDelGiorno = (giorno: string) => `${RADICE}/${giorno}`;
export const nomeParte = (tabella: string, n: number) => `${tabella}.${String(n).padStart(4, "0")}.jsonl.gz.tfc`;
export const NOME_INDICE = "indice.json.gz.tfc";

/** Quante righe leggere per volta: pezzi da circa 3 MB, secondo il peso medio di una riga. */
export function righePerPezzo(righeStimate: number, byteTotali: number): number {
  const medio = righeStimate > 0 ? byteTotali / righeStimate : 1000;
  return Math.max(25, Math.min(5000, Math.floor(3_000_000 / Math.max(medio, 200))));
}

const giorniFa = (oggi: string, n: number) => { const d = new Date(`${oggi}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
const mesiFa = (oggi: string, n: number) => { const d = new Date(`${oggi.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString().slice(0, 7); };

/**
 * Quali copie tenere: tutte quelle degli ultimi `giornaliere` giorni, più la prima copia di ognuno degli ultimi `mensili` mesi.
 * Restituisce i giorni da togliere. La copia di oggi e l'ultima rimasta non si tolgono mai; una data scritta male non si tocca.
 */
export function daTogliere(giorni: string[], oggi: string, regola = { giornaliere: 30, mensili: 12 }): string[] {
  const validi = [...new Set(giorni.filter((g) => /^\d{4}-\d{2}-\d{2}$/.test(g)))].sort();
  if (validi.length <= 1) return [];
  const soglia = giorniFa(oggi, regola.giornaliere - 1);
  const primoMese = mesiFa(oggi, regola.mensili - 1);
  const primaDelMese = new Map<string, string>();
  for (const g of validi) { const m = g.slice(0, 7); if (!primaDelMese.has(m)) primaDelMese.set(m, g); }
  const ultima = validi[validi.length - 1];
  return validi.filter((g) => {
    if (g === oggi || g === ultima || g >= soglia) return false;
    const m = g.slice(0, 7);
    return !(m >= primoMese && primaDelMese.get(m) === g);
  });
}
