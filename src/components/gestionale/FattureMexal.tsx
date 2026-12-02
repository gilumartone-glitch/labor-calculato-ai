import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TableCell, TableRow } from "@/components/ui/table";
import { eur } from "@/lib/format";
import { CAUSALI_MEXAL, type FatturaDaMexal, type Periodo } from "@/lib/gestionale/prima-nota-storica";

const dataIt = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");
const MESI = ["Gen", "Feb", "Mar", "Apr", "Mag", "Giu", "Lug", "Ago", "Set", "Ott", "Nov", "Dic"];

/** Scelta di anno e mese: passato, presente e futuro nello stesso elenco. */
export const SceltaPeriodo = ({ periodo, onChange, anni }: { periodo: Periodo; onChange: (p: Periodo) => void; anni: number[] }) => (
  <div className="flex flex-wrap items-center gap-1">
    <select
      className="h-9 rounded-md border border-input bg-background px-2 text-sm font-semibold"
      aria-label="Anno"
      value={periodo.anno ?? ""}
      onChange={(e) => onChange({ anno: e.target.value ? Number(e.target.value) : null, mese: null })}
    >
      <option value="">Tutti gli anni</option>
      {anni.map((a) => <option key={a} value={a}>{a}</option>)}
    </select>
    {periodo.anno && (
      <>
        <Button size="sm" variant={periodo.mese === null ? "default" : "outline"} onClick={() => onChange({ ...periodo, mese: null })}>Tutto l'anno</Button>
        {MESI.map((m, i) => (
          <Button key={m} size="sm" variant={periodo.mese === i ? "default" : "outline"} onClick={() => onChange({ ...periodo, mese: i })}>{m}</Button>
        ))}
      </>
    )}
  </div>
);

/** Una fattura degli anni passati dentro l'elenco dei documenti. */
export const RigaFatturaMexal = ({ fattura, onApri }: { fattura: FatturaDaMexal; onApri: (f: FatturaDaMexal) => void }) => (
  <TableRow
    data-elenco
    tabIndex={0}
    className="cursor-pointer focus:outline-none focus:bg-muted"
    onClick={() => onApri(fattura)}
    onKeyDown={(e) => { if (e.key === "Enter") onApri(fattura); }}
  >
    <TableCell className="font-mono text-xs">{fattura.numero || "—"}</TableCell>
    <TableCell className="whitespace-nowrap">{dataIt(fattura.data)}</TableCell>
    <TableCell className="font-medium">{fattura.controparte || "—"}</TableCell>
    <TableCell className="max-w-[220px] text-xs text-muted-foreground truncate">{fattura.protocollo ? `Protocollo ${fattura.protocollo}` : ""}</TableCell>
    <TableCell />
    <TableCell>
      <Badge variant="outline">da Mexal</Badge>
      {fattura.nota_credito && <Badge variant="outline" className="ml-1">nota di credito</Badge>}
    </TableCell>
    <TableCell className="text-right tabular-nums">{eur(fattura.totale)}</TableCell>
  </TableRow>
);

/** Il dettaglio di una fattura di Mexal: quello che c'è nella sua registrazione contabile. */
export const FatturaMexalDialog = ({ fattura, onClose }: { fattura: FatturaDaMexal | null; onClose: () => void }) => (
  <Dialog open={fattura !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
    <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
      {fattura && (
        <>
          <DialogHeader>
            <DialogTitle>
              {CAUSALI_MEXAL[fattura.registrazione.causale] ?? fattura.registrazione.causale} n. {fattura.numero || "—"} del {dataIt(fattura.data)} — {fattura.controparte}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              {[`Registrata il ${dataIt(fattura.registrazione.data)}`, fattura.protocollo ? `protocollo ${fattura.protocollo}` : "", fattura.conto ? `conto Mexal ${fattura.conto}` : ""].filter(Boolean).join(" · ")}
            </p>
            {fattura.registrazione.descrizione && <p>{fattura.registrazione.descrizione}</p>}
            <table className="w-full">
              <thead>
                <tr className="text-muted-foreground"><th className="text-left font-normal">Conto</th><th className="text-left font-normal">Descrizione</th><th className="text-right font-normal">Dare</th><th className="text-right font-normal">Avere</th></tr>
              </thead>
              <tbody>
                {fattura.registrazione.righe.map((r, i) => (
                  <tr key={i}><td className="font-mono pr-3">{r.conto}</td><td>{r.descrizione}</td><td className="text-right tabular-nums">{r.dare ? eur(r.dare) : ""}</td><td className="text-right tabular-nums">{r.avere ? eur(r.avere) : ""}</td></tr>
                ))}
              </tbody>
            </table>
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 max-w-sm ml-auto">
              {fattura.registrazione.iva.map((i, n) => (
                <div key={n} className="contents"><dt className="text-muted-foreground">IVA {i.aliquota}{/^\d+$/.test(i.aliquota) ? "%" : ""} su {eur(i.imponibile)}</dt><dd className="text-right tabular-nums">{eur(i.imposta)}</dd></div>
              ))}
              <dt>Imponibile</dt><dd className="text-right tabular-nums">{eur(fattura.imponibile)}</dd>
              <dt>IVA</dt><dd className="text-right tabular-nums">{eur(fattura.imposta)}</dd>
              <dt className="font-semibold">Totale</dt><dd className="text-right tabular-nums font-semibold">{eur(fattura.totale)}</dd>
            </dl>
            <p className="text-xs text-muted-foreground">Fattura degli anni passati, com'era registrata in Mexal. Le righe del documento (articoli e quantità) non ci sono: arrivano solo dai file XML.</p>
          </div>
          <DialogFooter><Button data-esc onClick={onClose}>Chiudi</Button></DialogFooter>
        </>
      )}
    </DialogContent>
  </Dialog>
);
