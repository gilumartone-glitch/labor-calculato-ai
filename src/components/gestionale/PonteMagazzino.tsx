import { useEffect, useMemo, useState } from "react";
import { Loader2, Link2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { elencoArticoli, elencoVarianti, collegaVarianteAInventario } from "@/lib/gestionale/api";
import {
  costruisciPonte, riassuntoPonte, type ArticoloOfficina, type Coppia, type Ponte,
} from "@/lib/gestionale/ponte-magazzino";
import type { Articolo, Variante } from "@/lib/gestionale/types";

/**
 * Collega il magazzino del Gestionale a quello dell'officina, così la giacenza è una sola.
 *
 * Il Gestionale tiene i numeri (carichi, scarichi, giacenza, valore); l'officina tiene sfridi,
 * posizione e prenotazioni delle commesse. Qui si dice quale variante è quale articolo d'officina:
 * si propongono solo le coppie sicure e si conferma a mano, perché un abbinamento sbagliato
 * sposterebbe giacenze vere.
 */
export const PonteMagazzino = () => {
  const [articoli, setArticoli] = useState<Articolo[]>([]);
  const [varianti, setVarianti] = useState<Variante[]>([]);
  const [officina, setOfficina] = useState<ArticoloOfficina[]>([]);
  const [stato, setStato] = useState<"carico" | "pronto" | "errore">("carico");
  const [scelte, setScelte] = useState<Record<string, boolean>>({});
  const [occupato, setOccupato] = useState(false);
  const [cerca, setCerca] = useState("");

  const carica = () => {
    setStato("carico");
    Promise.all([
      elencoArticoli(),
      elencoVarianti(),
      supabase.from("inventory_items").select("id, code, nome, um, reparto, material_name, material_color"),
    ])
      .then(([a, v, inv]) => {
        if (inv.error) throw new Error(inv.error.message);
        setArticoli(a);
        setVarianti(v);
        setOfficina((inv.data ?? []) as ArticoloOfficina[]);
        setStato("pronto");
      })
      .catch(() => setStato("errore"));
  };
  useEffect(carica, []);

  const ponte: Ponte = useMemo(
    () => costruisciPonte(articoli, varianti, officina),
    [articoli, varianti, officina],
  );

  // alla prima lettura si spuntano tutte le proposte: sono già solo quelle sicure
  useEffect(() => {
    setScelte(Object.fromEntries(ponte.proposte.map((p) => [p.varianteId, true])));
  }, [ponte.proposte]);

  const q = cerca.trim().toLowerCase();
  const mostrate = ponte.proposte.filter((p) => !q || `${p.etichettaGestionale} ${p.etichettaOfficina}`.toLowerCase().includes(q));
  const scelteAttive = ponte.proposte.filter((p) => scelte[p.varianteId]);

  const collega = async () => {
    setOccupato(true);
    let fatte = 0;
    const falliti: string[] = [];
    for (const p of scelteAttive) {
      try { await collegaVarianteAInventario(p.varianteId, p.articoloOfficinaId); fatte += 1; }
      catch { falliti.push(p.etichettaGestionale); }
    }
    toast({
      title: `${fatte} collegamenti fatti`,
      description: falliti.length ? `Non sono riuscito con: ${falliti.join(", ")}.` : "La giacenza di queste voci ora è una sola.",
      variant: falliti.length ? "destructive" : undefined,
    });
    setOccupato(false);
    carica();
  };

  return (
    <section className="space-y-3 max-w-4xl">
      <div>
        <h3 className="font-display text-lg font-semibold flex items-center gap-2"><Link2 className="w-4 h-4" /> Magazzino unico</h3>
        <p className="text-sm text-muted-foreground">
          Il Gestionale tiene i numeri del magazzino, l'officina tiene sfridi, posizione e prenotazioni.
          Qui si dice quale variante del listino è quale articolo d'officina: una volta collegate, la giacenza
          è la stessa in tutte e due le pagine. Si propongono solo le coppie sicure — stesso codice, oppure
          stesso nome e stesso colore — e il resto resta da abbinare a mano sulla scheda della variante.
        </p>
      </div>

      {stato === "carico" && <p className="text-sm text-muted-foreground">Leggo i due magazzini…</p>}
      {stato === "errore" && (
        <p className="text-sm text-destructive">Non riesco a leggere i magazzini. <button className="underline" onClick={carica}>Riprova</button></p>
      )}

      {stato === "pronto" && (
        <>
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-sm font-medium">{riassuntoPonte(ponte)}</p>
            <Button size="sm" variant="ghost" onClick={carica}><RefreshCw className="w-3.5 h-3.5 mr-1" /> Rileggi</Button>
          </div>

          {ponte.proposte.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Niente da collegare adesso. {ponte.soloGestionale.length > 0 || ponte.soloOfficina.length > 0
                ? "Quello che resta spaiato non si somiglia abbastanza per accostarlo da solo: va abbinato a mano."
                : ""}
            </p>
          ) : (
            <>
              <Input value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder="Cerca fra le proposte…" className="h-9" />
              <div className="max-h-[50vh] overflow-auto border rounded-md divide-y">
                {mostrate.map((p: Coppia) => (
                  <label key={p.varianteId} className="flex items-center gap-3 p-2 cursor-pointer hover:bg-muted/40">
                    <input
                      type="checkbox"
                      checked={!!scelte[p.varianteId]}
                      onChange={(e) => setScelte({ ...scelte, [p.varianteId]: e.target.checked })}
                    />
                    <span className="flex-1 min-w-0 text-sm truncate">{p.etichettaGestionale}</span>
                    <span className="text-muted-foreground">→</span>
                    <span className="flex-1 min-w-0 text-sm truncate">{p.etichettaOfficina}</span>
                    <span className="text-xs text-muted-foreground shrink-0">{p.motivo}</span>
                  </label>
                ))}
                {mostrate.length === 0 && <p className="p-3 text-sm text-muted-foreground">Nessuna proposta con questo nome.</p>}
              </div>
              <Button disabled={occupato || scelteAttive.length === 0} onClick={collega}>
                {occupato ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Link2 className="w-4 h-4 mr-1" />}
                Collega {scelteAttive.length} voci
              </Button>
            </>
          )}

          {(ponte.soloGestionale.length > 0 || ponte.soloOfficina.length > 0) && (
            <details className="text-sm">
              <summary className="cursor-pointer text-muted-foreground">Che cosa resta spaiato</summary>
              <div className="grid md:grid-cols-2 gap-4 mt-2">
                <div>
                  <p className="font-medium">Solo nel Gestionale ({ponte.soloGestionale.length})</p>
                  <ul className="text-muted-foreground max-h-48 overflow-auto">
                    {ponte.soloGestionale.slice(0, 100).map((x) => <li key={x.varianteId} className="truncate">{x.etichetta}</li>)}
                  </ul>
                </div>
                <div>
                  <p className="font-medium">Solo in officina ({ponte.soloOfficina.length})</p>
                  <ul className="text-muted-foreground max-h-48 overflow-auto">
                    {ponte.soloOfficina.slice(0, 100).map((x) => <li key={x.articoloOfficinaId} className="truncate">{x.etichetta}</li>)}
                  </ul>
                </div>
              </div>
            </details>
          )}
        </>
      )}
    </section>
  );
};
