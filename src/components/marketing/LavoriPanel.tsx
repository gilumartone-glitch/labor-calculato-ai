import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import {
  Loader2, Plus, Star, Trash2, ArrowLeft, ArrowRight, ImagePlus, Globe, Share2, Sparkles, Send,
  Facebook, Instagram, ExternalLink, Search, Pencil, Image as ImageIcon, Download,
} from "lucide-react";
import { ImportaGalleriaDialog } from "./ImportaGalleriaDialog";
import { CampoSuggerito } from "./CampoSuggerito";
import { toast } from "sonner";
import {
  CATEGORIE_LAVORI, LAVORI_BUCKET, LAVORI_PAGINA_SITO, type FotoLavoro, type Lavoro,
  captionCompleta, componiSlide, contestoPerCaption, lavoroVuoto, preparaFoto, slugUnico, sposta,
  annoFoto, anniLavoro, chiaveSpettacolo, coloreCategoria, etichettaAnni, unisciLavori, valoriUsati,
} from "@/lib/marketing/lavori";

// La tabella non è ancora nei tipi generati: accesso non tipizzato.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => (supabase as unknown as { from: (t: string) => any }).from("marketing_lavori");
const messaggio = (e: unknown, riserva: string) => (e instanceof Error && e.message) || (typeof e === "object" && e && "message" in e && String((e as { message: unknown }).message)) || riserva;
// Il bucket è privato: nel Lab le foto si vedono con indirizzi firmati (validi un'ora).
const DURATA_FIRMA = 60 * 60;

type Bozza = Omit<Lavoro, "id" | "slug" | "created_at" | "updated_at"> & { id?: string; slug?: string };

type PublishResponse = { ok?: boolean; error?: string; action?: string; urls?: string[]; errors?: Record<string, { error?: string; action?: string }> };
type InvokeErrorWithContext = Error & { context?: { json?: () => Promise<PublishResponse> } };

const erroriPubblicazione = (r: PublishResponse | null | undefined) => {
  const canali = r?.errors
    ? Object.entries(r.errors).map(([c, e]) => `${c}: ${e.error}${e.action ? `\n${e.action}` : ""}`).join("\n\n")
    : "";
  return canali || (r?.action ? `${r.error}\n${r.action}` : r?.error) || "Errore pubblicazione";
};

export const LavoriPanel = () => {
  const [lavori, setLavori] = useState<Lavoro[]>([]);
  const [caricamento, setCaricamento] = useState(true);
  const [errore, setErrore] = useState("");
  const [filtro, setFiltro] = useState("");
  const [aperto, setAperto] = useState(false);
  const [bozza, setBozza] = useState<Bozza>(lavoroVuoto());
  const [salvando, setSalvando] = useState(false);
  const [caricandoFoto, setCaricandoFoto] = useState(0);
  const [nuoveFoto, setNuoveFoto] = useState<string[]>([]); // percorsi caricati in questa modifica
  const [fotoTolte, setFotoTolte] = useState<string[]>([]); // percorsi da eliminare al salvataggio
  const [hashtagTesto, setHashtagTesto] = useState("");
  const [generando, setGenerando] = useState(false);
  const [pubblicando, setPubblicando] = useState(false);
  const [canali, setCanali] = useState({ fb: true, ig: true });
  const [slideScelte, setSlideScelte] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const [importa, setImporta] = useState(false);
  const [firme, setFirme] = useState<Record<string, string>>({});
  const firmeRef = useRef<Record<string, string>>({});

  /** Chiede gli indirizzi firmati delle foto che non li hanno ancora. */
  const firma = async (percorsi: string[]) => {
    const mancanti = [...new Set(percorsi.filter((p) => p && !firmeRef.current[p]))];
    if (!mancanti.length) return firmeRef.current;
    const { data } = await supabase.storage.from(LAVORI_BUCKET).createSignedUrls(mancanti, DURATA_FIRMA);
    const nuove = { ...firmeRef.current };
    (data || []).forEach((d) => { if (d.path && d.signedUrl) nuove[d.path] = d.signedUrl; });
    firmeRef.current = nuove;
    setFirme(nuove);
    return nuove;
  };
  const src = (path: string) => firme[path] || "";

  const carica = async () => {
    setCaricamento(true);
    setErrore("");
    const { data, error } = await db().select("*").order("created_at", { ascending: false });
    if (error) {
      setErrore(
        /relation|does not exist|schema cache/i.test(error.message)
          ? "La tabella dei lavori non è ancora stata creata nel database: va applicata la migrazione «marketing_lavori_svolti»."
          : error.message,
      );
      setLavori([]);
    } else {
      const lista = (data || []) as Lavoro[];
      setLavori(lista);
      await firma(lista.map((l) => l.foto?.[0]?.thumb || l.foto?.[0]?.path).filter(Boolean) as string[]);
    }
    setCaricamento(false);
  };

  useEffect(() => { carica(); }, []);

  // Lavori con lo stesso nome di spettacolo (da unire in uno solo).
  const doppioni = useMemo(() => {
    const gruppi = new Map<string, Lavoro[]>();
    lavori.forEach((l) => { const k = chiaveSpettacolo(l.spettacolo); gruppi.set(k, [...(gruppi.get(k) || []), l]); });
    return [...gruppi.values()].filter((g) => g.length > 1);
  }, [lavori]);
  const suggerimenti = useMemo(() => ({
    spettacolo: valoriUsati(lavori, "spettacolo"),
    luogo: valoriUsati(lavori, "luogo"),
    committente: valoriUsati(lavori, "committente"),
  }), [lavori]);

  /** Unisce nel primo lavoro (quello in evidenza o il più vecchio) gli altri dello stesso spettacolo e li elimina. */
  const unisciGruppo = async (gruppo: Lavoro[], baseScelta?: Lavoro): Promise<Lavoro> => {
    const ordinati = baseScelta
      ? [baseScelta, ...gruppo.filter((l) => l.id !== baseScelta.id)]
      : [...gruppo].sort((a, b) => Number(b.in_evidenza) - Number(a.in_evidenza) || a.created_at.localeCompare(b.created_at));
    const [base, ...altri] = ordinati;
    const u = unisciLavori(base, altri);
    const { data, error } = await db().update({
      lavorazioni: u.lavorazioni, descrizione: u.descrizione, committente: u.committente, luogo: u.luogo, caption: u.caption,
      anno: u.anno, foto: u.foto, pubblicato: u.pubblicato, in_evidenza: u.in_evidenza, ordine: u.ordine, hashtags: u.hashtags,
    }).eq("id", base.id).select("*").single();
    if (error) throw error;
    // solo i lavori già salvati vanno eliminati (una bozza nuova non è nel database)
    const ids = altri.map((l) => l.id).filter((id) => lavori.some((x) => x.id === id));
    if (ids.length) {
      const { error: e2 } = await db().delete().in("id", ids);
      if (e2) throw e2;
    }
    const unito = data as Lavoro;
    setLavori((ls) => [unito, ...ls.filter((l) => l.id !== unito.id && !ids.includes(l.id))]);
    return unito;
  };

  const [unendo, setUnendo] = useState<"no" | "conferma" | "in corso">("no");
  const unisciDoppioni = async () => {
    if (unendo === "no") { setUnendo("conferma"); return; }
    setUnendo("in corso");
    try {
      for (const g of doppioni) await unisciGruppo(g);
      toast.success("Lavori uniti");
    } catch (e: unknown) {
      toast.error(messaggio(e, "Unione non riuscita"));
    } finally {
      setUnendo("no");
    }
  };

  const elenco = useMemo(() => {
    const q = filtro.trim().toLowerCase();
    if (!q) return lavori;
    return lavori.filter((l) => [l.spettacolo, l.lavorazioni, l.committente, l.luogo, l.categoria].join(" ").toLowerCase().includes(q));
  }, [lavori, filtro]);

  const apri = (l?: Lavoro) => {
    const b: Bozza = l ? { ...l, foto: [...(l.foto || [])], hashtags: [...(l.hashtags || [])] } : lavoroVuoto();
    // ambito con un nome non più in elenco (es. «Musei e mostre» → «Musei & Arte»): si mostra quello attuale
    if (b.categoria === "Musei e mostre") b.categoria = "Musei & Arte";
    else if (!(CATEGORIE_LAVORI as readonly string[]).includes(b.categoria)) b.categoria = "Altro";
    setBozza(b);
    setHashtagTesto((b.hashtags || []).map((h) => `#${h}`).join(" "));
    setSlideScelte((b.foto || []).slice(0, 10).map((f) => f.path));
    setNuoveFoto([]);
    setFotoTolte([]);
    setAperto(true);
    firma((b.foto || []).map((f) => f.thumb || f.path));
  };

  const chiudi = async (salvato: boolean) => {
    // Foto caricate ma il lavoro non è stato salvato: si tolgono dallo spazio di archiviazione.
    if (!salvato && nuoveFoto.length) {
      const percorsi = nuoveFoto.flatMap((p) => [p, p.replace(/\.jpg$/, "-mini.jpg")]);
      await supabase.storage.from(LAVORI_BUCKET).remove(percorsi).catch(() => null);
    }
    setAperto(false);
  };

  const set = <K extends keyof Bozza>(k: K, v: Bozza[K]) => setBozza((b) => ({ ...b, [k]: v }));

  const aggiungiFoto = async (files: FileList | File[] | null) => {
    const lista = Array.from(files || []).filter((f) => f.type.startsWith("image/"));
    if (!lista.length) return;
    const cartella = bozza.id || crypto.randomUUID();
    if (!bozza.id) setBozza((b) => ({ ...b, id: b.id || cartella }));
    setCaricandoFoto((n) => n + lista.length);
    for (const file of lista) {
      try {
        const { grande, mini, w, h } = await preparaFoto(file);
        const nome = crypto.randomUUID();
        const path = `${cartella}/${nome}.jpg`;
        const thumb = `${cartella}/${nome}-mini.jpg`;
        const up1 = await supabase.storage.from(LAVORI_BUCKET).upload(path, grande, { contentType: "image/jpeg", cacheControl: "31536000" });
        if (up1.error) throw up1.error;
        const up2 = await supabase.storage.from(LAVORI_BUCKET).upload(thumb, mini, { contentType: "image/jpeg", cacheControl: "31536000" });
        if (up2.error) throw up2.error;
        const foto: FotoLavoro = { path, thumb, w, h, alt: "" };
        await firma([thumb]);
        setNuoveFoto((n) => [...n, path]);
        setBozza((b) => ({ ...b, foto: [...b.foto, foto] }));
        setSlideScelte((s) => (s.length < 10 ? [...s, path] : s));
      } catch (e: unknown) {
        toast.error(`${file.name}: ${messaggio(e, "caricamento non riuscito")}`);
      } finally {
        setCaricandoFoto((n) => n - 1);
      }
    }
  };

  const togliFoto = (i: number) => {
    const f = bozza.foto[i];
    setBozza((b) => ({ ...b, foto: b.foto.filter((_, k) => k !== i) }));
    setSlideScelte((s) => s.filter((p) => p !== f.path));
    if (nuoveFoto.includes(f.path)) {
      supabase.storage.from(LAVORI_BUCKET).remove([f.path, f.thumb]).catch(() => null);
      setNuoveFoto((n) => n.filter((p) => p !== f.path));
    } else setFotoTolte((t) => [...t, f.path, f.thumb]);
  };

  const hashtagDaTesto = (t: string) =>
    t.split(/[\s,]+/).map((h) => h.replace(/^#+/, "").trim().toLowerCase()).filter(Boolean);

  const salva = async (): Promise<Lavoro | null> => {
    if (!bozza.spettacolo.trim()) { toast.error("Inserisci il nome dello spettacolo"); return null; }
    if (bozza.pubblicato && !bozza.foto.length) { toast.error("Per pubblicarlo sul sito serve almeno una foto"); return null; }
    setSalvando(true);
    try {
      const { data: u } = await supabase.auth.getUser();
      const esistente = lavori.find((l) => l.id === bozza.id);
      const gemello = lavori.find((l) => l.id !== bozza.id && chiaveSpettacolo(l.spettacolo) === chiaveSpettacolo(bozza.spettacolo));
      if (gemello && confirm(`Esiste già «${gemello.spettacolo}» con ${gemello.foto.length} foto. Aggiungo queste foto a quel lavoro? Se l'anno è diverso restano divise per anno.`)) {
        const questo = { ...bozza, anno: bozza.anno ? Number(bozza.anno) : null, hashtags: hashtagDaTesto(hashtagTesto), id: bozza.id || "", created_at: esistente?.created_at || new Date().toISOString() } as Lavoro;
        // si tiene il lavoro già esistente (indirizzo sul sito invariato) e ci si aggiungono le foto di questo
        const unito = await unisciGruppo([gemello, questo], gemello);
        if (fotoTolte.length) await supabase.storage.from(LAVORI_BUCKET).remove(fotoTolte).catch(() => null);
        setNuoveFoto([]);
        setFotoTolte([]);
        setBozza({ ...unito });
        toast.success(`Foto aggiunte a «${unito.spettacolo}»`);
        return unito;
      }
      const slug = esistente?.slug || slugUnico(bozza.spettacolo, lavori.map((l) => l.slug));
      const riga = {
        spettacolo: bozza.spettacolo.trim(),
        lavorazioni: bozza.lavorazioni.trim(),
        descrizione: bozza.descrizione.trim(),
        committente: bozza.committente.trim(),
        mostra_committente: bozza.mostra_committente,
        luogo: bozza.luogo.trim(),
        anno: bozza.anno ? Number(bozza.anno) : null,
        categoria: bozza.categoria,
        foto: bozza.foto,
        pubblicato: bozza.pubblicato,
        in_evidenza: bozza.in_evidenza,
        ordine: bozza.ordine || 0,
        caption: bozza.caption,
        hashtags: hashtagDaTesto(hashtagTesto),
      };
      const { data, error } = esistente
        ? await db().update(riga).eq("id", esistente.id).select("*").single()
        : await db().insert({ ...riga, id: bozza.id || crypto.randomUUID(), slug, created_by: u.user?.id ?? null }).select("*").single();
      if (error) throw error;
      if (fotoTolte.length) await supabase.storage.from(LAVORI_BUCKET).remove(fotoTolte).catch(() => null);
      setNuoveFoto([]);
      setFotoTolte([]);
      const salvato = data as Lavoro;
      setBozza({ ...salvato });
      setLavori((ls) => [salvato, ...ls.filter((l) => l.id !== salvato.id)]);
      toast.success(salvato.pubblicato ? "Salvato e visibile sul sito" : "Salvato");
      return salvato;
    } catch (e: unknown) {
      toast.error(messaggio(e, "Errore salvataggio"));
      return null;
    } finally {
      setSalvando(false);
    }
  };

  const elimina = async (l: Lavoro) => {
    if (!confirm(`Eliminare definitivamente «${l.spettacolo}» e le sue ${l.foto.length} foto? Sparirà anche dal sito.`)) return;
    const { error } = await db().delete().eq("id", l.id);
    if (error) return toast.error(error.message);
    const percorsi = (l.foto || []).flatMap((f) => [f.path, f.thumb]);
    if (percorsi.length) await supabase.storage.from(LAVORI_BUCKET).remove(percorsi).catch(() => null);
    setLavori((ls) => ls.filter((x) => x.id !== l.id));
    setAperto(false);
    toast.success("Lavoro eliminato");
  };

  const generaDidascalia = async () => {
    if (!bozza.spettacolo.trim()) return toast.error("Inserisci prima il nome dello spettacolo");
    setGenerando(true);
    try {
      const { data, error } = await supabase.functions.invoke("social-generate", {
        body: {
          product: {
            name: bozza.spettacolo,
            short_description: bozza.lavorazioni,
            description: contestoPerCaption(bozza),
            categories: [bozza.categoria].filter(Boolean),
          },
          mode: "caption",
          tone: "professionale, italiano, orgoglioso del lavoro fatto, mai autocelebrativo",
          extraPrompt:
            "NON è un prodotto in vendita: è un lavoro già realizzato da Tecnofra (portfolio). Racconta in modo concreto cosa abbiamo fatto per lo spettacolo, con quali materiali e lavorazioni. "
            + (bozza.committente
              ? `Il lavoro ci è stato commissionato da ${bozza.committente}: ringrazialo per la fiducia${bozza.mostra_committente ? "" : " senza nominarlo (scrivi 'i nostri partner')"}. `
              : "")
            + "Niente prezzi, niente promozioni. Chiudi invitando a guardare tutte le foto sul sito.",
        },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setBozza((b) => ({ ...b, caption: data.caption || "" }));
      if (Array.isArray(data.hashtags) && data.hashtags.length) setHashtagTesto(data.hashtags.map((h: string) => `#${h}`).join(" "));
      toast.success("Didascalia generata: controllala prima di pubblicare");
    } catch (e: unknown) {
      toast.error(messaggio(e, "Errore generazione"));
    } finally {
      setGenerando(false);
    }
  };

  const linkGalleria = (slug?: string) => (slug ? `${LAVORI_PAGINA_SITO}#lavoro-${slug}` : LAVORI_PAGINA_SITO);

  const pubblicaSocial = async () => {
    if (!bozza.caption.trim()) return toast.error("Scrivi o genera la didascalia");
    const foto = bozza.foto.filter((f) => slideScelte.includes(f.path)).slice(0, 10);
    if (!foto.length) return toast.error("Scegli almeno una foto per il post");
    if (!canali.fb && !canali.ig) return toast.error("Scegli almeno un canale");
    const salvato = await salva();
    if (!salvato) return;
    setPubblicando(true);
    const targets = [canali.fb && "facebook", canali.ig && "instagram"].filter(Boolean) as string[];
    const testo = captionCompleta(salvato.caption, salvato.pubblicato ? linkGalleria(salvato.slug) : "", salvato.hashtags);
    const registra = async (status: "success" | "error", detail: string, meta: Record<string, unknown> = {}) => {
      try {
        const { data: u } = await supabase.auth.getUser();
        if (!u.user) return;
        await supabase.from("marketing_activity_log").insert({
          created_by: u.user.id, type: "social", channel: targets.join("+"),
          title: `Lavoro: ${salvato.spettacolo}`, detail, status, recipients_count: 0,
          meta: { targets, slides: foto.length, lavoroId: salvato.id, ...meta },
        } as never);
      } catch { /* il registro non deve bloccare */ }
    };
    try {
      const slides: string[] = [];
      for (let i = 0; i < foto.length; i++) {
        const firmate = await firma([foto[i].path]);
        slides.push(await componiSlide(firmate[foto[i].path], {
          conMarchio: i === 0,
          titolo: salvato.spettacolo,
          sottotitolo: salvato.lavorazioni,
        }));
      }
      const { data, error } = await supabase.functions.invoke("social-publish", { body: { slides, caption: testo, targets } });
      if (error) {
        const e = error as InvokeErrorWithContext;
        const corpo = await e.context?.json?.().catch(() => null);
        throw new Error(erroriPubblicazione(corpo) || e.message);
      }
      const r = data as PublishResponse | null;
      if (r?.ok === false || r?.error) throw new Error(erroriPubblicazione(r));
      const falliti = r?.errors ? Object.keys(r.errors) : [];
      if (falliti.length) toast.warning(`Pubblicato solo in parte. Errore su: ${falliti.join(", ")}`);
      else toast.success("Pubblicato sui social!");
      await registra(falliti.length ? "error" : "success", testo.slice(0, 280), { urls: r?.urls, errors: r?.errors });
      const quando = new Date().toISOString();
      await db().update({ social_pubblicato_at: quando }).eq("id", salvato.id);
      setBozza((b) => ({ ...b, social_pubblicato_at: quando }));
      setLavori((ls) => ls.map((l) => (l.id === salvato.id ? { ...l, social_pubblicato_at: quando } : l)));
    } catch (e: unknown) {
      const m = messaggio(e, "Errore pubblicazione");
      toast.error(m);
      await registra("error", m);
    } finally {
      setPubblicando(false);
    }
  };

  const fotoSlide = bozza.foto.filter((f) => slideScelte.includes(f.path));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold leading-tight">Lavori svolti</h2>
          <p className="text-xs text-muted-foreground">
            Ogni lavoro pubblicato compare nella galleria del sito{" "}
            <a href={LAVORI_PAGINA_SITO} target="_blank" rel="noreferrer" className="text-primary hover:underline inline-flex items-center gap-1">
              «In Scena» <ExternalLink className="w-3 h-3" />
            </a>{" "}e si può pubblicare anche su Facebook e Instagram.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="Cerca spettacolo, committente…" className="pl-8 w-64" />
          </div>
          <Button variant="outline" onClick={() => setImporta(true)} className="gap-2" title="Importa le foto della vecchia galleria «In Scena» del sito">
            <Download className="w-4 h-4" /> Importa dal sito
          </Button>
          <Button onClick={() => apri()} className="gap-2"><Plus className="w-4 h-4" /> Nuovo lavoro</Button>
        </div>
      </div>

      {importa && (
        <ImportaGalleriaDialog
          open={importa}
          onOpenChange={setImporta}
          esistenti={lavori}
          onImportati={(nuovi) => {
            setLavori((ls) => [...nuovi, ...ls]);
            firma(nuovi.map((l) => l.foto?.[0]?.thumb || "").filter(Boolean));
          }}
        />
      )}

      {errore && <div className="rounded-sm border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{errore}</div>}
      {doppioni.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-sm border-2 border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          <span>
            Ci sono lavori con lo stesso nome:{" "}
            {doppioni.map((g) => <b key={g[0].id} className="mr-1">«{g[0].spettacolo}» ({g.length})</b>)}
          </span>
          <span className="flex items-center gap-2">
            {unendo === "conferma" && <span className="text-xs text-muted-foreground">Le foto finiscono in un solo lavoro, divise per anno.</span>}
            {unendo === "conferma" && <Button size="sm" variant="ghost" onClick={() => setUnendo("no")}>Annulla</Button>}
            <Button size="sm" variant={unendo === "conferma" ? "default" : "outline"} onClick={unisciDoppioni} disabled={unendo === "in corso"}>
              {unendo === "in corso" ? <Loader2 className="w-4 h-4 animate-spin" /> : unendo === "conferma" ? "Conferma unione" : "Unisci"}
            </Button>
          </span>
        </div>
      )}

      {caricamento ? (
        <div className="grid place-items-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
      ) : elenco.length === 0 && !errore ? (
        <button onClick={() => apri()} className="w-full border-2 border-dashed border-ink/20 rounded-sm p-12 text-center text-muted-foreground hover:border-primary hover:text-primary transition">
          <ImagePlus className="w-8 h-8 mx-auto mb-2" />
          Nessun lavoro ancora. Aggiungi il primo: foto, spettacolo, cosa avete realizzato.
        </button>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
          {elenco.map((l) => {
            const cop = l.foto?.[0];
            return (
              <button key={l.id} onClick={() => apri(l)} className="group text-left border-2 border-ink/15 rounded-sm overflow-hidden bg-paper hover:border-primary transition">
                <div className="relative aspect-[4/3] bg-muted overflow-hidden">
                  {cop ? (
                    <img src={src(cop.thumb || cop.path) || undefined} alt={l.spettacolo} loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                  ) : (
                    <div className="w-full h-full grid place-items-center text-muted-foreground"><ImageIcon className="w-6 h-6" /></div>
                  )}
                  <div className="absolute top-1.5 left-1.5 flex gap-1">
                    {l.categoria && <span className="text-white text-[10px] font-bold px-1.5 py-0.5 rounded-sm" style={{ background: coloreCategoria(l.categoria) }}>{l.categoria}</span>}
                    {l.in_evidenza && <span className="bg-amber-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-sm inline-flex items-center gap-0.5"><Star className="w-3 h-3" /> Evidenza</span>}
                  </div>
                  <div className="absolute bottom-1.5 right-1.5 bg-black/70 text-white text-[10px] px-1.5 py-0.5 rounded-sm">{l.foto?.length || 0} foto</div>
                </div>
                <div className="p-2.5">
                  <div className="font-semibold text-sm leading-tight line-clamp-1">{l.spettacolo}</div>
                  <div className="text-[11px] text-muted-foreground line-clamp-1">{[l.luogo, etichettaAnni(anniLavoro(l))].filter(Boolean).join(" · ") || "—"}</div>
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-sm font-semibold inline-flex items-center gap-1 ${l.pubblicato ? "bg-emerald-600 text-white" : "bg-ink/10 text-muted-foreground"}`}>
                      <Globe className="w-3 h-3" /> {l.pubblicato ? "Sul sito" : "Non sul sito"}
                    </span>
                    {l.social_pubblicato_at && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-sm font-semibold bg-primary/15 text-primary inline-flex items-center gap-1">
                        <Share2 className="w-3 h-3" /> Social
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      <Dialog open={aperto} onOpenChange={(o) => { if (!o) chiudi(false); }}>
        <DialogContent className="w-[96vw] max-w-6xl max-h-[92vh] overflow-y-auto overflow-x-hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Pencil className="w-4 h-4" /> {lavori.some((l) => l.id === bozza.id) ? bozza.spettacolo || "Lavoro" : "Nuovo lavoro"}
            </DialogTitle>
          </DialogHeader>

          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] gap-6 min-w-0">
            {/* DATI */}
            <div className="space-y-3 min-w-0">
              <div>
                <Label className="text-xs">Spettacolo / produzione *</Label>
                <CampoSuggerito value={bozza.spettacolo} onChange={(v) => set("spettacolo", v)} suggerimenti={suggerimenti.spettacolo} placeholder="es. L'amica geniale" autoFocus />
              </div>
              <div>
                <Label className="text-xs">Cosa abbiamo realizzato</Label>
                <Input value={bozza.lavorazioni} onChange={(e) => set("lavorazioni", e.target.value)} placeholder="es. Fondale stampato 14×8 m e quinte in velluto ignifugo" />
              </div>
              <div className="grid grid-cols-[1fr_auto] gap-3 items-end">
                <div>
                  <Label className="text-xs">Committente (l'azienda che ci ha affidato il lavoro)</Label>
                  <CampoSuggerito value={bozza.committente} onChange={(v) => set("committente", v)} suggerimenti={suggerimenti.committente} placeholder="es. Rai, Fremantle, Teatro San Carlo…" />
                </div>
                <label className="flex items-center gap-2 text-xs pb-2.5 whitespace-nowrap">
                  <Switch checked={bozza.mostra_committente} onCheckedChange={(v) => set("mostra_committente", v)} />
                  Mostra sul sito
                </label>
              </div>
              <div className="grid grid-cols-[1fr_110px_1fr] gap-3">
                <div>
                  <Label className="text-xs">Luogo / teatro / emittente</Label>
                  <CampoSuggerito value={bozza.luogo} onChange={(v) => set("luogo", v)} suggerimenti={suggerimenti.luogo} placeholder="es. Rai 1, Teatro Bellini" />
                </div>
                <div>
                  <Label className="text-xs">Anno</Label>
                  <Input type="number" value={bozza.anno ?? ""} onChange={(e) => set("anno", e.target.value ? Number(e.target.value) : null)} />
                </div>
                <div>
                  <Label className="text-xs">Ambito</Label>
                  <select value={bozza.categoria} onChange={(e) => set("categoria", e.target.value)} className="flex h-10 w-full rounded-sm border-2 border-ink/15 bg-background px-3 text-sm">
                    {CATEGORIE_LAVORI.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <Label className="text-xs">Racconto del lavoro (sul sito, facoltativo)</Label>
                <Textarea value={bozza.descrizione} onChange={(e) => set("descrizione", e.target.value)} rows={4} placeholder="Materiali, misure, tempi, difficoltà risolte…" />
              </div>

              <div className="border-2 border-ink/15 rounded-sm p-3 space-y-2 bg-paper">
                <div className="text-xs font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1.5"><Globe className="w-3.5 h-3.5" /> Sito tecnofra.it</div>
                <label className="flex items-center justify-between gap-3 text-sm">
                  <span>Pubblicato nella galleria «In Scena»</span>
                  <Switch checked={bozza.pubblicato} onCheckedChange={(v) => set("pubblicato", v)} />
                </label>
                <label className="flex items-center justify-between gap-3 text-sm">
                  <span>In evidenza (grande, in cima alla galleria)</span>
                  <Switch checked={bozza.in_evidenza} onCheckedChange={(v) => set("in_evidenza", v)} />
                </label>
                {bozza.pubblicato && bozza.slug && (
                  <a href={linkGalleria(bozza.slug)} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline inline-flex items-center gap-1">
                    Vedi sul sito <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </div>

            {/* FOTO */}
            <div className="space-y-2 min-w-0">
              <div className="flex items-center justify-between">
                <Label className="text-xs">Foto ({bozza.foto.length}) — la prima è la copertina</Label>
                <Button size="sm" variant="outline" className="gap-1.5" onClick={() => fileRef.current?.click()}>
                  <ImagePlus className="w-4 h-4" /> Aggiungi
                </Button>
                <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { aggiungiFoto(e.target.files); e.target.value = ""; }} />
              </div>
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); aggiungiFoto(e.dataTransfer.files); }}
                className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2 min-h-[140px] max-h-[340px] overflow-y-auto border-2 border-dashed border-ink/15 rounded-sm p-2"
              >
                {bozza.foto.map((f, i) => (
                  <div key={f.path} className={`relative group aspect-square min-w-0 rounded-sm overflow-hidden border-2 ${i === 0 ? "border-amber-500" : "border-transparent"}`}>
                    <img src={src(f.thumb || f.path) || undefined} alt="" className="absolute inset-0 w-full h-full object-cover" />
                    {i === 0 && <span className="absolute top-1 left-1 bg-amber-500 text-white text-[9px] font-bold px-1 rounded-sm">COPERTINA</span>}
                    <button
                      type="button"
                      title="Anno di questa foto (clic per cambiarlo)"
                      className={`absolute top-1 right-1 text-[9px] font-bold px-1 rounded-sm ${typeof f.anno === "number" ? "bg-primary text-white" : "bg-black/55 text-white"}`}
                      onClick={() => {
                        const v = prompt("Anno di questa foto (vuoto = anno del lavoro)", String(annoFoto(f, bozza) ?? ""));
                        if (v === null) return;
                        const n = v.trim() ? Number(v) : null;
                        if (n !== null && (!Number.isInteger(n) || n < 1900 || n > 2100)) return toast.error("Anno non valido");
                        set("foto", bozza.foto.map((x, k) => (k === i ? { ...x, anno: n } : x)));
                      }}
                    >
                      {annoFoto(f, bozza) ?? "anno?"}
                    </button>
                    <div className="absolute inset-x-0 bottom-0 flex justify-between bg-black/65 opacity-0 group-hover:opacity-100 transition">
                      <button title="Sposta a sinistra" className="p-1 text-white disabled:opacity-30" disabled={i === 0} onClick={() => set("foto", sposta(bozza.foto, i, i - 1))}><ArrowLeft className="w-3.5 h-3.5" /></button>
                      <button title="Usa come copertina" className="p-1 text-amber-300 disabled:opacity-30" disabled={i === 0} onClick={() => set("foto", sposta(bozza.foto, i, 0))}><Star className="w-3.5 h-3.5" /></button>
                      <button title="Togli" className="p-1 text-red-300" onClick={() => togliFoto(i)}><Trash2 className="w-3.5 h-3.5" /></button>
                      <button title="Sposta a destra" className="p-1 text-white disabled:opacity-30" disabled={i === bozza.foto.length - 1} onClick={() => set("foto", sposta(bozza.foto, i, i + 1))}><ArrowRight className="w-3.5 h-3.5" /></button>
                    </div>
                  </div>
                ))}
                {Array.from({ length: caricandoFoto }).map((_, i) => (
                  <div key={`c${i}`} className="aspect-square rounded-sm bg-muted grid place-items-center"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
                ))}
                {!bozza.foto.length && !caricandoFoto && (
                  <button onClick={() => fileRef.current?.click()} className="col-span-full text-xs text-muted-foreground py-8 hover:text-primary">
                    Trascina qui le foto o clicca per sceglierle
                  </button>
                )}
              </div>

              {/* SOCIAL */}
              <div className="border-2 border-ink/15 rounded-sm p-3 space-y-2 bg-paper">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1.5"><Share2 className="w-3.5 h-3.5" /> Social</div>
                  {bozza.social_pubblicato_at && (
                    <span className="text-[10px] text-primary">Pubblicato il {new Date(bozza.social_pubblicato_at).toLocaleDateString("it-IT")}</span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <Label className="text-xs">Didascalia</Label>
                  <Button size="sm" variant="outline" className="gap-1.5 h-7 text-xs" onClick={generaDidascalia} disabled={generando}>
                    {generando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />} Genera con AI
                  </Button>
                </div>
                <Textarea value={bozza.caption} onChange={(e) => set("caption", e.target.value)} rows={6} className="text-sm" placeholder="Didascalia del post…" />
                <div>
                  <Label className="text-xs">Hashtag</Label>
                  <Input value={hashtagTesto} onChange={(e) => setHashtagTesto(e.target.value)} placeholder="#teatro #scenografia #tecnofra" className="text-xs" />
                </div>
                {bozza.foto.length > 0 && (
                  <div>
                    <Label className="text-xs">Foto del post ({fotoSlide.length}/10) — la prima avrà il titolo</Label>
                    <div className="flex gap-1.5 overflow-x-auto pb-1 mt-1">
                      {bozza.foto.map((f) => {
                        const scelta = slideScelte.includes(f.path);
                        return (
                          <button
                            key={f.path}
                            onClick={() => setSlideScelte((s) => (scelta ? s.filter((p) => p !== f.path) : s.length >= 10 ? s : [...s, f.path]))}
                            className={`relative shrink-0 w-14 h-14 rounded-sm overflow-hidden border-2 ${scelta ? "border-primary" : "border-transparent opacity-40"}`}
                          >
                            <img src={src(f.thumb || f.path) || undefined} alt="" className="w-full h-full object-cover" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button type="button" onClick={() => setCanali((c) => ({ ...c, fb: !c.fb }))}
                    className={`flex items-center gap-1.5 text-xs py-1.5 px-2.5 border-2 rounded-sm font-semibold ${canali.fb ? "border-[#1877F2] bg-[#1877F2]/10 text-[#1877F2]" : "border-ink/15 text-muted-foreground"}`}>
                    <Facebook className="w-3.5 h-3.5" /> Facebook
                  </button>
                  <button type="button" onClick={() => setCanali((c) => ({ ...c, ig: !c.ig }))}
                    className={`flex items-center gap-1.5 text-xs py-1.5 px-2.5 border-2 rounded-sm font-semibold ${canali.ig ? "border-[#E4405F] bg-[#E4405F]/10 text-[#E4405F]" : "border-ink/15 text-muted-foreground"}`}>
                    <Instagram className="w-3.5 h-3.5" /> Instagram
                  </button>
                  <Button size="sm" onClick={pubblicaSocial} disabled={pubblicando || salvando} className="gap-1.5 ml-auto">
                    {pubblicando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Pubblica sui social
                  </Button>
                </div>
                <p className="text-[10px] text-muted-foreground">
                  Le foto vengono ritagliate in formato 4:5. {bozza.pubblicato ? "In fondo al post viene aggiunto il link alla galleria del sito." : "Pubblica il lavoro sul sito per aggiungere il link alla galleria."}
                </p>
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:justify-between">
            <div>
              {lavori.some((l) => l.id === bozza.id) && (
                <Button variant="ghost" className="text-destructive gap-1.5" onClick={() => elimina(lavori.find((l) => l.id === bozza.id)!)}>
                  <Trash2 className="w-4 h-4" /> Elimina
                </Button>
              )}
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => chiudi(false)}>Chiudi</Button>
              <Button onClick={async () => { if (await salva()) setAperto(false); }} disabled={salvando || caricandoFoto > 0} className="gap-1.5">
                {salvando && <Loader2 className="w-4 h-4 animate-spin" />} Salva
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
