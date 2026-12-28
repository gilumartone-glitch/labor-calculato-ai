import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { storiaProdotto, type RigaStoria } from "@/lib/gestionale/api";
import { TIPO_LABEL, isPassivo, type TipoDocumento } from "@/lib/gestionale/documenti";
import { descriviVariante, type Articolo, type Variante } from "@/lib/gestionale/types";

const fmtQta = (n: number) => new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 }).format(n);

const eur = (n: number) => n.toLocaleString("it-IT", { style: "currency", currency: "EUR" });
const dataIt = (d: string) => d.split("-").reverse().join("/");
type Vista = "tutto" | "acquisti" | "vendite";

/**
 * Tutta la storia di un prodotto: da chi è stato comprato, a chi è stato venduto, quando, quanto e a che prezzo.
 * Viene dai documenti confermati (i preventivi no). La stessa merce può comparire su più documenti di fila
 * (conferma d'ordine, DDT, fattura): per questo i totali contano solo i DDT in entrata e i DDT in uscita.
 */
export const StoriaProdottoDialog = ({ articolo, varianti, onClose, onApriDocumento }: {
  articolo: Articolo | null; varianti: Variante[]; onClose: () => void; onApriDocumento?: (id: string) => void;
}) => {
  const [righe, setRighe] = useState<RigaStoria[] | null>(null);
  const [vista, setVista] = useState<Vista>("tutto");
  const sue = useMemo(() => (articolo ? varianti.filter((v) => v.articolo_id === articolo.id) : []), [articolo, varianti]);
  useEffect(() => {
    if (!articolo) return;
    setRighe(null); setVista("tutto");
    storiaProdotto(sue.map((v) => v.id)).then(setRighe).catch((e) => { toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" }); setRighe([]); });
  }, [articolo]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!articolo) return null;
  const perId = new Map(sue.map((v) => [v.id, v]));
  const mostrate = (righe ?? []).filter((r) => vista === "tutto" || (vista === "acquisti") === isPassivo(r.tipo as TipoDocumento));
  const somma = (tipo: string) => (righe ?? []).filter((r) => r.tipo === tipo).reduce((t, r) => t + r.quantita, 0);

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Storia di «{articolo.nome}»</DialogTitle></DialogHeader>
        {righe === null ? <div className="grid place-items-center py-10"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div> : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <div role="radiogroup" aria-label="Che cosa mostrare" className="flex gap-3 text-sm">
                {([["tutto", "Tutto"], ["acquisti", "Solo acquisti (da chi)"], ["vendite", "Solo vendite (a chi)"]] as const).map(([v, nome]) => (
                  <label key={v} className="flex items-center gap-1.5"><input type="radio" name="vista-storia" checked={vista === v} onChange={() => setVista(v)} /> {nome}</label>
                ))}
              </div>
              <span className="ml-auto text-sm">Entrato con DDT: <b className="tabular-nums">{fmtQta(somma("bolla_carico"))} {articolo.um}</b> · Uscito con DDT: <b className="tabular-nums">{fmtQta(somma("ddt"))} {articolo.um}</b></span>
            </div>
            {mostrate.length === 0 ? <p className="text-sm text-muted-foreground border-2 border-ink/20 rounded-sm p-6 text-center">Nessun documento confermato con questo prodotto{vista !== "tutto" ? " in questa vista" : ""}.</p> : (
              <div className="border-2 border-ink/20 rounded-sm overflow-x-auto">
                <Table>
                  <TableHeader><TableRow><TableHead>Data</TableHead><TableHead>Documento</TableHead><TableHead>Da chi / a chi</TableHead><TableHead>Variante</TableHead><TableHead className="text-right">Quantità</TableHead><TableHead className="text-right">Prezzo</TableHead><TableHead /></TableRow></TableHeader>
                  <TableBody>
                    {mostrate.map((r) => {
                      const passivo = isPassivo(r.tipo as TipoDocumento); const v = perId.get(r.variante_id);
                      return (
                        <TableRow key={r.id}>
                          <TableCell className="tabular-nums whitespace-nowrap">{dataIt(r.data)}</TableCell>
                          <TableCell className="whitespace-nowrap">
                            <span className={`rounded-sm border px-1.5 py-0.5 text-xs mr-1 ${passivo ? "border-amber-600 text-amber-800 bg-amber-50" : "border-emerald-700 text-emerald-800 bg-emerald-50"}`}>{passivo ? "acquisto" : "vendita"}</span>
                            {r.tipo === "bolla_carico" ? "DDT in entrata" : TIPO_LABEL[r.tipo as TipoDocumento] ?? r.tipo} {r.numero != null ? `n. ${r.numero}/${r.anno}` : ""}{r.riferimento_esterno ? ` (loro n. ${r.riferimento_esterno})` : ""}
                          </TableCell>
                          <TableCell className="font-medium">{passivo ? "da " : "a "}{r.controparte || "—"}</TableCell>
                          <TableCell className="text-xs"><span className="font-mono">{v?.codice ?? ""}</span>{v && descriviVariante(v) ? ` · ${descriviVariante(v)}` : ""}</TableCell>
                          <TableCell className="text-right tabular-nums whitespace-nowrap">{fmtQta(r.quantita)} {r.um ?? articolo.um}</TableCell>
                          <TableCell className="text-right tabular-nums whitespace-nowrap">{eur(r.prezzo_unitario)}{r.sconto_pct > 0 ? ` −${String(r.sconto_pct).replace(".", ",")}%` : ""}</TableCell>
                          <TableCell className="text-right">{onApriDocumento && <Button size="sm" variant="outline" onClick={() => onApriDocumento(r.documento_id)}>Apri</Button>}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
            <p className="text-xs text-muted-foreground">Sono i documenti confermati nel Gestionale, senza i preventivi. La stessa merce può stare su conferma d'ordine, DDT e fattura: i due totali in alto contano solo i DDT, così niente è contato due volte. Gli anni di Mexal non ci sono.</p>
          </div>
        )}
        <DialogFooter><Button variant="outline" onClick={onClose}>Chiudi</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
