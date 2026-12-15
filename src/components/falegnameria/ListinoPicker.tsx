import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { eur } from "@/lib/format";
import { cercaNelListino } from "@/lib/gestionale/api";
import type { Articolo, Variante } from "@/lib/gestionale/types";
import { costoVoceListino, filtraVarianti, nomeVoceListino, puliziaRicerca } from "@/lib/falegnameria-listino";

type Props = {
  open: boolean;
  settore: string;
  onClose: () => void;
  onPick: (articolo: Articolo, variante: Variante) => void;
};

/** Scelta di un prodotto dal listino del Gestionale: si cerca, si tocca la voce, entra nel progetto. */
export function ListinoPicker({ open, settore, onClose, onPick }: Props) {
  const [testo, setTesto] = useState("");
  const [stato, setStato] = useState<"attesa" | "carico" | "pronto" | "errore">("attesa");
  const [trovati, setTrovati] = useState<{ articoli: Articolo[]; varianti: Variante[] }>({ articoli: [], varianti: [] });
  const [aggiunti, setAggiunti] = useState(0);

  useEffect(() => { if (open) { setTesto(""); setAggiunti(0); } }, [open]);

  useEffect(() => {
    if (!open) return;
    const q = puliziaRicerca(testo);
    let vivo = true;
    setStato("carico");
    const t = setTimeout(() => {
      cercaNelListino(q)
        .then((r) => { if (vivo) { setTrovati(r); setStato("pronto"); } })
        .catch(() => { if (vivo) setStato("errore"); });
    }, 300);
    return () => { vivo = false; clearTimeout(t); };
  }, [open, testo]);

  const perArticolo = new Map(trovati.articoli.map((a) => [a.id, a]));
  const visibili = filtraVarianti(trovati.articoli, trovati.varianti, testo);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Scegli dal listino del Gestionale</DialogTitle>
          <DialogDescription>La voce entra in «{settore}» con il suo costo; quantità e prezzo restano modificabili nel progetto.</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <Input autoFocus className="pl-9" value={testo} onChange={(e) => setTesto(e.target.value)} placeholder="Cerca per nome o codice" aria-label="Cerca nel listino" />
        </div>
        <div className="max-h-[50vh] space-y-1 overflow-y-auto" aria-live="polite">
          {stato === "carico" && <p className="p-3 text-sm text-muted-foreground">Cerco nel listino…</p>}
          {stato === "errore" && <p className="p-3 text-sm text-destructive">Non riesco a leggere il listino del Gestionale: serve il permesso di lettura del Gestionale.</p>}
          {stato === "pronto" && visibili.length === 0 && <p className="p-3 text-sm text-muted-foreground">Nessun prodotto trovato. Prova con un'altra parola, oppure chiudi e usa «Scrivi a mano».</p>}
          {stato === "pronto" && visibili.map((v) => {
            const a = perArticolo.get(v.articolo_id);
            if (!a) return null;
            const costo = costoVoceListino(v);
            return (
              <button
                key={v.id}
                type="button"
                className="flex w-full items-center justify-between gap-3 rounded-sm border border-border bg-background px-3 py-2 text-left hover:bg-accent"
                onClick={() => { onPick(a, v); setAggiunti((n) => n + 1); }}
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{nomeVoceListino(a, v)}</span>
                  <span className="block truncate font-mono text-xs text-muted-foreground">{v.codice || a.codice}</span>
                </span>
                <span className="shrink-0 text-right font-mono text-sm">
                  {costo.origine === "nessuno" ? <span className="text-muted-foreground">senza prezzo</span> : <>{eur(costo.valore)}<span className="block text-xs text-muted-foreground">{costo.origine === "costo" ? "costo" : "prezzo di listino"}</span></>}
                </span>
              </button>
            );
          })}
          {stato === "pronto" && trovati.articoli.length >= 60 && <p className="p-2 text-xs text-muted-foreground">Mostro i primi 60 prodotti: scrivi qualche lettera in più per restringere.</p>}
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-muted-foreground">{aggiunti > 0 ? `${aggiunti} ${aggiunti === 1 ? "voce aggiunta" : "voci aggiunte"}` : ""}</span>
          <Button type="button" variant="outline" onClick={onClose}>Chiudi</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
