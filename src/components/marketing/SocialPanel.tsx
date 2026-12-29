import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Loader2, Search, Sparkles, Download, Copy, RefreshCw, Image as ImageIcon, ExternalLink, Plus, X, Send, Facebook, Instagram } from "lucide-react";
import { toast } from "sonner";

type WooProduct = {
  id: number;
  name: string;
  permalink: string;
  short_description: string;
  description: string;
  images: { src: string; alt?: string }[];
  categories: string[];
  tags: string[];
};

type Slide = { id: string; productId: number; productName: string; dataUrl: string; style: "scene" | "clean" | "editorial" };

type PublishResponse = {
  ok?: boolean;
  error?: string;
  action?: string;
  code?: string;
  urls?: string[];
  results?: unknown;
  errors?: Record<string, { error?: string; action?: string }>;
};

type InvokeErrorWithContext = Error & { context?: { json?: () => Promise<PublishResponse> } };

const formatPublishErrors = (result: PublishResponse | null | undefined) => {
  const channelErrors = result?.errors
    ? Object.entries(result.errors).map(([channel, err]) => `${channel}: ${err.error}${err.action ? `\n${err.action}` : ""}`).join("\n\n")
    : "";
  return channelErrors || (result?.action ? `${result.error}\n${result.action}` : result?.error) || "Errore pubblicazione";
};

// L'elenco intero del sito (quasi 2.000 prodotti) costa un paio di minuti: si tiene da parte e si riusa per 6 ore.
// In memoria per tutta la sessione, e nel browser se ci sta (se è troppo grande si rinuncia senza errori).
const CHIAVE_ELENCO = "tecnofra:marketing:prodotti:v1";
const SEI_ORE = 6 * 3_600_000;
let elencoInMemoria: { quando: number; lista: WooProduct[] } | null = null;
const leggiElenco = (): { quando: number; lista: WooProduct[] } | null => {
  if (elencoInMemoria) return elencoInMemoria;
  try {
    const t = localStorage.getItem(CHIAVE_ELENCO);
    const c = t ? JSON.parse(t) : null;
    if (c && typeof c.quando === "number" && Array.isArray(c.lista)) { elencoInMemoria = c; return c; }
  } catch { /* copia nel browser illeggibile: si riscarica */ }
  return null;
};
const ricordaElenco = (lista: WooProduct[]) => {
  elencoInMemoria = { quando: Date.now(), lista };
  try { localStorage.setItem(CHIAVE_ELENCO, JSON.stringify(elencoInMemoria)); } catch { try { localStorage.removeItem(CHIAVE_ELENCO); } catch { /* niente */ } }
};

export const SocialPanel = () => {
  const [search, setSearch] = useState("");
  const [products, setProducts] = useState<WooProduct[]>([]);
  const [loading, setLoading] = useState(false);
  const [completando, setCompletando] = useState(false);
  const giro = useRef(0);
  const [selected, setSelected] = useState<WooProduct | null>(null);
  const [loadError, setLoadError] = useState("");
  const [categories, setCategories] = useState<{ id: number; name: string; slug: string; count: number }[]>([]);
  const [category, setCategory] = useState("");
  const [tone, setTone] = useState("professionale, italiano, competente");
  const [extra, setExtra] = useState("");
  const [style, setStyle] = useState<"scene" | "clean" | "editorial">("editorial");
  const [generating, setGenerating] = useState<null | "caption" | "image" | "all">(null);
  const [caption, setCaption] = useState("");
  const [hashtags, setHashtags] = useState<string[]>([]);
  const [imageDataUrl, setImageDataUrl] = useState("");
  const [headline, setHeadline] = useState("LA RUOTA SBAGLIATA SI SENTE.");
  const [headlineAccent, setHeadlineAccent] = useState("SBAGLIATA");
  const [subtitle, setSubtitle] = useState("Quella giusta… no.");
  const [ctaText, setCtaText] = useState("CONSULENZA GRATUITA");
  const [carousel, setCarousel] = useState<Slide[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [targets, setTargets] = useState<{ fb: boolean; ig: boolean }>({ fb: true, ig: true });
  const [ctaLink, setCtaLink] = useState("");
  const [history, setHistory] = useState<Array<{ id: string; created_at: string; status: string; title: string; detail: string; channel: string; meta: any }>>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [republishingId, setRepublishingId] = useState<string | null>(null);

  useEffect(() => {
    if (selected?.permalink) setCtaLink(selected.permalink);
  }, [selected?.id]);

  const loadHistory = async () => {
    setHistoryLoading(true);
    try {
      const { data, error } = await supabase
        .from("marketing_activity_log")
        .select("id, created_at, status, title, detail, channel, meta")
        .eq("type", "social")
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) throw error;
      setHistory((data || []) as any);
    } catch (e: any) {
      toast.error(e.message || "Errore caricamento storico");
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => { loadHistory(); }, []);

  const republish = async (entry: typeof history[number], onlyChannel?: "facebook" | "instagram") => {
    const urls: string[] = Array.isArray(entry.meta?.urls) ? entry.meta.urls : [];
    if (!urls.length) return toast.error("Questo post non ha immagini riutilizzabili nello storico");
    const caption = entry.detail || "";
    const t: string[] = onlyChannel ? [onlyChannel] : (Array.isArray(entry.meta?.targets) ? entry.meta.targets : ["facebook", "instagram"]);
    setRepublishingId(entry.id);
    try {
      const { data, error } = await supabase.functions.invoke("social-publish", {
        body: { imageUrls: urls, caption, targets: t },
      });
      if (error) {
        const invokeError = error as InvokeErrorWithContext;
        const errorBody = await invokeError.context?.json?.().catch(() => null);
        throw new Error(formatPublishErrors(errorBody) || invokeError.message);
      }
      const result = data as PublishResponse | null;
      if (result?.ok === false || result?.error) throw new Error(formatPublishErrors(result));
      const warnings = result?.errors ? Object.keys(result.errors) : [];
      if (warnings.length) toast.warning(`Ripubblicato solo in parte. Errore: ${warnings.join(", ")}`);
      else toast.success("Ripubblicato!");
      try {
        const { data: u } = await supabase.auth.getUser();
        if (u.user) await supabase.from("marketing_activity_log").insert({
          created_by: u.user.id,
          type: "social",
          channel: t.join("+"),
          title: entry.title + " (ripubblicato)",
          detail: caption.slice(0, 280),
          status: warnings.length ? "error" : "success",
          recipients_count: 0,
          meta: { targets: t, slides: urls.length, urls, errors: result?.errors, republishedFrom: entry.id },
        } as any);
      } catch {}
      await loadHistory();
    } catch (e: any) {
      toast.error(e.message || "Errore ripubblicazione");
    } finally {
      setRepublishingId(null);
    }
  };

  const wooFetch = async (params: Record<string, string>) => {
    const qs = new URLSearchParams(params).toString();
    const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/woo-products${qs ? `?${qs}` : ""}`;
    // la funzione risponde solo a chi è entrato nell'app: si manda l'accesso della persona, non la sola chiave pubblica
    const { data: sessione } = await supabase.auth.getSession();
    return fetch(url, { headers: { Authorization: `Bearer ${sessione.session?.access_token ?? import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}`, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY } });
  };

  const loadCategories = async () => {
    try {
      const r = await wooFetch({ mode: "categories" });
      const j = await r.json();
      if (Array.isArray(j)) setCategories(j);
    } catch { /* categorie opzionali */ }
  };

  const loadProducts = async (q = "", cat = category, forza = false) => {
    const mio = ++giro.current;           // se nel frattempo parte un'altra ricerca, questa non scrive più
    const ancoraMio = () => mio === giro.current;
    const leggi = async (params: Record<string, string>) => {
      const r = await wooFetch(params);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Errore caricamento prodotti");
      return { lista: (Array.isArray(j) ? j : Array.isArray(j.products) ? j.products : []) as WooProduct[], avviso: !Array.isArray(j) && j.warning ? String(j.warning) : "" };
    };
    setLoadError("");
    setCompletando(false);
    try {
      const isServices = cat === "__servizi__";
      const intero = !q && !cat;
      // elenco intero già scaricato: si mostra subito; se è fresco non si richiede niente
      if (intero && !forza) {
        const c = leggiElenco();
        if (c) {
          setProducts(c.lista); setLoading(false);
          if (Date.now() - c.quando < SEI_ORE) return;
        }
      }
      const giaMostrati = intero && !forza && Boolean(leggiElenco());
      if (!giaMostrati) setLoading(true);
      if (isServices) {
        const s = await leggi({ mode: "services", ...(q ? { search: q } : {}) });
        if (ancoraMio()) setProducts(s.lista);
        return;
      }
      const filtri = { ...(q ? { search: q } : {}), ...(cat ? { category: cat } : {}) };
      const servizi = !cat ? leggi({ mode: "services", ...(q ? { search: q } : {}) }).then((s) => s.lista).catch(() => [] as WooProduct[]) : Promise.resolve([] as WooProduct[]);
      // prima i primi 100, che arrivano in pochi secondi; il resto si aggiunge sotto
      if (!giaMostrati) {
        const [primi, serv] = await Promise.all([leggi({ ...filtri, per_page: "100" }), servizi]);
        if (!ancoraMio()) return;
        setProducts([...serv, ...primi.lista]);
        if (primi.avviso) setLoadError(primi.avviso);
        setLoading(false);
        if (primi.lista.length < 100) { if (intero) ricordaElenco([...serv, ...primi.lista]); return; }
      }
      setCompletando(true);
      const [tutti, serv] = await Promise.all([leggi({ ...filtri, per_page: "100", all: "1" }), servizi]);
      if (!ancoraMio()) return;
      const lista = [...serv, ...tutti.lista];
      // un elenco intero più corto di quello già mostrato vuol dire che il sito ha interrotto: si tiene quello che c'è
      if (tutti.lista.length >= 100 || !giaMostrati) { setProducts(lista); if (intero && !tutti.avviso) ricordaElenco(lista); }
      if (tutti.avviso) setLoadError(tutti.avviso);
    } catch (e: any) {
      if (!ancoraMio()) return;
      const message = e.message || "Errore";
      setLoadError(message);
      if (!leggiElenco() || q || cat) setProducts((p) => (p.length ? p : []));
      toast.error(message);
    } finally {
      if (ancoraMio()) { setLoading(false); setCompletando(false); }
    }
  };

  useEffect(() => { loadProducts(); loadCategories(); }, []);

  const loadImg = (src: string): Promise<HTMLImageElement> =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("img load fail: " + src));
      img.src = src;
    });

  // Brand colors: primary turquoise #00A3AC, secondary black, tertiary white
  type ComposeOpts = {
    bgUrl: string;
    productImgUrl: string;
    productName: string;
    mode: "scene" | "clean" | "editorial";
    headline?: string;
    headlineAccent?: string;
    subtitle?: string;
    cta?: string;
  };

  const composeBrandedImage = async (opts: ComposeOpts): Promise<string> => {
    const { bgUrl, productImgUrl, productName, mode } = opts;
    const SIZE = 1080;
    const canvas = document.createElement("canvas");
    canvas.width = SIZE; canvas.height = SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas non disponibile");

    // ===== EDITORIAL (Tecnofra Facebook style) =====
    if (mode === "editorial") {
      // 1) background = product photo darkened + blurred
      try {
        const bg = await loadImg(productImgUrl);
        const ratio = Math.max(SIZE / bg.width, SIZE / bg.height);
        const w = bg.width * ratio, h = bg.height * ratio;
        ctx.filter = "blur(2px) brightness(0.55) saturate(0.9)";
        ctx.drawImage(bg, (SIZE - w) / 2, (SIZE - h) / 2, w, h);
        ctx.filter = "none";
      } catch {
        ctx.fillStyle = "#1a2329"; ctx.fillRect(0, 0, SIZE, SIZE);
      }
      const gr = ctx.createLinearGradient(0, 0, 0, SIZE);
      gr.addColorStop(0, "rgba(10,18,22,0.85)");
      gr.addColorStop(0.5, "rgba(10,18,22,0.25)");
      gr.addColorStop(1, "rgba(10,18,22,0.85)");
      ctx.fillStyle = gr; ctx.fillRect(0, 0, SIZE, SIZE);

      // 2) sharp product photo centered — multiply to drop white background
      try {
        const prod = await loadImg(productImgUrl);
        const targetBox = SIZE * 0.58;
        const r = Math.min(targetBox / prod.width, targetBox / prod.height);
        const pw = prod.width * r, ph = prod.height * r;
        const px = (SIZE - pw) / 2;
        const py = SIZE * 0.36;

        // soft turquoise glow behind product
        const glow = ctx.createRadialGradient(SIZE / 2, py + ph / 2, 20, SIZE / 2, py + ph / 2, Math.max(pw, ph) * 0.75);
        glow.addColorStop(0, "rgba(0,163,172,0.35)");
        glow.addColorStop(1, "rgba(0,163,172,0)");
        ctx.fillStyle = glow;
        ctx.fillRect(0, py - 40, SIZE, ph + 80);

        // multiply blend → white pixels of the source disappear into dark bg
        ctx.globalCompositeOperation = "screen";
        ctx.drawImage(prod, px, py, pw, ph);
        ctx.globalCompositeOperation = "source-over";
        // re-draw normally with lowered opacity for color fidelity
        ctx.globalAlpha = 0.95;
        ctx.drawImage(prod, px, py, pw, ph);
        ctx.globalAlpha = 1;
      } catch (e) { console.warn("product img fail", e); }

      // 3) HEADLINE (bold condensed, accent word turquoise)
      const headlineText = (opts.headline || productName).toUpperCase();
      const accent = (opts.headlineAccent || "").toUpperCase().trim();
      ctx.textBaseline = "top";
      ctx.font = '900 96px "Impact", "Oswald", "Arial Narrow", sans-serif';
      const words = headlineText.split(" ");
      const maxW = SIZE - 100;
      const lines: string[] = [];
      let line = "";
      for (const w of words) {
        const test = line ? line + " " + w : w;
        if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
      }
      if (line) lines.push(line);
      const startY = 60;
      const lineH = 96;
      lines.slice(0, 3).forEach((l, i) => {
        const totalW = ctx.measureText(l).width;
        let x = (SIZE - totalW) / 2;
        const y = startY + i * lineH;
        const lw = l.split(" ");
        for (let k = 0; k < lw.length; k++) {
          const w = lw[k];
          const segW = ctx.measureText(w).width;
          const spaceW = k < lw.length - 1 ? ctx.measureText(" ").width : 0;
          ctx.fillStyle = accent && w === accent ? "#00C8D1" : "#FFFFFF";
          ctx.shadowColor = "rgba(0,0,0,0.6)";
          ctx.shadowBlur = 12;
          ctx.fillText(w, x, y);
          ctx.shadowBlur = 0;
          x += segW + spaceW;
        }
      });

      // 4) SUBTITLE italic
      const sub = opts.subtitle || "";
      if (sub) {
        ctx.font = 'italic 500 52px "Georgia", "Times New Roman", serif';
        ctx.fillStyle = "#FFFFFF";
        ctx.shadowColor = "rgba(0,0,0,0.55)";
        ctx.shadowBlur = 10;
        const sw = ctx.measureText(sub).width;
        const subY = startY + lines.slice(0, 3).length * lineH + 8;
        ctx.fillText(sub, (SIZE - sw) / 2, subY);
        ctx.shadowBlur = 0;
      }

      // 5) Bottom turquoise bar with CTA + logo — auto-fit font so text is never cut
      const BAR_H = 130;
      ctx.fillStyle = "#00A3AC"; ctx.fillRect(0, SIZE - BAR_H, SIZE, BAR_H);
      ctx.fillStyle = "rgba(0,0,0,0.25)"; ctx.fillRect(0, SIZE - BAR_H, SIZE, 2);

      // Try to load logo first so we know the reserved width
      let logoImg: HTMLImageElement | null = null;
      try { logoImg = await loadImg("/tecnofra-logo.png"); } catch { logoImg = null; }
      const LOGO_H = 88;
      const LOGO_PAD_RIGHT = 36;
      const LOGO_GAP = 28;
      const logoW = logoImg ? (logoImg.width / logoImg.height) * LOGO_H : 0;
      const reservedRight = logoImg ? logoW + LOGO_PAD_RIGHT + LOGO_GAP : 220;

      const ctaText = (opts.cta || "CONSULENZA GRATUITA").toUpperCase();
      const PAD_LEFT = 50;
      const maxCtaW = SIZE - PAD_LEFT - reservedRight;
      let ctaSize = 54;
      // Peso medio (600) per testo "leggermente grasso" ma leggibile
      const ctaFont = (s: number) => `600 ${s}px "Oswald", "Barlow Condensed", "Arial Narrow", sans-serif`;
      ctx.font = ctaFont(ctaSize);
      while (ctx.measureText(ctaText).width > maxCtaW && ctaSize > 20) {
        ctaSize -= 2;
        ctx.font = ctaFont(ctaSize);
      }
      ctx.fillStyle = "#FFFFFF";
      ctx.textBaseline = "middle";
      ctx.fillText(ctaText, PAD_LEFT, SIZE - BAR_H / 2);
      ctx.textBaseline = "top";

      if (logoImg) {
        ctx.drawImage(logoImg, SIZE - logoW - LOGO_PAD_RIGHT, SIZE - BAR_H + (BAR_H - LOGO_H) / 2, logoW, LOGO_H);
      }


      return canvas.toDataURL("image/png");
    }

    // ===== SCENE / CLEAN =====
    if (mode === "scene") {
      try {
        const bg = await loadImg(bgUrl);
        const ratio = Math.max(SIZE / bg.width, SIZE / bg.height);
        const w = bg.width * ratio, h = bg.height * ratio;
        ctx.drawImage(bg, (SIZE - w) / 2, (SIZE - h) / 2, w, h);
      } catch {
        ctx.fillStyle = "#000000"; ctx.fillRect(0, 0, SIZE, SIZE);
      }
    } else {
      ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 0, SIZE, SIZE);
      ctx.save();
      ctx.fillStyle = "#00A3AC";
      ctx.translate(SIZE, 0);
      ctx.rotate(Math.PI / 4);
      for (let i = 0; i < 6; i++) ctx.fillRect(-200 + i * 60, -300, 24, 600);
      ctx.restore();
      ctx.fillStyle = "#000000"; ctx.fillRect(0, SIZE - 260, SIZE, 260);
      ctx.fillStyle = "#00A3AC"; ctx.fillRect(0, SIZE - 264, SIZE, 4);
    }

    try {
      const prod = await loadImg(productImgUrl);
      const targetBox = SIZE * (mode === "clean" ? 0.58 : 0.62);
      const r = Math.min(targetBox / prod.width, targetBox / prod.height);
      const pw = prod.width * r, ph = prod.height * r;
      const px = (SIZE - pw) / 2;
      const py = (mode === "clean" ? (SIZE - 260) / 2 - ph / 2 + 40 : (SIZE - ph) / 2 - 40);
      if (mode === "scene") {
        ctx.fillStyle = "rgba(0,0,0,0.35)";
        ctx.beginPath();
        ctx.ellipse(SIZE / 2, py + ph + 30, pw / 2.2, 24, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.drawImage(prod, px, py, pw, ph);
    } catch (e) { console.warn("product image fail", e); }

    try {
      const logo = await loadImg("/tecnofra-logo.ico");
      const lh = mode === "clean" ? 80 : 72;
      const lw = (logo.width / logo.height) * lh;
      ctx.drawImage(logo, 48, 48, lw, lh);
    } catch {
      ctx.fillStyle = mode === "clean" ? "#000000" : "#00A3AC";
      ctx.font = "800 32px Inter, system-ui, sans-serif";
      ctx.textBaseline = "top";
      ctx.fillText("TECNOFRA", 48, 60);
    }

    if (mode === "scene") {
      const grad = ctx.createLinearGradient(0, SIZE - 320, 0, SIZE);
      grad.addColorStop(0, "rgba(0,0,0,0)");
      grad.addColorStop(1, "rgba(0,0,0,0.95)");
      ctx.fillStyle = grad; ctx.fillRect(0, SIZE - 320, SIZE, 320);
      ctx.fillStyle = "#00A3AC"; ctx.fillRect(50, SIZE - 170, 80, 5);
    }

    const drawWrapped = (text: string, x: number, y: number, maxW: number, lineH: number, maxLines: number) => {
      const words = text.toUpperCase().split(" ");
      let line = ""; const lines: string[] = [];
      for (const w of words) {
        const test = line ? line + " " + w : w;
        if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
      }
      if (line) lines.push(line);
      const shown = lines.slice(0, maxLines);
      if (lines.length > maxLines) shown[maxLines - 1] = shown[maxLines - 1].replace(/.{0,3}$/, "…");
      shown.forEach((l, i) => ctx.fillText(l, x, y + i * lineH));
    };

    ctx.fillStyle = "#FFFFFF";
    ctx.textBaseline = "top";
    ctx.font = `800 ${mode === "clean" ? 48 : 54}px Inter, system-ui, sans-serif`;
    drawWrapped(productName, 50, mode === "clean" ? SIZE - 200 : SIZE - 150, SIZE - 100, mode === "clean" ? 56 : 62, 2);

    return canvas.toDataURL("image/png");
  };

  const generate = async (mode: "caption" | "image" | "all") => {
    if (!selected) return toast.error("Seleziona un prodotto");
    setGenerating(mode);
    try {
      const { data, error } = await supabase.functions.invoke("social-generate", {
        body: { product: selected, mode, tone, extraPrompt: extra, background: style },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      if (mode !== "image") {
        setCaption(data.caption || "");
        setHashtags(data.hashtags || []);
        if (data.headline) setHeadline(String(data.headline).toUpperCase());
        if (data.headlineAccent) setHeadlineAccent(String(data.headlineAccent).toUpperCase());
        if (data.subtitle) setSubtitle(String(data.subtitle));
        if (data.cta) setCtaText(String(data.cta).toUpperCase());
      }
      if (mode !== "caption") {
        try {
          const branded = await composeBrandedImage({
            bgUrl: data.imageDataUrl || "",
            productImgUrl: selected.images?.[0]?.src || "",
            productName: selected.name,
            mode: style,
            headline: data.headline || headline,
            headlineAccent: data.headlineAccent || headlineAccent,
            subtitle: data.subtitle || subtitle,
            cta: data.cta || ctaText,
          });
          setImageDataUrl(branded);
        } catch (err: any) {
          console.error(err);
          toast.warning("Overlay non riuscito: " + (err.message || ""));
        }
      }
      toast.success("Generato");
    } catch (e: any) {
      toast.error(e.message || "Errore generazione");
    } finally {
      setGenerating(null);
    }
  };

  const recompose = async () => {
    if (!selected) return;
    try {
      const branded = await composeBrandedImage({
        bgUrl: "",
        productImgUrl: selected.images?.[0]?.src || "",
        productName: selected.name,
        mode: style,
        headline, headlineAccent, subtitle, cta: ctaText,
      });
      setImageDataUrl(branded);
      toast.success("Immagine aggiornata");
    } catch (e: any) {
      toast.error(e.message || "Errore");
    }
  };

  const addToCarousel = () => {
    if (!imageDataUrl || !selected) return toast.error("Genera prima un'immagine");
    setCarousel((c) => [...c, { id: crypto.randomUUID(), productId: selected.id, productName: selected.name, dataUrl: imageDataUrl, style }]);
    toast.success(`Slide ${carousel.length + 1} aggiunta`);
  };
  const removeFromCarousel = (id: string) => setCarousel((c) => c.filter((s) => s.id !== id));

  const fullCaption = caption
    + (ctaLink.trim() ? `\n\n👉 Scopri di più: ${ctaLink.trim()}` : "")
    + (hashtags.length ? "\n\n" + hashtags.map((h) => `#${h}`).join(" ") : "");
  const copyAll = () => { navigator.clipboard.writeText(fullCaption); toast.success("Caption copiata"); };
  const downloadImage = () => {
    if (!imageDataUrl) return;
    const a = document.createElement("a");
    a.href = imageDataUrl; a.download = `tecnofra-${selected?.id || "post"}.png`; a.click();
  };

  const publish = async () => {
    const slidesToPublish = carousel.length > 0 ? carousel.map((s) => s.dataUrl) : (imageDataUrl ? [imageDataUrl] : []);
    if (!slidesToPublish.length) return toast.error("Nessuna immagine da pubblicare");
    if (!fullCaption.trim()) return toast.error("Caption mancante");
    if (!targets.fb && !targets.ig) return toast.error("Seleziona almeno un canale");
    setPublishing(true);
    const t: string[] = [];
    if (targets.fb) t.push("facebook");
    if (targets.ig) t.push("instagram");
    const logActivity = async (status: "success" | "error", detail: string, meta: Record<string, unknown> = {}) => {
      try {
        const { data: u } = await supabase.auth.getUser();
        if (!u.user) return;
        await supabase.from("marketing_activity_log").insert({
          created_by: u.user.id,
          type: "social",
          channel: t.join("+") || "social",
          title: selected?.name ? `Post: ${selected.name}` : "Post social",
          detail,
          status,
          recipients_count: 0,
          meta: { targets: t, slides: slidesToPublish.length, productId: selected?.id, ...meta },
        } as any);
      } catch (err) { console.warn("log fail", err); }
    };
    try {
      const { data, error } = await supabase.functions.invoke("social-publish", {
        body: { slides: slidesToPublish, caption: fullCaption, targets: t },
      });
      if (error) {
        const invokeError = error as InvokeErrorWithContext;
        const errorBody = await invokeError.context?.json?.().catch(() => null);
        throw new Error(formatPublishErrors(errorBody) || invokeError.message);
      }
      const result = data as PublishResponse | null;
      if (result?.ok === false || result?.error) {
        throw new Error(formatPublishErrors(result));
      }
      const warnings = result?.errors ? Object.keys(result.errors) : [];
      if (warnings.length) toast.warning(`Pubblicato solo su alcuni canali. Errore: ${warnings.join(", ")}`);
      else toast.success("Pubblicato!");
      console.log("publish result", data);
      await logActivity(warnings.length ? "error" : "success", fullCaption.slice(0, 280), { urls: result?.urls, errors: result?.errors });
    } catch (e: any) {
      toast.error(e.message || "Errore pubblicazione");
      await logActivity("error", e.message || "Errore pubblicazione");
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.4fr] gap-6">
      {/* LEFT — products */}
      <div className="border-2 border-ink/15 rounded-sm bg-paper p-4">
        <div className="flex items-center gap-2 mb-3">
          <Input
            placeholder="Cerca prodotto su tecnofra.it..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && loadProducts(search)}
          />
          <Button size="sm" variant="outline" onClick={() => loadProducts(search)}>
            <Search className="w-4 h-4" />
          </Button>
        </div>
        <div className="flex items-center gap-2 mb-3">
          <select
            className="flex h-10 w-full rounded-sm border-2 border-ink/15 bg-background px-3 text-sm font-semibold"
            value={category}
            onChange={(e) => { setCategory(e.target.value); loadProducts(search, e.target.value); }}
          >
            <option value="">Tutte le categorie</option>
            <option value="__servizi__">Servizi (pagine sito)</option>
            {categories.map((c) => (
              <option key={c.id} value={String(c.id)}>{c.name} ({c.count})</option>
            ))}

          </select>
          <Button size="sm" variant="outline" onClick={() => { setSearch(""); setCategory(""); loadProducts("", "", true); }}>
            <RefreshCw className="w-4 h-4" />
          </Button>
        </div>
        <div className="mb-2 text-xs font-semibold text-muted-foreground flex items-center gap-2">{products.length} prodotti{completando && <span className="inline-flex items-center gap-1 font-normal"><Loader2 className="w-3 h-3 animate-spin" /> sto caricando gli altri…</span>}</div>
        {loadError && (
          <div className="mb-3 rounded-sm border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {loadError}
          </div>
        )}
        {loading ? (
          <div className="grid place-items-center py-12"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
        ) : (
          <div className="grid grid-cols-2 gap-2 max-h-[70vh] overflow-y-auto pr-1">
            {products.map((p) => (
              <button
                key={p.id}
                onClick={() => { setSelected(p); setCaption(""); setHashtags([]); setImageDataUrl(""); }}
                className={`text-left border-2 rounded-sm overflow-hidden transition-all ${selected?.id === p.id ? "border-primary shadow-md" : "border-ink/15 hover:border-ink/40"}`}
              >
                <div className="aspect-square bg-muted overflow-hidden">
                  {p.images?.[0]?.src ? (
                    <img src={p.images[0].src} alt={p.name} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full grid place-items-center text-muted-foreground"><ImageIcon className="w-6 h-6" /></div>
                  )}
                </div>
                <div className="p-2">
                  <div className="text-xs font-semibold leading-tight line-clamp-2">{p.name}</div>
                  <div className="text-[10px] text-muted-foreground mt-1">{p.categories.slice(0, 2).join(" · ")}</div>
                </div>
              </button>
            ))}
            {products.length === 0 && (
              <div className="col-span-2 text-center text-sm text-muted-foreground py-8">Nessun prodotto</div>
            )}
          </div>
        )}
      </div>

      {/* RIGHT — generator */}
      <div className="space-y-4">
        {!selected ? (
          <div className="border-2 border-dashed border-ink/20 rounded-sm p-12 text-center text-muted-foreground">
            Seleziona un prodotto a sinistra per generare il post
          </div>
        ) : (
          <>
            <div className="border-2 border-ink/15 rounded-sm bg-paper p-4">
              <div className="flex items-start justify-between gap-3 mb-3">
                <div>
                  <div className="font-display text-lg font-semibold leading-tight">{selected.name}</div>
                  <a href={selected.permalink} target="_blank" rel="noreferrer" className="text-xs text-primary inline-flex items-center gap-1 hover:underline">
                    Vedi su tecnofra.it <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>

              {/* style toggle */}
              <div className="mb-3">
                <Label className="text-xs">Stile immagine</Label>
                <div className="grid grid-cols-3 gap-2 mt-1">
                  <button
                    type="button"
                    onClick={() => setStyle("editorial")}
                    className={`text-xs py-2 px-3 border-2 rounded-sm font-semibold transition text-left ${style === "editorial" ? "border-primary bg-primary/10" : "border-ink/15 hover:border-ink/40"}`}
                  >
                    Editoriale<br /><span className="text-[10px] font-normal opacity-70">stile FB Tecnofra</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStyle("clean")}
                    className={`text-xs py-2 px-3 border-2 rounded-sm font-semibold transition text-left ${style === "clean" ? "border-primary bg-primary/10" : "border-ink/15 hover:border-ink/40"}`}
                  >
                    Pulito<br /><span className="text-[10px] font-normal opacity-70">bianco + strisce</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStyle("scene")}
                    className={`text-xs py-2 px-3 border-2 rounded-sm font-semibold transition text-left ${style === "scene" ? "border-primary bg-primary/10" : "border-ink/15 hover:border-ink/40"}`}
                  >
                    Ambientato<br /><span className="text-[10px] font-normal opacity-70">sfondo AI</span>
                  </button>
                </div>
              </div>

              {style === "editorial" && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mb-3 p-3 bg-ink/[0.03] border border-ink/10 rounded-sm">
                  <div className="md:col-span-2">
                    <Label className="text-xs">Headline (maiuscolo, max 3 righe)</Label>
                    <Input value={headline} onChange={(e) => setHeadline(e.target.value.toUpperCase())} />
                  </div>
                  <div>
                    <Label className="text-xs">Parola accent (turchese)</Label>
                    <Input value={headlineAccent} onChange={(e) => setHeadlineAccent(e.target.value.toUpperCase())} />
                  </div>
                  <div>
                    <Label className="text-xs">Sottotitolo italico</Label>
                    <Input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} />
                  </div>
                  <div className="md:col-span-2">
                    <Label className="text-xs">CTA barra inferiore</Label>
                    <Input value={ctaText} onChange={(e) => setCtaText(e.target.value.toUpperCase())} />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs">Tono</Label>
                  <Input value={tone} onChange={(e) => setTone(e.target.value)} />
                </div>
                <div>
                  <Label className="text-xs">Indicazioni extra (opzionale)</Label>
                  <Input value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="es. promozione fine stagione" />
                </div>
              </div>
              <div className="flex flex-wrap gap-2 mt-4">
                <Button onClick={() => generate("all")} disabled={!!generating} className="gap-2">
                  {generating === "all" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  Genera tutto
                </Button>
                <Button variant="outline" onClick={() => generate("caption")} disabled={!!generating} className="gap-2">
                  {generating === "caption" ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                  Solo testo
                </Button>
                <Button variant="outline" onClick={() => generate("image")} disabled={!!generating} className="gap-2">
                  {generating === "image" ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
                  Solo immagine
                </Button>
                <Button variant="secondary" onClick={recompose} disabled={!!generating || !selected} className="gap-2">
                  <RefreshCw className="w-4 h-4" /> Ricomponi
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* image preview */}
              <div className="border-2 border-ink/15 rounded-sm bg-paper p-3">
                <div className="text-xs font-mono uppercase tracking-wider text-muted-foreground mb-2">Anteprima 1:1</div>
                <div className="aspect-square bg-black rounded-sm overflow-hidden grid place-items-center">
                  {imageDataUrl ? (
                    <img src={imageDataUrl} alt="post" className="w-full h-full object-cover" />
                  ) : (
                    <div className="text-white/40 text-xs">Nessuna immagine generata</div>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 mt-2">
                  <Button size="sm" variant="outline" className="gap-2" onClick={downloadImage} disabled={!imageDataUrl}>
                    <Download className="w-4 h-4" /> PNG
                  </Button>
                  <Button size="sm" variant="outline" className="gap-2" onClick={addToCarousel} disabled={!imageDataUrl}>
                    <Plus className="w-4 h-4" /> Carosello
                  </Button>
                </div>
              </div>

              {/* caption */}
              <div className="border-2 border-ink/15 rounded-sm bg-paper p-3 flex flex-col">
                <div className="text-xs font-mono uppercase tracking-wider text-muted-foreground mb-2">Caption</div>
                <Textarea
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  className="flex-1 min-h-[160px] text-sm"
                  placeholder="Caption…"
                />
                <div className="text-xs font-mono uppercase tracking-wider text-muted-foreground mt-3 mb-1">Hashtag ({hashtags.length})</div>
                <div className="flex flex-wrap gap-1 max-h-[120px] overflow-y-auto">
                  {hashtags.map((h, i) => (
                    <span key={i} className="text-[11px] bg-primary/10 text-primary px-2 py-0.5 rounded-sm font-mono">
                      #{h}
                      <button onClick={() => setHashtags((hs) => hs.filter((_, j) => j !== i))} className="ml-1 opacity-60 hover:opacity-100">×</button>
                    </span>
                  ))}
                  {hashtags.length === 0 && <span className="text-xs text-muted-foreground">Nessun hashtag</span>}
                </div>
                <Button size="sm" variant="outline" className="mt-3 gap-2" onClick={copyAll} disabled={!fullCaption}>
                  <Copy className="w-4 h-4" /> Copia caption + hashtag
                </Button>
              </div>
            </div>

            {/* CAROSELLO */}
            {carousel.length > 0 && (
              <div className="border-2 border-primary/40 rounded-sm bg-primary/5 p-3">
                <div className="flex items-center justify-between mb-2">
                  <div className="text-xs font-mono uppercase tracking-wider text-primary font-semibold">Carosello · {carousel.length} slide</div>
                  <Button size="sm" variant="ghost" onClick={() => setCarousel([])}>Svuota</Button>
                </div>
                <div className="flex gap-2 overflow-x-auto pb-2">
                  {carousel.map((s, i) => (
                    <div key={s.id} className="relative shrink-0 w-24 h-24 border-2 border-ink/20 rounded-sm overflow-hidden">
                      <img src={s.dataUrl} alt={s.productName} className="w-full h-full object-cover" />
                      <div className="absolute top-0 left-0 bg-black/70 text-white text-[10px] px-1">{i + 1}</div>
                      <button onClick={() => removeFromCarousel(s.id)} className="absolute top-0 right-0 bg-destructive text-white p-0.5">
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* PUBBLICA */}
            <div className="border-2 border-ink/15 rounded-sm bg-paper p-4">
              <div className="text-xs font-mono uppercase tracking-wider text-muted-foreground mb-2">Pubblica</div>
              <div className="mb-3">
                <Label className="text-xs">Link CTA (cliccabile su Facebook, testo su Instagram)</Label>
                <Input
                  value={ctaLink}
                  onChange={(e) => setCtaLink(e.target.value)}
                  placeholder="https://tecnofra.it/prodotto/..."
                />
                <p className="text-[10px] text-muted-foreground mt-1">
                  Verrà aggiunto in fondo alla caption come "👉 Scopri di più: …". Lascia vuoto per non includerlo.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 mb-3">
                <button
                  type="button"
                  onClick={() => setTargets((t) => ({ ...t, fb: !t.fb }))}
                  className={`flex items-center gap-2 text-xs py-2 px-3 border-2 rounded-sm font-semibold transition ${targets.fb ? "border-[#1877F2] bg-[#1877F2]/10 text-[#1877F2]" : "border-ink/15 text-muted-foreground"}`}
                >
                  <Facebook className="w-4 h-4" /> Facebook
                </button>
                <button
                  type="button"
                  onClick={() => setTargets((t) => ({ ...t, ig: !t.ig }))}
                  className={`flex items-center gap-2 text-xs py-2 px-3 border-2 rounded-sm font-semibold transition ${targets.ig ? "border-[#E4405F] bg-[#E4405F]/10 text-[#E4405F]" : "border-ink/15 text-muted-foreground"}`}
                >
                  <Instagram className="w-4 h-4" /> Instagram
                </button>
              </div>
              <Button onClick={publish} disabled={publishing} className="gap-2 w-full">
                {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                Pubblica {carousel.length > 1 ? `carosello (${carousel.length} slide)` : "post"}
              </Button>
              <p className="text-[11px] text-muted-foreground mt-2">
                Richiede i secret <code>META_PAGE_ID</code>, <code>META_PAGE_ACCESS_TOKEN</code>, <code>META_IG_BUSINESS_ID</code>. Senza, vedrai un errore esplicito.
              </p>
            </div>
          </>
        )}
      </div>

      {/* STORICO — full width */}
      <div className="lg:col-span-2 border-2 border-ink/15 rounded-sm bg-paper p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-bold tracking-wide uppercase">Storico pubblicazioni</h3>
          <Button size="sm" variant="outline" onClick={loadHistory} disabled={historyLoading} className="gap-2">
            {historyLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
            Aggiorna
          </Button>
        </div>
        {history.length === 0 && !historyLoading && (
          <p className="text-xs text-muted-foreground">Nessuna pubblicazione registrata.</p>
        )}
        <div className="space-y-2 max-h-96 overflow-auto">
          {history.map((h) => {
            const hasUrls = Array.isArray(h.meta?.urls) && h.meta.urls.length > 0;
            const failedChannels: string[] = h.meta?.errors ? Object.keys(h.meta.errors) : [];
            const isError = h.status === "error";
            return (
              <div key={h.id} className={`border rounded-sm p-3 text-xs ${isError ? "border-destructive/40 bg-destructive/5" : "border-ink/15"}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className={`px-1.5 py-0.5 rounded-sm font-bold uppercase text-[10px] ${isError ? "bg-destructive text-destructive-foreground" : "bg-emerald-600 text-white"}`}>
                        {isError ? "Errore" : "OK"}
                      </span>
                      <span className="text-muted-foreground text-[11px]">{new Date(h.created_at).toLocaleString("it-IT")}</span>
                      <span className="text-muted-foreground text-[11px]">· {h.channel}</span>
                      {failedChannels.length > 0 && (
                        <span className="text-destructive text-[11px]">· falliti: {failedChannels.join(", ")}</span>
                      )}
                    </div>
                    <div className="font-semibold truncate">{h.title}</div>
                    <div className="text-muted-foreground line-clamp-2 mt-0.5">{h.detail}</div>
                  </div>
                  {hasUrls && (
                    <div className="flex flex-col gap-1 shrink-0">
                      {failedChannels.includes("facebook") && (
                        <Button size="sm" variant="outline" disabled={republishingId === h.id} onClick={() => republish(h, "facebook")} className="gap-1 h-7 text-[11px]">
                          {republishingId === h.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Facebook className="w-3 h-3" />}
                          Ripubblica FB
                        </Button>
                      )}
                      {failedChannels.includes("instagram") && (
                        <Button size="sm" variant="outline" disabled={republishingId === h.id} onClick={() => republish(h, "instagram")} className="gap-1 h-7 text-[11px]">
                          {republishingId === h.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Instagram className="w-3 h-3" />}
                          Ripubblica IG
                        </Button>
                      )}
                      {failedChannels.length === 0 && isError && (
                        <Button size="sm" variant="outline" disabled={republishingId === h.id} onClick={() => republish(h)} className="gap-1 h-7 text-[11px]">
                          {republishingId === h.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                          Riprova
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
