import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, FileUp, Loader2, Search, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { eur } from "@/lib/format";
import { leggiPrimaNotaMexal, type PrimaNotaMexal as Lettura } from "@/lib/gestionale/mexal-export";
import { anniPrimaNotaStorica, CAUSALI_MEXAL, elencoPrimaNotaStorica, importaPrimaNotaStorica, type AnnoStorico, type FiltroStorico, type RegistrazioneStorica } from "@/lib/gestionale/prima-nota-storica";

const errore = (e: unknown) => toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
const dataIt = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");
const TUTTI = "tutti";

/** La prima nota degli anni passati com'era in Mexal: si importa dalla stampa «Prima Nota Completa» e si consulta. */
export const PrimaNotaMexal = ({ puoScrivere }: { puoScrivere: boolean }) => {
  const [anni, setAnni] = useState<AnnoStorico[] | null | undefined>(undefined);
  const [filtro, setFiltro] = useState<FiltroStorico>({ anno: null, causale: "", cerca: "" });
  const [elenco, setElenco] = useState<{ voci: RegistrazioneStorica[]; totale: number }>({ voci: [], totale: 0 });
  const [aperta, setAperta] = useState<string | null>(null);
  const [letture, setLetture] = useState<{ nome: string; lettura: Lettura }[] | null>(null);
  const [lavoro, setLavoro] = useState<string | null>(null);
  const scegli = useRef<HTMLInputElement>(null);

  const caricaAnni = useCallback(() => anniPrimaNotaStorica().then(setAnni).catch(errore), []);
  useEffect(() => { void caricaAnni(); }, [caricaAnni]);
  const carica = useCallback(() => elencoPrimaNotaStorica(filtro).then(setElenco).catch(errore), [filtro]);
  useEffect(() => { const t = setTimeout(() => void carica(), 250); return () => clearTimeout(t); }, [carica]);

  const leggi = async (file: FileList | null) => {
    if (!file || file.length === 0) return;
    try { setLetture(await Promise.all(Array.from(file).map(async (f) => ({ nome: f.name, lettura: leggiPrimaNotaMexal(await f.text()) })))); }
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
      await Promise.all([caricaAnni(), carica()]);
    } catch (e) { errore(e); } finally { setLavoro(null); }
  };

  return (
    <div className="border-2 border-ink/20 rounded-sm bg-paper p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h3 className="font-semibold">Prima nota di Mexal</h3>
          <p className="text-sm text-muted-foreground">
            Tutte le registrazioni degli anni passati (fatture, incassi, pagamenti) com'erano in Mexal, da consultare. In Mexal: Contabilità › Stampe › Stampa primanota › «Prima Nota Completa», un anno per volta, stampa su Excel.
            Non entrano nella prima nota né nella Contabilità del Gestionale.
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
          <div className="flex flex-wrap items-end gap-2">
            <Select value={filtro.anno ? String(filtro.anno) : TUTTI} onValueChange={(v) => setFiltro({ ...filtro, anno: v === TUTTI ? null : Number(v) })}>
              <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value={TUTTI}>Tutti gli anni</SelectItem>{anni.map((a) => <SelectItem key={a.anno} value={String(a.anno)}>{a.anno}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={filtro.causale || TUTTI} onValueChange={(v) => setFiltro({ ...filtro, causale: v === TUTTI ? "" : v })}>
              <SelectTrigger className="w-56"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value={TUTTI}>Tutte le causali</SelectItem>{Object.entries(CAUSALI_MEXAL).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
            </Select>
            <div className="relative grow max-w-md">
              <Search className="w-4 h-4 absolute left-2 top-2.5 text-muted-foreground" />
              <Input className="pl-8" placeholder="Cerca per nome, conto, numero documento o protocollo" value={filtro.cerca} onChange={(e) => setFiltro({ ...filtro, cerca: e.target.value })} />
            </div>
            <span className="text-sm text-muted-foreground">{elenco.totale} registrazioni{elenco.totale > elenco.voci.length ? `, mostro le ${elenco.voci.length} più recenti` : ""}</span>
          </div>
          <div className="border border-ink/20 rounded-sm overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead /><TableHead>Data</TableHead><TableHead>Causale</TableHead><TableHead>Documento</TableHead><TableHead>Conti</TableHead><TableHead className="text-right">Importo</TableHead></TableRow></TableHeader>
              <TableBody>
                {elenco.voci.length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground py-6">Nessuna registrazione con questi filtri.</TableCell></TableRow>}
                {elenco.voci.map((v) => (
                  <Fragment key={v.id}>
                    <TableRow className="cursor-pointer" onClick={() => setAperta(aperta === v.id ? null : v.id)}>
                      <TableCell className="w-6">{aperta === v.id ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}</TableCell>
                      <TableCell className="tabular-nums whitespace-nowrap">{dataIt(v.data)}</TableCell>
                      <TableCell>{CAUSALI_MEXAL[v.causale] ?? v.causale_descrizione ?? v.causale}</TableCell>
                      <TableCell>{[v.numero_documento ? `n. ${v.numero_documento}` : "", v.data_documento ? `del ${dataIt(v.data_documento)}` : "", v.protocollo ?? ""].filter(Boolean).join(" ")}</TableCell>
                      <TableCell className="max-w-md truncate">{[...new Set(v.righe.map((r) => r.descrizione))].slice(0, 3).join(" · ")}</TableCell>
                      <TableCell className={`text-right tabular-nums ${v.dare !== v.avere ? "text-destructive font-semibold" : ""}`}>{eur(Math.max(v.dare, v.avere))}{v.dare !== v.avere && " ⚠"}</TableCell>
                    </TableRow>
                    {aperta === v.id && (
                      <TableRow><TableCell /><TableCell colSpan={5} className="bg-muted/30">
                        {v.descrizione && <p className="mb-1">{v.descrizione}</p>}
                        <table className="text-sm w-full max-w-2xl">
                          <thead><tr className="text-muted-foreground"><th className="text-left font-normal">Conto</th><th className="text-left font-normal">Descrizione</th><th className="text-right font-normal">Dare</th><th className="text-right font-normal">Avere</th></tr></thead>
                          <tbody>{v.righe.map((r, i) => <tr key={i}><td className="font-mono pr-3">{r.conto}</td><td>{r.descrizione}</td><td className="text-right tabular-nums">{r.dare ? eur(r.dare) : ""}</td><td className="text-right tabular-nums">{r.avere ? eur(r.avere) : ""}</td></tr>)}</tbody>
                        </table>
                        {v.iva.length > 0 && <p className="mt-1 text-muted-foreground">IVA: {v.iva.map((i) => `${i.aliquota}${/^\d+$/.test(i.aliquota) ? "%" : ""} su ${eur(i.imponibile)} = ${eur(i.imposta)}`).join(" · ")}</p>}
                        {v.dare !== v.avere && <p className="mt-1 text-destructive">Registrazione sbilanciata in Mexal: dare {eur(v.dare)}, avere {eur(v.avere)}.</p>}
                      </TableCell></TableRow>
                    )}
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          </div>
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
