import { useRef, useState } from "react";
import { FileUp, Loader2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { eur } from "@/lib/format";
import type { Anagrafica } from "@/lib/gestionale/documenti";
import { leggiScadenzarioMexal, ratePerAnno, type ScadenzarioMexal, testoFileMexal } from "@/lib/gestionale/mexal-export";
import { chiudiRateNonPiuInMexal, importaRateMexal, rateMexalNelGestionale, rateNonPiuInMexal, type RataMexalNelGestionale } from "@/lib/gestionale/scadenzario";

const errore = (e: unknown) => toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
const dataIt = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");

/** Rate ancora da incassare o da pagare, lette dalla stampa dello scadenzario di Mexal e portate nello scadenzario. */
export const PartiteMexal = ({ anagrafiche, puoScrivere, onImportate }: { anagrafiche: Anagrafica[]; puoScrivere: boolean; onImportate?: () => void }) => {
  const [letto, setLetto] = useState<ScadenzarioMexal | null>(null);
  const [lavoro, setLavoro] = useState(false);
  const scegli = useRef<HTMLInputElement>(null);

  // Rate che il Gestionale tiene aperte ma che nella stampa nuova non ci sono più: in Mexal sono state chiuse.
  const [chiuseInMexal, setChiuseInMexal] = useState<RataMexalNelGestionale[]>([]);
  const [chiedeChiusura, setChiedeChiusura] = useState(false);

  const leggi = async (file: File | undefined) => {
    if (!file) return;
    try {
      const stampa = leggiScadenzarioMexal(await testoFileMexal(file));
      setChiuseInMexal([]); setChiedeChiusura(false);
      setLetto(stampa);
      if (stampa.quadra) setChiuseInMexal(rateNonPiuInMexal(stampa, await rateMexalNelGestionale(stampa.verso)));
    } catch (e) { errore(e); } finally { if (scegli.current) scegli.current.value = ""; }
  };
  const chiudi = async () => {
    setLavoro(true);
    try {
      const esito = await chiudiRateNonPiuInMexal(chiuseInMexal);
      toast({
        title: `${esito.chiuse} rate chiuse`,
        description: esito.rimaste.length > 0 ? `${esito.rimaste.length} sono rimaste aperte: hanno incassi o pagamenti registrati nel Gestionale.` : "Restano in archivio, non compaiono più nello scadenzario.",
      });
      setChiuseInMexal(esito.rimaste.map((r) => r.rata)); setChiedeChiusura(false);
      onImportate?.();
    } catch (e) { errore(e); } finally { setLavoro(false); }
  };
  const importa = async () => {
    if (!letto) return;
    setLavoro(true);
    try {
      const esito = await importaRateMexal(letto);
      toast({ title: `${esito.importate} rate portate nello scadenzario`, description: esito.giaPresenti > 0 ? `${esito.giaPresenti} c'erano già e non sono state toccate.` : "Le trovi in Contabilità › Scadenzario, segnate «da Mexal»." });
      setLetto(null);
      onImportate?.();
    } catch (e) { errore(e); } finally { setLavoro(false); }
  };

  const conti = new Set(anagrafiche.map((a) => a.codice_mexal).filter(Boolean));
  const senzaScheda = letto ? [...new Map(letto.rate.filter((r) => !conti.has(r.conto)).map((r) => [r.conto, r.nome])).entries()] : [];
  const chi = letto?.verso === "pagamento" ? "fornitori" : "clienti";

  return (
    <div className="border-2 border-ink/20 rounded-sm bg-paper p-4 space-y-2 max-w-3xl">
      <h3 className="font-semibold">Partite aperte da Mexal</h3>
      <p className="text-sm text-muted-foreground">
        Le rate ancora da incassare e da pagare al momento del passaggio. In Mexal: Contabilità › Stampe › Stampa scadenzario (clienti, poi fornitori), «solo rate da pagare», stampa su Excel.
        Carica qui il file: vedi prima cosa contiene, poi decidi se portarlo nello scadenzario. Entrano nello Scadenzario insieme alle altre, segnate «da Mexal», senza voce in Contabilità; la stessa rata non entra due volte.
      </p>
      {puoScrivere && (
        <>
          <input ref={scegli} type="file" accept=".xml,.xls" className="hidden" onChange={(e) => leggi(e.target.files?.[0])} />
          <Button variant="outline" onClick={() => scegli.current?.click()}><FileUp className="w-4 h-4 mr-1" /> Carica la stampa dello scadenzario</Button>
        </>
      )}

      <Dialog open={letto !== null} onOpenChange={(o) => { if (!o && !lavoro) setLetto(null); }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Scadenzario {chi} di Mexal{letto?.data_stampa ? `, stampato il ${dataIt(letto.data_stampa)}` : ""}</DialogTitle></DialogHeader>
          {letto && (
            <div className="space-y-3 text-sm">
              <Table>
                <TableHeader><TableRow><TableHead>Scadenza nell'anno</TableHead><TableHead className="text-right">Rate</TableHead><TableHead className="text-right">Importo</TableHead></TableRow></TableHeader>
                <TableBody>
                  {ratePerAnno(letto.rate).map((a) => <TableRow key={a.anno}><TableCell className="font-semibold">{a.anno}</TableCell><TableCell className="text-right tabular-nums">{a.numero}</TableCell><TableCell className="text-right tabular-nums">{eur(a.importo)}</TableCell></TableRow>)}
                  <TableRow><TableCell className="font-semibold">Totale</TableCell><TableCell className="text-right tabular-nums font-semibold">{letto.rate.length}</TableCell><TableCell className="text-right tabular-nums font-semibold">{eur(letto.totale)}</TableCell></TableRow>
                </TableBody>
              </Table>
              {letto.quadra
                ? <p className="text-emerald-800">Il totale coincide con quello stampato da Mexal.</p>
                : <p className="border border-destructive text-destructive rounded-sm px-3 py-2"><TriangleAlert className="w-4 h-4 inline mr-1" /> Il totale letto ({eur(letto.totale)}) non coincide con quello stampato da Mexal ({letto.totale_stampa == null ? "assente" : eur(letto.totale_stampa)}): il file non è stato letto per intero, non importarlo.</p>}
              <p className="text-muted-foreground">Guarda le rate degli anni passati: se sono partite mai chiuse e non crediti o debiti veri, sistemale in Mexal e ristampa prima di importare.</p>
              {chiuseInMexal.length > 0 && (
                <div data-chiuse-in-mexal className="border border-amber-600/50 bg-amber-50 text-amber-900 rounded-sm px-3 py-2 space-y-1">
                  <p className="font-semibold">{chiuseInMexal.length} rate non sono più aperte in Mexal ({eur(chiuseInMexal.reduce((s, r) => s + r.importo, 0))})</p>
                  <p className="text-xs">Sono nello scadenzario ma in questa stampa non ci sono più: in Mexal sono state {letto.verso === "incasso" ? "incassate" : "pagate"} o spostate di data. Chiudile solo se la stampa è completa, senza filtri su {chi}, date o tipo di pagamento.</p>
                  <ul className="max-h-40 overflow-y-auto text-xs tabular-nums">
                    {chiuseInMexal.map((r) => <li key={r.id}>{dataIt(r.data_scadenza)} · {r.intestatario ?? "—"} · {r.riferimento ?? ""} · {eur(r.importo)}</li>)}
                  </ul>
                  {chiedeChiusura
                    ? <p className="flex items-center gap-2">Chiudere {chiuseInMexal.length} rate? Restano in archivio. <Button size="sm" variant="destructive" disabled={lavoro} onClick={chiudi}>Sì, chiudile</Button><Button size="sm" variant="ghost" disabled={lavoro} onClick={() => setChiedeChiusura(false)}>No</Button></p>
                    : <Button size="sm" variant="outline" disabled={lavoro} onClick={() => setChiedeChiusura(true)}>Chiudi le {chiuseInMexal.length} rate non più aperte in Mexal</Button>}
                </div>
              )}
              {senzaScheda.length > 0 && (
                <div className="border border-amber-600/50 bg-amber-50 text-amber-900 rounded-sm px-3 py-2">
                  <p className="font-semibold">{senzaScheda.length} {chi} senza scheda nel Gestionale</p>
                  <p className="text-xs">Le rate entrano lo stesso, con il nome di Mexal, ma senza collegamento alla scheda. Meglio importare prima le anagrafiche.</p>
                  <ul className="mt-1 max-h-32 overflow-y-auto text-xs">{senzaScheda.map(([conto, nome]) => <li key={conto}><span className="font-mono">{conto}</span> {nome}</li>)}</ul>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={lavoro} onClick={() => setLetto(null)}>Chiudi senza importare</Button>
            <Button data-f10 disabled={lavoro || !letto || !letto.quadra || letto.rate.length === 0} onClick={importa}>{lavoro && <Loader2 className="w-4 h-4 mr-1 animate-spin" />} Porta {letto?.rate.length ?? 0} rate nello scadenzario</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
