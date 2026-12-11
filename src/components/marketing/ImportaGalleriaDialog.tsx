// Importazione una tantum della vecchia galleria «In Scena» di tecnofra.it nei Lavori svolti.
import { useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Download, Loader2, Check, AlertTriangle, FolderOpen } from "lucide-react";
import { toast } from "sonner";
import { LAVORI_BUCKET, type FotoLavoro, type Lavoro, preparaFoto, slugify, slugUnico } from "@/lib/marketing/lavori";
import { GALLERIA_ENVIRA, UPLOADS_SITO, tipoDaNome, type LavoroDaImportare } from "@/lib/marketing/lavoriImport";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => (supabase as unknown as { from: (t: string) => any }).from("marketing_lavori");

type Stato = { fatto: number; totale: number; voce: string };
type Esito = Record<string, "ok" | "errore">;

const erroreFunzione = async (e: unknown) => {
  const ctx = (e as { context?: Response }).context;
  if (ctx && typeof ctx.json === "function") {
    const j = await ctx.json().catch(() => null) as { error?: string } | null;
    if (j?.error) return j.error;
  }
  return e instanceof Error ? e.message : "download non riuscito";
};

/** Il file scelto dal computer con lo stesso nome, altrimenti lo scarica dal sito tramite la funzione. */
const scaricaFoto = async (percorso: string, locali: Map<string, File>): Promise<File> => {
  const nomeFile = percorso.split("/").pop() || "";
  const locale = locali.get(nomeFile.toLowerCase());
  if (locale) return new File([locale], nomeFile, { type: tipoDaNome(nomeFile) });
  const { data, error } = await supabase.functions.invoke("lavori-importa", { body: { url: UPLOADS_SITO + percorso } });
  if (error) throw new Error(await erroreFunzione(error));
  if (!(data instanceof Blob)) throw new Error("risposta inattesa");
  const nome = percorso.split("/").pop() || "foto";
  return new File([data], nome, { type: tipoDaNome(nome) });
};

export const ImportaGalleriaDialog = ({
  open, onOpenChange, esistenti, onImportati,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  esistenti: Lavoro[];
  onImportati: (nuovi: Lavoro[]) => void;
}) => {
  const giaPresenti = useMemo(() => new Set(esistenti.map((l) => slugify(l.spettacolo))), [esistenti]);
  const [scelti, setScelti] = useState<Set<string>>(
    () => new Set(GALLERIA_ENVIRA.filter((v) => !v.lavorazione).map((v) => v.spettacolo)),
  );
  const [pubblica, setPubblica] = useState(true);
  const [stato, setStato] = useState<Stato | null>(null);
  const [esito, setEsito] = useState<Esito>({});
  const [locali, setLocali] = useState<Map<string, File>>(new Map());
  const fileRef = useRef<HTMLInputElement>(null);
  const nomiAttesi = useMemo(() => new Set(GALLERIA_ENVIRA.flatMap((v) => v.foto.map((f) => (f.split("/").pop() || "").toLowerCase()))), []);
  const aggiungiLocali = (files: FileList | null) => {
    const n = new Map(locali);
    Array.from(files || []).forEach((f) => { if (nomiAttesi.has(f.name.toLowerCase())) n.set(f.name.toLowerCase(), f); });
    setLocali(n);
  };

  const daFare = GALLERIA_ENVIRA.filter((v) => scelti.has(v.spettacolo) && !giaPresenti.has(slugify(v.spettacolo)));
  const totaleFoto = daFare.reduce((n, v) => n + v.foto.length, 0);
  const inCorso = stato !== null;

  const alterna = (nome: string) =>
    setScelti((s) => { const n = new Set(s); if (n.has(nome)) n.delete(nome); else n.add(nome); return n; });

  const importaUno = async (v: LavoroDaImportare, ordine: number, slugUsati: string[], avanza: (voce: string) => void) => {
    const id = crypto.randomUUID();
    const foto: FotoLavoro[] = [];
    const caricati: string[] = [];
    try {
      for (const percorso of v.foto) {
        avanza(`${v.spettacolo} — ${percorso.split("/").pop()}`);
        const file = await scaricaFoto(percorso, locali);
        const { grande, mini, w, h } = await preparaFoto(file);
        const nome = crypto.randomUUID();
        const path = `${id}/${nome}.jpg`;
        const thumb = `${id}/${nome}-mini.jpg`;
        const up1 = await supabase.storage.from(LAVORI_BUCKET).upload(path, grande, { contentType: "image/jpeg", cacheControl: "31536000" });
        if (up1.error) throw up1.error;
        caricati.push(path);
        const up2 = await supabase.storage.from(LAVORI_BUCKET).upload(thumb, mini, { contentType: "image/jpeg", cacheControl: "31536000" });
        if (up2.error) throw up2.error;
        caricati.push(thumb);
        foto.push({ path, thumb, w, h, alt: v.spettacolo });
      }
      const { data: u } = await supabase.auth.getUser();
      const slug = slugUnico(v.spettacolo, slugUsati);
      const { data, error } = await db().insert({
        id, slug, spettacolo: v.spettacolo, lavorazioni: "", descrizione: "", committente: "", mostra_committente: true,
        luogo: "", anno: v.anno, categoria: v.categoria, foto, pubblicato: pubblica, in_evidenza: !!v.evidenza,
        ordine, caption: "", hashtags: [], created_by: u.user?.id ?? null,
      }).select("*").single();
      if (error) throw error;
      slugUsati.push(slug);
      return data as Lavoro;
    } catch (e) {
      if (caricati.length) await supabase.storage.from(LAVORI_BUCKET).remove(caricati).catch(() => null);
      throw e;
    }
  };

  const avvia = async () => {
    if (!daFare.length) return;
    const slugUsati = esistenti.map((l) => l.slug);
    const nuovi: Lavoro[] = [];
    const errori: string[] = [];
    let fatto = 0;
    setEsito({});
    setStato({ fatto: 0, totale: totaleFoto, voce: "" });
    for (const v of daFare) {
      const ordine = GALLERIA_ENVIRA.indexOf(v) + 1; // stesso ordine della vecchia galleria
      try {
        const l = await importaUno(v, ordine, slugUsati, (voce) => {
          setStato({ fatto, totale: totaleFoto, voce });
          fatto += 1;
        });
        nuovi.push(l);
        setEsito((e) => ({ ...e, [v.spettacolo]: "ok" }));
      } catch (e) {
        errori.push(`${v.spettacolo}: ${e instanceof Error ? e.message : (e as { message?: string })?.message || "errore"}`);
        setEsito((x) => ({ ...x, [v.spettacolo]: "errore" }));
      }
    }
    setStato(null);
    if (nuovi.length) onImportati(nuovi);
    if (errori.length) toast.error(`Non importati (${errori.length}):\n${errori.join("\n")}`, { duration: 15000 });
    if (nuovi.length) toast.success(`Importati ${nuovi.length} lavori${pubblica ? " e pubblicati sul sito" : ""}. Completa lavorazioni e committente nelle schede.`);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!inCorso) onOpenChange(o); }}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Download className="w-4 h-4" /> Importa la vecchia galleria del sito</DialogTitle>
          <DialogDescription>
            Le foto della galleria «In Scena» di tecnofra.it, raggruppate per spettacolo. Categoria e anno sono una prima ipotesi:
            dopo l'importazione completa ogni scheda con lavorazioni, committente e descrizione. Quelli già presenti nel Lab si saltano.
          </DialogDescription>
        </DialogHeader>

        <div className="divide-y divide-ink/10 border border-ink/15 rounded-sm">
          {GALLERIA_ENVIRA.map((v) => {
            const presente = giaPresenti.has(slugify(v.spettacolo));
            const e = esito[v.spettacolo];
            return (
              <label key={v.spettacolo} className={`flex items-center gap-3 px-3 py-2 text-sm ${presente ? "opacity-50" : "cursor-pointer hover:bg-muted/50"}`}>
                <input
                  type="checkbox" className="accent-primary" disabled={presente || inCorso}
                  checked={!presente && scelti.has(v.spettacolo)} onChange={() => alterna(v.spettacolo)}
                />
                <img src={UPLOADS_SITO + v.foto[0]} alt="" loading="lazy" className="w-14 h-10 object-cover rounded-sm bg-muted" />
                <span className="flex-1 min-w-0">
                  <span className="font-medium">{v.spettacolo}</span>
                  <span className="block text-[11px] text-muted-foreground">
                    {v.categoria}{v.anno ? ` · ${v.anno}` : ""} · {v.foto.length} foto{v.evidenza ? " · in evidenza" : ""}
                    {v.lavorazione ? " · campione di lavorazione" : ""}{presente ? " · già nel Lab" : ""}
                  </span>
                </span>
                {e === "ok" && <Check className="w-4 h-4 text-emerald-600" />}
                {e === "errore" && <AlertTriangle className="w-4 h-4 text-destructive" />}
              </label>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 rounded-sm border border-ink/15 px-3 py-2 text-xs text-muted-foreground">
          <input ref={fileRef} type="file" multiple accept="image/*" className="hidden" data-testid="importa-file-locali"
            onChange={(e) => { aggiungiLocali(e.target.files); e.target.value = ""; }} />
          <Button type="button" variant="outline" size="sm" className="gap-1.5" disabled={inCorso} onClick={() => fileRef.current?.click()}>
            <FolderOpen className="w-3.5 h-3.5" /> Usa file dal computer
          </Button>
          <span className="flex-1 min-w-[12rem]">
            {locali.size
              ? `${locali.size} di ${nomiAttesi.size} foto prese dal computer; le altre si scaricano dal sito.`
              : "Se il sito blocca il download, scegli qui le stesse immagini (cartella uploads/2025/06): si abbinano per nome."}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Switch id="imp-pubblica" checked={pubblica} onCheckedChange={setPubblica} disabled={inCorso} />
          <Label htmlFor="imp-pubblica">Pubblicali subito sul sito</Label>
        </div>

        {stato && (
          <div className="space-y-1">
            <div className="h-2 bg-muted rounded-sm overflow-hidden">
              <div className="h-full bg-primary transition-all" style={{ width: `${Math.round((stato.fatto / Math.max(1, stato.totale)) * 100)}%` }} />
            </div>
            <div className="text-xs text-muted-foreground truncate">{stato.fatto}/{stato.totale} · {stato.voce}</div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={inCorso}>Chiudi</Button>
          <Button onClick={avvia} disabled={inCorso || !daFare.length} className="gap-2">
            {inCorso ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            Importa {daFare.length} lavori ({totaleFoto} foto)
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
