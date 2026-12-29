import { useEffect, useState } from "react";
import { Download, Loader2, Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { eur } from "@/lib/format";
import { leggiFatturaStorica, MODALITA_PAGAMENTO_FE, TIPO_DOCUMENTO_FE, type VoceArchivio } from "@/lib/gestionale/archivio-fatture";

const dataIt = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");
const n = (v: number | null | undefined, dec = 2) => (v == null ? "" : v.toLocaleString("it-IT", { minimumFractionDigits: dec, maximumFractionDigits: dec > 2 ? dec : 4 }));

/**
 * Una fattura importata (file XML dell'Agenzia, di PassHub o dello SDI) dentro l'elenco dei documenti:
 * stessa riga di un documento confermato fatto nel Gestionale, col lucchetto perché è di sola lettura.
 */
export const RigaFatturaArchivio = ({ fattura, onApri }: { fattura: VoceArchivio; onApri: (f: VoceArchivio) => void }) => (
  <TableRow
    data-elenco
    tabIndex={0}
    className="cursor-pointer focus:outline-none focus:bg-muted focus:shadow-[inset_3px_0_0_0_hsl(var(--foreground))]"
    onClick={() => onApri(fattura)}
    onKeyDown={(e) => { if (e.key === "Enter") onApri(fattura); }}
  >
    <TableCell className="font-mono text-xs">{fattura.numero || "—"}</TableCell>
    <TableCell className="whitespace-nowrap">{dataIt(fattura.data)}</TableCell>
    <TableCell className="font-medium">{fattura.controparte || "—"}</TableCell>
    <TableCell className="max-w-[220px]"><div className="truncate">{fattura.causale || "—"}</div></TableCell>
    <TableCell />
    <TableCell>
      <span className="inline-flex items-center gap-1">
        <Badge>confermato</Badge>
        <Lock className="w-3.5 h-3.5 text-muted-foreground" aria-label="Sola lettura" />
      </span>
    </TableCell>
    <TableCell className="text-right tabular-nums">{eur(fattura.totale)}</TableCell>
  </TableRow>
);

/** La fattura com'è nel file: sola lettura. Non crea scadenze né registrazioni. */
export const FatturaArchivioDialog = ({ fattura, onClose }: { fattura: VoceArchivio | null; onClose: () => void }) => {
  const [dettaglio, setDettaglio] = useState<Awaited<ReturnType<typeof leggiFatturaStorica>> | null>(null);
  useEffect(() => {
    setDettaglio(null);
    if (!fattura) return;
    let vivo = true;
    leggiFatturaStorica(fattura.id).then((d) => { if (vivo) setDettaglio(d); })
      .catch((e) => toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" }));
    return () => { vivo = false; };
  }, [fattura]);
  const scaricaXml = () => {
    if (!dettaglio?.xml) return;
    const url = URL.createObjectURL(new Blob([dettaglio.xml], { type: "application/xml" }));
    const a = document.createElement("a"); a.href = url; a.download = dettaglio.nome_file.replace(/\.p7m$/i, "") || "fattura.xml"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <Dialog open={fattura !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        {fattura && (
          <>
            <DialogHeader>
              <DialogTitle className="flex flex-wrap items-center gap-2">
                <span>{TIPO_DOCUMENTO_FE[fattura.tipo_documento] ?? fattura.tipo_documento} n. {fattura.numero} del {dataIt(fattura.data)} — {fattura.controparte}</span>
                <Badge>confermato</Badge>
                <Badge variant="outline"><Lock className="w-3 h-3 mr-1" /> sola lettura</Badge>
              </DialogTitle>
            </DialogHeader>
            {!dettaglio ? <div className="grid place-items-center py-10"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div> : (
              <div className="space-y-3 text-sm">
                <p className="text-muted-foreground">
                  {[dettaglio.controparte_piva ? `P.IVA ${dettaglio.controparte_piva}` : "", dettaglio.controparte_cf && dettaglio.controparte_cf !== dettaglio.controparte_piva ? `C.F. ${dettaglio.controparte_cf}` : "", dettaglio.dati.controparte_sede ?? ""].filter(Boolean).join(" · ")}
                </p>
                {dettaglio.causale && <p><span className="text-muted-foreground">Causale:</span> {dettaglio.causale}</p>}
                {dettaglio.dati.riferimenti.length > 0 && <p className="text-muted-foreground">{dettaglio.dati.riferimenti.map((r) => [r.tipo, r.numero, r.data ? `del ${dataIt(r.data)}` : "", r.cig ? `CIG ${r.cig}` : "", r.cup ? `CUP ${r.cup}` : ""].filter(Boolean).join(" ")).join(" · ")}</p>}
                <div className="border border-ink/20 rounded-sm overflow-x-auto">
                  <Table>
                    <TableHeader><TableRow><TableHead>Descrizione</TableHead><TableHead className="text-center">UM</TableHead><TableHead className="text-right">Q.tà</TableHead><TableHead className="text-right">Prezzo</TableHead><TableHead className="text-right">Importo</TableHead><TableHead className="text-center">IVA</TableHead></TableRow></TableHeader>
                    <TableBody>{dettaglio.dati.righe.map((r, i) => (
                      <TableRow key={i}><TableCell className="whitespace-pre-wrap">{r.descrizione}</TableCell><TableCell className="text-center">{r.um ?? ""}</TableCell><TableCell className="text-right tabular-nums">{n(r.quantita)}</TableCell><TableCell className="text-right tabular-nums">{n(r.prezzo_unitario)}</TableCell><TableCell className="text-right tabular-nums">{r.importo != null ? eur(r.importo) : ""}</TableCell><TableCell className="text-center">{r.aliquota != null ? `${n(r.aliquota, 0)}%` : ""}</TableCell></TableRow>
                    ))}</TableBody>
                  </Table>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <p className="font-semibold mb-1">Pagamento</p>
                    {dettaglio.dati.pagamento.rate.length === 0 ? <p className="text-muted-foreground">Non indicato.</p> : (
                      <ul className="space-y-0.5">{dettaglio.dati.pagamento.rate.map((r, i) => <li key={i}>{[r.scadenza ? dataIt(r.scadenza) : "senza scadenza", r.importo != null ? eur(r.importo) : "", r.modalita ? MODALITA_PAGAMENTO_FE[r.modalita] ?? r.modalita : ""].filter(Boolean).join(" · ")}</li>)}</ul>
                    )}
                    <p className="text-xs text-muted-foreground mt-1">Fattura importata: non si modifica e non è nello Scadenzario.</p>
                  </div>
                  <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 self-start">
                    <dt>Imponibile</dt><dd className="text-right tabular-nums">{eur(dettaglio.imponibile)}</dd>
                    <dt>IVA</dt><dd className="text-right tabular-nums">{eur(dettaglio.imposta)}</dd>
                    {dettaglio.dati.bollo != null && <><dt>Bollo</dt><dd className="text-right tabular-nums">{eur(dettaglio.dati.bollo)}</dd></>}
                    {dettaglio.dati.ritenuta != null && <><dt>Ritenuta</dt><dd className="text-right tabular-nums">− {eur(dettaglio.dati.ritenuta)}</dd></>}
                    <dt className="font-semibold">Totale documento</dt><dd className="text-right tabular-nums font-semibold">{eur(dettaglio.totale)}</dd>
                  </dl>
                </div>
              </div>
            )}
            <DialogFooter>
              <span className="mr-auto text-xs text-muted-foreground self-center">{fattura.nome_file}</span>
              {dettaglio?.xml && <Button variant="outline" onClick={scaricaXml}><Download className="w-4 h-4 mr-1" /> Scarica il file XML</Button>}
              <Button data-esc onClick={onClose}>Chiudi</Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};
