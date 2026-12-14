import { useMemo, useRef, useState } from "react";
import { Scale } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { eur } from "@/lib/format";
import { confrontaInventario, leggiInventarioMexal, type ConfrontoInventario, type InventarioMexal, testoFileMexal } from "@/lib/gestionale/mexal-export";

const ETICHETTA: Record<ConfrontoInventario["esito"], string> = { diversa: "Giacenza diversa", solo_mexal: "Solo in Mexal", solo_gestionale: "Solo qui", uguale: "Uguale" };
const q = (n: number | null) => (n == null ? "—" : n.toLocaleString("it-IT", { maximumFractionDigits: 3 }));

/** Magazzino › Inventario: mette a fianco l'inventario stampato da Mexal e le giacenze del Gestionale. Solo confronto: non cambia nulla. */
export const ConfrontoInventarioMexal = ({ giacenze, giorno }: { giacenze: { codice: string; descrizione: string; um: string; giacenza: number }[]; giorno: string }) => {
  const [mexal, setMexal] = useState<InventarioMexal | null>(null);
  const [soloDifferenze, setSoloDifferenze] = useState(true);
  const scegli = useRef<HTMLInputElement>(null);

  const leggi = async (file: File | undefined) => {
    if (!file) return;
    try { setMexal(leggiInventarioMexal(await testoFileMexal(file))); }
    catch (e) { toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" }); }
    finally { if (scegli.current) scegli.current.value = ""; }
  };
  const confronto = useMemo(() => (mexal ? confrontaInventario(mexal.righe, giacenze) : []), [mexal, giacenze]);
  const conta = (e: ConfrontoInventario["esito"]) => confronto.filter((x) => x.esito === e).length;
  const mostrate = soloDifferenze ? confronto.filter((x) => x.esito !== "uguale") : confronto;

  return (
    <>
      <input ref={scegli} type="file" accept=".xml,.xls" className="hidden" onChange={(e) => leggi(e.target.files?.[0])} />
      <Button size="sm" variant="outline" onClick={() => scegli.current?.click()} title="Carica la stampa «Inventario articoli» di Mexal (su Excel) e confrontala con queste giacenze"><Scale className="w-4 h-4 mr-1" /> Confronta con Mexal</Button>
      <Dialog open={mexal !== null} onOpenChange={(o) => { if (!o) setMexal(null); }}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Inventario di Mexal{mexal?.data_stampa ? ` del ${mexal.data_stampa.split("-").reverse().join("/")}` : ""} e giacenze del Gestionale al {giorno.split("-").reverse().join("/")}</DialogTitle></DialogHeader>
          {mexal && (
            <div className="space-y-3 text-sm">
              <p>
                In Mexal {mexal.righe.length} articoli per {eur(mexal.valore)}{!mexal.quadra && <span className="text-destructive"> (attenzione: il totale stampato è {mexal.valore_stampa == null ? "assente" : eur(mexal.valore_stampa)}, il file potrebbe non essere stato letto per intero)</span>}.
                {" "}<b>{conta("uguale")}</b> uguali, <b>{conta("diversa")}</b> con giacenza diversa, <b>{conta("solo_mexal")}</b> solo in Mexal, <b>{conta("solo_gestionale")}</b> solo qui.
              </p>
              <p className="text-muted-foreground">Il confronto è per codice articolo, senza badare a maiuscole e spazi. È solo un confronto: non modifica le giacenze.</p>
              <label className="flex items-center gap-2"><input type="checkbox" checked={soloDifferenze} onChange={(e) => setSoloDifferenze(e.target.checked)} /> Mostra solo le differenze</label>
              <div className="border border-ink/20 rounded-sm overflow-x-auto">
                <Table>
                  <TableHeader><TableRow><TableHead>Codice</TableHead><TableHead>Descrizione</TableHead><TableHead className="text-right">Mexal</TableHead><TableHead className="text-right">Gestionale</TableHead><TableHead className="text-right">Differenza</TableHead><TableHead /></TableRow></TableHeader>
                  <TableBody>
                    {mostrate.length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground py-6">Nessuna differenza.</TableCell></TableRow>}
                    {mostrate.slice(0, 1000).map((x) => (
                      <TableRow key={`${x.esito}-${x.codice}`}>
                        <TableCell className="font-mono">{x.codice}</TableCell>
                        <TableCell>{x.descrizione}</TableCell>
                        <TableCell className="text-right tabular-nums">{q(x.mexal)} {x.mexal != null && x.um_mexal}</TableCell>
                        <TableCell className="text-right tabular-nums">{q(x.gestionale)} {x.gestionale != null && x.um_gestionale}</TableCell>
                        <TableCell className="text-right tabular-nums">{x.mexal != null && x.gestionale != null && x.esito === "diversa" ? q(Math.round((x.gestionale - x.mexal) * 1000) / 1000) : ""}</TableCell>
                        <TableCell><Badge variant={x.esito === "uguale" ? "outline" : "secondary"}>{ETICHETTA[x.esito]}</Badge></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
          <DialogFooter><Button data-esc onClick={() => setMexal(null)}>Chiudi</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};
