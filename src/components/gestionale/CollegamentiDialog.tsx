import { useCallback, useEffect, useMemo, useState } from "react";
import { Link2, Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { toast } from "@/hooks/use-toast";
import { archiviaCollegamento, creaCollegamento, elencoCollegamenti, SPIEGA_COLLEGAMENTO, TIPO_COLLEGAMENTO, type Collegamento, type TipoCollegamento } from "@/lib/gestionale/collegamenti";
import { descriviVariante, type Articolo, type Variante } from "@/lib/gestionale/types";
import { SceltaVariante } from "./SceltaVariante";

const errore = (e: unknown) => toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" });

/** I prodotti collegati alle varianti di un articolo: quali entrano insieme nei documenti di vendita, e con che legame. */
export const CollegamentiDialog = ({ articolo, articoli, varianti, puoScrivere, onClose }: {
  articolo: Articolo | null;
  articoli: Articolo[];
  varianti: Variante[];
  puoScrivere: boolean;
  onClose: () => void;
}) => {
  const [collegamenti, setCollegamenti] = useState<Collegamento[] | null>(null);
  const [disponibile, setDisponibile] = useState(true);
  const [da, setDa] = useState("");
  const [a, setA] = useState<string | null>(null);
  const [tipo, setTipo] = useState<TipoCollegamento>("assoluto");
  const [quantita, setQuantita] = useState("1");
  const [lavoro, setLavoro] = useState(false);

  const articoloById = useMemo(() => new Map(articoli.map((x) => [x.id, x])), [articoli]);
  const varianteById = useMemo(() => new Map(varianti.map((v) => [v.id, v])), [varianti]);
  const sue = useMemo(() => (articolo ? varianti.filter((v) => v.articolo_id === articolo.id) : []), [articolo, varianti]);
  const idSue = useMemo(() => new Set(sue.map((v) => v.id)), [sue]);
  const nome = useCallback((id: string) => {
    const v = varianteById.get(id);
    if (!v) return "variante archiviata";
    return `${v.codice} · ${[v.articolo_id === articolo?.id ? null : articoloById.get(v.articolo_id)?.nome, descriviVariante(v)].filter(Boolean).join(" — ")}`;
  }, [varianteById, articoloById, articolo]);

  const carica = useCallback(async () => {
    const r = await elencoCollegamenti();
    setDisponibile(r.disponibile); setCollegamenti(r.collegamenti);
  }, []);
  useEffect(() => { if (articolo) { setCollegamenti(null); setDa(""); setA(null); setQuantita("1"); void carica(); } }, [articolo, carica]);

  const suoi = (collegamenti ?? []).filter((c) => idSue.has(c.variante_id) || idSue.has(c.collegata_id));

  const aggiungi = async () => {
    const q = Number(quantita.replace(",", "."));
    if (!da || !a) { toast({ title: "Scegli i due prodotti da collegare", variant: "destructive" }); return; }
    if (da === a) { toast({ title: "Un prodotto non si collega a se stesso", variant: "destructive" }); return; }
    if (!(q > 0)) { toast({ title: "La quantità deve essere maggiore di zero", variant: "destructive" }); return; }
    setLavoro(true);
    try { await creaCollegamento({ variante_id: da, collegata_id: a, tipo, quantita: q }); setA(null); setQuantita("1"); await carica(); toast({ title: "Collegamento aggiunto" }); }
    catch (e) { errore(e); } finally { setLavoro(false); }
  };
  const togli = async (c: Collegamento) => {
    setLavoro(true);
    try { await archiviaCollegamento(c.id); await carica(); toast({ title: "Collegamento tolto", description: "Resta in archivio." }); }
    catch (e) { errore(e); } finally { setLavoro(false); }
  };

  return (
    <Dialog open={articolo !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-4xl max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Link2 className="h-5 w-5" /> Prodotti collegati · {articolo?.nome}</DialogTitle>
          <DialogDescription>
            Aggiungendo un prodotto a un preventivo o a un altro documento di vendita entrano anche i suoi collegati.
            Assoluto: {SPIEGA_COLLEGAMENTO.assoluto} (i componenti A e B). Relativo: {SPIEGA_COLLEGAMENTO.relativo} (la base porta la finitura).
          </DialogDescription>
        </DialogHeader>
        {!disponibile ? <p className="border border-amber-600/50 bg-amber-50 px-3 py-2 text-sm text-amber-900">I collegamenti non sono ancora nel database: serve applicare la modifica.</p>
          : collegamenti === null ? <p className="py-6 text-center text-sm text-muted-foreground"><Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> Leggo i collegamenti…</p> : (
            <>
              <div className="border border-border">
                {suoi.length === 0 ? <p className="py-5 text-center text-sm text-muted-foreground">Nessun collegamento per le varianti di questo prodotto.</p> : (
                  <table className="w-full text-sm">
                    <thead className="bg-muted text-left text-xs uppercase text-muted-foreground"><tr><th className="px-2 py-1.5">Quando aggiungo</th><th className="px-2">Entra anche</th><th className="px-2 text-right">Quantità</th><th className="px-2">Legame</th><th /></tr></thead>
                    <tbody>
                      {suoi.map((c) => (
                        <tr key={c.id} className="border-t border-border/60">
                          <td className="px-2 py-1">{nome(c.variante_id)}</td>
                          <td className="px-2">{nome(c.collegata_id)}</td>
                          <td className="px-2 text-right tabular-nums">{String(c.quantita).replace(".", ",")}</td>
                          <td className="px-2 whitespace-nowrap" title={SPIEGA_COLLEGAMENTO[c.tipo]}>{TIPO_COLLEGAMENTO[c.tipo]}{c.tipo === "assoluto" && <span className="text-xs text-muted-foreground"> · nei due versi</span>}</td>
                          <td className="px-1 text-right">{puoScrivere && <Button size="icon" variant="ghost" className="h-7 w-7" disabled={lavoro} title="Togli il collegamento" onClick={() => togli(c)}><Trash2 className="h-4 w-4" /></Button>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
              {puoScrivere && (
                <form className="grid grid-cols-[1fr_1fr_110px_150px_auto] items-end gap-2" onSubmit={(e) => { e.preventDefault(); void aggiungi(); }}>
                  <label className="text-xs text-muted-foreground">Quando aggiungo
                    <select value={da} onChange={(e) => setDa(e.target.value)} className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground">
                      <option value="">Scegli la variante</option>
                      {sue.map((v) => <option key={v.id} value={v.id}>{v.codice} · {descriviVariante(v)}</option>)}
                    </select>
                  </label>
                  <div className="text-xs text-muted-foreground">Entra anche
                    <div className="mt-1"><SceltaVariante valore={a} varianti={varianti} articoloById={articoloById} onScelta={setA} /></div>
                  </div>
                  <label className="text-xs text-muted-foreground">Quantità<Input className="mt-1 text-right" inputMode="decimal" value={quantita} onChange={(e) => setQuantita(e.target.value)} title="Quante ne entrano per ogni unità del primo prodotto" /></label>
                  <label className="text-xs text-muted-foreground">Legame
                    <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoCollegamento)} className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground">
                      <option value="assoluto">Assoluto</option>
                      <option value="relativo">Relativo</option>
                    </select>
                  </label>
                  <Button type="submit" disabled={lavoro}><Plus className="mr-1 h-4 w-4" /> Collega</Button>
                </form>
              )}
            </>
          )}
      </DialogContent>
    </Dialog>
  );
};
export default CollegamentiDialog;
