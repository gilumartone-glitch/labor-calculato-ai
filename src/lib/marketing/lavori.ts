// Marketing › Lavori svolti — funzioni pure e di elaborazione immagini.
// Le foto si ridimensionano nel browser prima del caricamento: una versione grande per la
// galleria del sito (lato lungo 2000 px) e una miniatura (lato lungo 720 px) per le griglie.

export const LAVORI_BUCKET = "lavori-svolti";
/** Pagina del sito che ospita la galleria (shortcode [tecnofra_lavori]). */
export const LAVORI_PAGINA_SITO = "https://tecnofra.it/in-scena-realizzazioni-scenografiche/";

export const CATEGORIE_LAVORI = [
  "Teatro",
  "Televisione",
  "Musica e concerti",
  "Eventi e fiere",
  "Cinema e set",
  "Musei & Arte",
  "Altro",
] as const;
export type CategoriaLavoro = (typeof CATEGORIE_LAVORI)[number];

/** `anno` vuoto = la foto prende l'anno del lavoro. Serve quando lo stesso spettacolo è stato fatto in più anni. */
export type FotoLavoro = { path: string; thumb: string; w: number; h: number; alt?: string; anno?: number | null };

/** Colori degli ambiti, ripresi dai banner «Per il Teatro / la Tv / il Cinema / gli Eventi / la Danza» del sito. */
export const COLORI_CATEGORIA: Record<string, string> = {
  Teatro: "#7a1f1d",
  Televisione: "#0f5837",
  "Cinema e set": "#17407a",
  "Eventi e fiere": "#a87600",
  "Musica e concerti": "#d96a0b",
  "Musei & Arte": "#5b3a7a",
  "Musei e mostre": "#5b3a7a", // nome precedente
  Altro: "#3c434a",
};
export const coloreCategoria = (c?: string | null) => COLORI_CATEGORIA[c || ""] || COLORI_CATEGORIA.Altro;

export type Lavoro = {
  id: string;
  slug: string;
  spettacolo: string;
  lavorazioni: string;
  descrizione: string;
  committente: string;
  mostra_committente: boolean;
  luogo: string;
  anno: number | null;
  categoria: string;
  foto: FotoLavoro[];
  pubblicato: boolean;
  in_evidenza: boolean;
  ordine: number;
  caption: string;
  hashtags: string[];
  social_pubblicato_at: string | null;
  created_at: string;
  updated_at: string;
};

export const lavoroVuoto = (): Omit<Lavoro, "id" | "slug" | "created_at" | "updated_at"> => ({
  spettacolo: "",
  lavorazioni: "",
  descrizione: "",
  committente: "",
  mostra_committente: true,
  luogo: "",
  anno: new Date().getFullYear(),
  categoria: "Teatro",
  foto: [],
  pubblicato: false,
  in_evidenza: false,
  ordine: 0,
  caption: "",
  hashtags: [],
  social_pubblicato_at: null,
});

/** "L'Amica Geniale – Rai 1" → "l-amica-geniale-rai-1" */
export const slugify = (testo: string): string =>
  testo
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70) || "lavoro";

/** Slug unico rispetto a quelli esistenti (aggiunge -2, -3…). */
export const slugUnico = (base: string, esistenti: Iterable<string>): string => {
  const usati = new Set(esistenti);
  const radice = slugify(base);
  if (!usati.has(radice)) return radice;
  let n = 2;
  while (usati.has(`${radice}-${n}`)) n++;
  return `${radice}-${n}`;
};

/** Sposta un elemento di un array (per riordinare le foto). */
export const sposta = <T,>(lista: T[], da: number, a: number): T[] => {
  if (a < 0 || a >= lista.length || da === a) return lista;
  const copia = [...lista];
  const [el] = copia.splice(da, 1);
  copia.splice(a, 0, el);
  return copia;
};

/** Didascalia completa per i social: testo, link alla galleria, hashtag. */
export const captionCompleta = (caption: string, link: string, hashtags: string[]): string =>
  caption.trim()
  + (link.trim() ? `\n\n👉 Guarda tutte le foto: ${link.trim()}` : "")
  + (hashtags.length ? "\n\n" + hashtags.map((h) => `#${h.replace(/^#/, "")}`).join(" ") : "");

/** Testo descrittivo da passare al generatore della didascalia. */
export const contestoPerCaption = (l: Pick<Lavoro, "spettacolo" | "lavorazioni" | "descrizione" | "committente" | "luogo" | "anno" | "categoria">) =>
  [
    `Lavoro realizzato da Tecnofra per: ${l.spettacolo}`,
    l.lavorazioni && `Cosa abbiamo realizzato: ${l.lavorazioni}`,
    l.committente && `Committente (azienda che ci ha affidato il lavoro): ${l.committente}`,
    l.luogo && `Luogo / emittente: ${l.luogo}`,
    l.anno && `Anno: ${l.anno}`,
    l.categoria && `Ambito: ${l.categoria}`,
    l.descrizione && `Dettagli: ${l.descrizione}`,
  ].filter(Boolean).join("\n");

// ---------------------------------------------------------------- immagini (browser)

const caricaImmagine = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Immagine non leggibile"));
    img.src = src;
  });

const canvasInBlob = (canvas: HTMLCanvasElement, qualita: number): Promise<Blob> =>
  new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Conversione immagine fallita"))), "image/jpeg", qualita),
  );

const ridimensiona = async (img: HTMLImageElement, latoMax: number, qualita: number) => {
  const scala = Math.min(1, latoMax / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scala);
  const h = Math.round(img.naturalHeight * scala);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas non disponibile");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, w, h);
  return { blob: await canvasInBlob(canvas, qualita), w, h };
};

/** Prepara una foto scelta dall'utente: versione grande + miniatura, entrambe JPEG. */
export const preparaFoto = async (file: File) => {
  const url = URL.createObjectURL(file);
  try {
    const img = await caricaImmagine(url);
    const grande = await ridimensiona(img, 2000, 0.85);
    const mini = await ridimensiona(img, 720, 0.8);
    return { grande: grande.blob, mini: mini.blob, w: grande.w, h: grande.h };
  } finally {
    URL.revokeObjectURL(url);
  }
};

/**
 * Slide 1080×1350 (4:5, il formato più grande accettato da Instagram) ritagliata al centro.
 * La prima slide porta il nome dello spettacolo e il logo Tecnofra.
 */
export const componiSlide = async (
  fotoUrl: string,
  opzioni: { titolo?: string; sottotitolo?: string; conMarchio?: boolean } = {},
): Promise<string> => {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas non disponibile");
  ctx.fillStyle = "#0b1114";
  ctx.fillRect(0, 0, W, H);

  const img = await caricaImmagine(fotoUrl);
  const r = Math.max(W / img.naturalWidth, H / img.naturalHeight);
  const dw = img.naturalWidth * r;
  const dh = img.naturalHeight * r;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);

  if (opzioni.conMarchio && opzioni.titolo) {
    const g = ctx.createLinearGradient(0, H * 0.55, 0, H);
    g.addColorStop(0, "rgba(6,12,15,0)");
    g.addColorStop(1, "rgba(6,12,15,0.92)");
    ctx.fillStyle = g;
    ctx.fillRect(0, H * 0.55, W, H * 0.45);

    // filetto turchese
    ctx.fillStyle = "#00A3AC";
    ctx.fillRect(64, H - 300, 90, 6);

    ctx.fillStyle = "#ffffff";
    ctx.textBaseline = "top";
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = 14;
    let size = 78;
    const font = (s: number) => `800 ${s}px "Oswald", "Barlow Condensed", "Arial Narrow", sans-serif`;
    const titolo = opzioni.titolo.toUpperCase();
    ctx.font = font(size);
    while (ctx.measureText(titolo).width > W - 128 && size > 40) {
      size -= 2;
      ctx.font = font(size);
    }
    ctx.fillText(titolo, 64, H - 270);
    if (opzioni.sottotitolo) {
      ctx.font = 'italic 500 38px "Georgia", "Times New Roman", serif';
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      let sub = opzioni.sottotitolo;
      while (ctx.measureText(sub).width > W - 128 && sub.length > 4) sub = sub.slice(0, -2);
      if (sub !== opzioni.sottotitolo) sub = sub.replace(/\s*\S*$/, "") + "…";
      ctx.fillText(sub, 64, H - 270 + size + 18);
    }
    ctx.shadowBlur = 0;

    try {
      const logo = await caricaImmagine("/tecnofra-logo.png");
      const lh = 58;
      const lw = (logo.naturalWidth / logo.naturalHeight) * lh;
      ctx.drawImage(logo, W - lw - 56, H - lh - 56, lw, lh);
    } catch {
      ctx.font = '800 34px "Oswald", sans-serif';
      ctx.fillStyle = "#ffffff";
      ctx.fillText("TECNOFRA", W - 240, H - 100);
    }
  }
  return canvas.toDataURL("image/jpeg", 0.9);
};

// ---- stesso spettacolo, più lavori / più anni

/** Chiave per riconoscere lo stesso spettacolo scritto in modi leggermente diversi. */
export const chiaveSpettacolo = (s: string) => slugify(s);

export const annoFoto = (f: FotoLavoro, l: { anno: number | null }) => (typeof f.anno === "number" ? f.anno : l.anno ?? null);

/** Anni distinti delle foto di un lavoro, in ordine. */
export const anniLavoro = (l: { anno: number | null; foto: FotoLavoro[] }): number[] => {
  const anni = new Set<number>();
  (l.foto || []).forEach((f) => { const a = annoFoto(f, l); if (typeof a === "number") anni.add(a); });
  if (!anni.size && typeof l.anno === "number") anni.add(l.anno);
  return [...anni].sort((a, b) => a - b);
};

export const etichettaAnni = (anni: number[]) =>
  !anni.length ? "" : anni.length <= 3 ? anni.join(", ") : `${anni[0]}–${anni[anni.length - 1]}`;

type Unibile = Pick<Lavoro, "spettacolo" | "lavorazioni" | "descrizione" | "committente" | "mostra_committente" | "luogo" | "anno" | "categoria" | "foto" | "pubblicato" | "in_evidenza" | "ordine" | "caption" | "hashtags">;

/**
 * Unisce in `base` le foto e i dati di altri lavori dello stesso spettacolo.
 * Ogni foto conserva l'anno del lavoro da cui arriva; i campi vuoti di `base` si riempiono con quelli degli altri.
 */
export const unisciLavori = <T extends Unibile>(base: T, altri: Unibile[]): T => {
  const tutti = [base, ...altri];
  const conAnno = (l: Unibile) => (l.foto || []).map((f) => ({ ...f, anno: annoFoto(f, l) }));
  const visti = new Set<string>();
  const foto = tutti.flatMap(conAnno).filter((f) => (visti.has(f.path) ? false : (visti.add(f.path), true)));
  const primo = <K extends keyof Unibile>(k: K) => tutti.map((l) => l[k]).find((v) => typeof v === "string" ? v.trim() !== "" : v !== null && v !== undefined) ?? base[k];
  const anni = anniLavoro({ anno: null, foto });
  const ordini = tutti.map((l) => l.ordine || 0).filter((o) => o > 0);
  return {
    ...base,
    lavorazioni: primo("lavorazioni"),
    descrizione: primo("descrizione"),
    committente: primo("committente"),
    luogo: primo("luogo"),
    caption: primo("caption"),
    // se uno dei lavori ha un ambito preciso, si preferisce ad «Altro»
    categoria: tutti.map((l) => l.categoria).find((c) => c && c !== "Altro") || base.categoria,
    anno: anni.length ? anni[anni.length - 1] : base.anno,
    foto,
    pubblicato: tutti.some((l) => l.pubblicato),
    in_evidenza: tutti.some((l) => l.in_evidenza),
    ordine: ordini.length ? Math.min(...ordini) : base.ordine,
    hashtags: [...new Set(tutti.flatMap((l) => l.hashtags || []))],
  };
};

/** Valori già usati in un campo (per suggerirli quando si inserisce un nuovo lavoro). */
export const valoriUsati = (lavori: Pick<Lavoro, "spettacolo" | "luogo" | "committente">[], campo: "spettacolo" | "luogo" | "committente") =>
  [...new Set(lavori.map((l) => (l[campo] || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "it"));
