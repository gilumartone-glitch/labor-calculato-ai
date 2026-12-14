import { useCallback, useEffect, useRef, useState } from "react";
import { FileUp, Loader2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { eur } from "@/lib/format";
import { leggiPrimaNotaMexal, type PrimaNotaMexal as Lettura, testoFileMexal } from "@/lib/gestionale/mexal-export";
import { anniPrimaNotaStorica, CAUSALI_MEXAL, importaPrimaNotaStorica, type AnnoStorico } from "@/lib/gestionale/prima-nota-storica";

const errore = (e: unknown) => toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
const dataIt = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");

/** La prima nota degli anni passati com'era in Mexal: si importa dalla stampa «Prima Nota Completa» e si consulta. */
export const PrimaNotaMexal = ({ puoScrivere }: { puoScrivere: boolean }) => {
  const [anni, setAnni] = useState<AnnoStorico[] | null | undefined>(undefined);
  const [letture, setLetture] = useState<{ nome: string; lettura: Lettura }[] | null>(null);
  const [lavoro, setLavoro] = useState<string | null>(null);
  const scegli = useRef<HTMLInputElement>(null);

  const caricaAnni = useCallback(() => anniPrimaNotaStorica().then(setAnni).catch(errore), []);
  useEffect(() => { void caricaAnni(); }, [caricaAnni]);

  const leggi = async (file: FileList | null) => {
    if (!file || file.length === 0) return;
    try { setLetture(await Promise.all(Array.from(file).map(async (f) => ({ nome: f.name, lettura: leggiPrimaNotaMexal(await testoFileMexal(f)) })))); }
    catch (e) { errore(e); } finally { if (scegli.current) scegli.current.value = ""; }
  };
  const quadra = (l: Lettura) => l.totali_stampa !== null && Math.abs(l.totali_stampa.dare - l.dare) < 0.005 && Math.abs(l.totali_stampa.avere - l.avere) < 0.005;
  const importa = async () => {
    if (!letture) return;
    try {
      let importate = 0, gia = 0;
      for (const l of letture) {
        const e = await importaPrimaNotaStorica(l.lettura, (fatte, totale) => setLavoro(`${l.nome}: ${fatte} di ${totale}`));
        importate += e.importate; gia += e.giaPresenti;
      }
      toast({ title: `${importate} registrazioni importate`, description: gia > 0 ? `${gia} c'erano già e non sono state toccate.` : undefined });
      setLetture(null);
      await caricaAnni();
    } catch (e) { errore(e); } finally { setLavoro(null); }
  };

  return (
    <div className="border-2 border-ink/20 rounded-sm bg-paper p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h3 className="font-semibold">Prima nota di Mexal</h3>
          <p className="text-sm text-muted-foreground">
            Tutte le registrazioni degli anni passati (fatture, incassi, pagamenti) com'erano in Mexal, In Mexal: Contabilità › Stampe › Stampa primanota › «Prima Nota Completa», un anno per volta, stampa su Excel.
            Una volta importati, incassi e pagamenti di cassa e banca compaiono in Contabilità › Prima nota insieme a quelli nuovi, divisi per anno e mese.
          </p>
        </div>
        {puoScrivere && (
          <>
            <input ref={scegli} type="file" multiple accept=".xml,.xls" className="hidden" onChange={(e) => leggi(e.target.files)} />
            <Button variant="outline" onClick={() => scegli.current?.click()}><FileUp className="w-4 h-4 mr-1" /> Carica le stampe della prima nota</Button>
          </>
        )}
      </div>
      {anni === null && <p className="text-sm border-2 border-amber-600 bg-amber-50 text-amber-900 rounded-sm px-3 py-2"><TriangleAlert className="w-4 h-4 inline mr-1" /> La prima nota di Mexal non è ancora attiva sul server: puoi leggere i file ma non salvarli.</p>}
      {anni && anni.length > 0 && (
        <>
          <Table className="max-w-2xl">
            <TableHeader><TableRow><TableHead>Anno</TableHead><TableHead className="text-right">Registrazioni</TableHead><TableHead className="text-right">Dare</TableHead><TableHead className="text-right">Avere</TableHead><TableHead className="text-right">Sbilanciate</TableHead></TableRow></TableHeader>
            <TableBody>{anni.map((a) => (
              <TableRow key={a.anno}><TableCell className="font-semibold">{a.anno}</TableCell><TableCell className="text-right tabular-nums">{a.registrazioni}</TableCell><TableCell className="text-right tabular-nums">{eur(a.dare)}</TableCell><TableCell className="text-right tabular-nums">{eur(a.avere)}</TableCell><TableCell className={`text-right tabular-nums ${a.sbilanciate ? "text-destructive font-semibold" : ""}`}>{a.sbilanciate}</TableCell></TableRow>
            ))}</TableBody>
          </Table>
        </>
      )}

      <Dialog open={letture !== null} onOpenChange={(o) => { if (!o && !lavoro) setLetture(null); }}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Prima nota trovata nei file</DialogTitle></DialogHeader>
          {letture && (
            <div className="space-y-3 text-sm">
              <Table>
                <TableHeader><TableRow><TableHead>File</TableHead><TableHead>Periodo</TableHead><TableHead className="text-right">Registrazioni</TableHead><TableHead className="text-right">Dare</TableHead><TableHead className="text-right">Avere</TableHead><TableHead /></TableRow></TableHeader>
                <TableBody>{letture.map((l) => (
                  <TableRow key={l.nome}><TableCell className="max-w-40 truncate">{l.nome}</TableCell><TableCell className="whitespace-nowrap">{dataIt(l.lettura.dal)} – {dataIt(l.lettura.al)}</TableCell><TableCell className="text-right tabular-nums">{l.lettura.registrazioni.length}</TableCell><TableCell className="text-right tabular-nums">{eur(l.lettura.dare)}</TableCell><TableCell className="text-right tabular-nums">{eur(l.lettura.avere)}</TableCell>
                    <TableCell className={quadra(l.lettura) ? "text-emerald-800" : "text-destructive"}>{quadra(l.lettura) ? "coincide con Mexal" : "NON coincide con i totali di Mexal"}</TableCell></TableRow>
                ))}</TableBody>
              </Table>
              {letture.some((l) => l.lettura.sbilanciate.length > 0) && (
                <div className="border border-amber-600/50 bg-amber-50 text-amber-900 rounded-sm px-3 py-2">
                  <p className="font-semibold">Registrazioni sbilanciate già in Mexal (dare diverso da avere)</p>
                  <ul className="text-xs mt-1">{letture.flatMap((l) => l.lettura.sbilanciate).map((s, i) => <li key={i}>{dataIt(s.data)} · {CAUSALI_MEXAL[s.causale] ?? s.causale} n. {s.numero_documento ?? "—"} · {s.righe[0]?.descrizione} · dare {eur(s.dare)}, avere {eur(s.avere)}</li>)}</ul>
                  <p className="text-xs mt-1">Si importano così come sono: conviene completarle in Mexal con il commercialista.</p>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={lavoro !== null} onClick={() => setLetture(null)}>Annulla</Button>
            <Button data-f10 disabled={lavoro !== null || !letture || anni === null || letture.some((l) => !quadra(l.lettura))} onClick={importa}>{lavoro ? <><Loader2 className="w-4 h-4 mr-1 animate-spin" /> {lavoro}</> : `Importa ${letture?.reduce((s, l) => s + l.lettura.registrazioni.length, 0) ?? 0} registrazioni`}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
