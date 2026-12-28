import { useCallback, useEffect, useMemo, useState } from "react";
import { Link2, Loader2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { associaFatturaDdt, chiudiRicevuta, ddtDaAssociare, fattureDaAssociare, registraFatturaRicevuta, type DdtDaAssociare, type FatturaDaAssociare } from "@/lib/gestionale/sdi";

const eur = (n: number) => n.toLocaleString("it-IT", { style: "currency", currency: "EUR" });
const dataIt = (d: string | null) => (d ? d.split("-").reverse().join("/") : "—");
const errore = (e: unknown) => toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" });

/**
 * Documenti › Entrata › Da associare: le fatture dei fornitori arrivate mentre quel fornitore ha DDT in entrata senza fattura.
 * Non si registrano da sole: l'operatore sceglie quali DDT copre la fattura, e la fattura fornitore nasce con le loro righe.
 */
export const FattureDaAssociare = ({ puoScrivere, onApriDocumento, onCambiato }: { puoScrivere: boolean; onApriDocumento: (id: string) => void; onCambiato?: (quante: number) => void }) => {
  const [fatture, setFatture] = useState<FatturaDaAssociare[] | null | undefined>(undefined);
  const [aperta, setAperta] = useState<FatturaDaAssociare | null>(null);
  const [ddt, setDdt] = useState<DdtDaAssociare[] | null>(null);
  const [scelti, setScelti] = useState<Set<string>>(new Set());
  const [lavoro, setLavoro] = useState(false);
  const [diverso, setDiverso] = useState<{ ddt: number; fattura: number } | null>(null);

  const carica = useCallback(async () => {
    try { const l = await fattureDaAssociare(); setFatture(l); onCambiato?.(l?.length ?? 0); } catch (e) { errore(e); setFatture([]); }
  }, [onCambiato]);
  useEffect(() => { void carica(); }, [carica]);

  const apri = async (f: FatturaDaAssociare) => {
    setAperta(f); setDdt(null); setScelti(new Set()); setDiverso(null);
    try { const l = await ddtDaAssociare(f.storica_id); setDdt(l); setScelti(new Set(l.length === 1 ? [l[0].id] : [])); } catch (e) { errore(e); setDdt([]); }
  };
  const totaleScelti = useMemo(() => (ddt ?? []).filter((d) => scelti.has(d.id)).reduce((t, d) => t + d.totale, 0), [ddt, scelti]);
  const differenza = aperta ? Math.round((totaleScelti - aperta.totale) * 100) / 100 : 0;

  const associa = async (forza: boolean) => {
    if (!aperta) return;
    setLavoro(true);
    try {
      const e = await associaFatturaDdt(aperta.storica_id, [...scelti], forza);
      if (e.esito === "totale_diverso") { setDiverso({ ddt: e.totale_ddt, fattura: e.totale_fattura }); return; }
      toast({ title: `Fattura fornitore n. ${e.numero}/${e.anno} registrata`, description: e.avviso ?? `Associata a ${scelti.size} DDT, con le scadenze nello Scadenzario e in Contabilità.` });
      setAperta(null); await carica(); onApriDocumento(e.documento_id);
    } catch (e) { errore(e); } finally { setLavoro(false); }
  };
  const senzaDdt = async (f: FatturaDaAssociare) => {
    setLavoro(true);
    try {
      const e = await registraFatturaRicevuta(f.storica_id, null, true);
      if (e.esito === "registrata") toast({ title: "Fattura registrata senza DDT", description: e.avviso ?? "Con una riga per aliquota IVA e le sue scadenze." });
      else toast({ title: "Non registrata", description: e.motivo ?? "Va registrata a mano.", variant: "destructive" });
      setAperta(null); await carica();
    } catch (e) { errore(e); } finally { setLavoro(false); }
  };
  const fattaAMano = async (f: FatturaDaAssociare) => { try { await chiudiRicevuta(f.storica_id); await carica(); } catch (e) { errore(e); } };

  if (fatture === undefined) return <div className="grid place-items-center py-10"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>;
  if (fatture === null) return <p className="text-sm border-2 border-amber-600 bg-amber-50 text-amber-900 rounded-sm px-3 py-2 max-w-3xl"><TriangleAlert className="w-4 h-4 inline mr-1" /> L'associazione delle fatture ai DDT non è ancora attiva sul server.</p>;

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground max-w-4xl">Fatture arrivate di fornitori che hanno DDT in entrata senza fattura. Non si registrano da sole: scegli i DDT che ogni fattura copre, e la fattura fornitore nasce con le loro righe.</p>
      {fatture.length === 0 ? <p className="text-sm border-2 border-ink/20 bg-paper rounded-sm p-8 text-center text-muted-foreground">Nessuna fattura da associare.</p> : (
        <div className="border-2 border-amber-600 bg-paper rounded-sm overflow-x-auto">
          <Table>
            <TableHeader><TableRow><TableHead>Data</TableHead><TableHead>Numero</TableHead><TableHead>Fornitore</TableHead><TableHead className="text-right">Totale</TableHead><TableHead>Avviso</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {fatture.map((f) => (
                <TableRow key={f.storica_id}>
                  <TableCell className="tabular-nums whitespace-nowrap">{dataIt(f.data)}</TableCell>
                  <TableCell className="font-semibold">{f.numero}</TableCell>
                  <TableCell>{f.controparte}</TableCell>
                  <TableCell className="text-right tabular-nums whitespace-nowrap">{eur(f.totale)}</TableCell>
                  <TableCell className="text-xs text-amber-900">{f.motivo}</TableCell>
                  <TableCell className="text-right whitespace-nowrap space-x-1">
                    {puoScrivere && <Button size="sm" onClick={() => apri(f)}><Link2 className="w-4 h-4 mr-1" /> Associa ai DDT</Button>}
                    {puoScrivere && <Button size="sm" variant="outline" onClick={() => fattaAMano(f)} title="L'ho già registrata a mano: toglila da questo elenco">Fatta a mano</Button>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {aperta && (
        <Dialog open onOpenChange={(o) => { if (!o && !lavoro) setAperta(null); }}>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
            <DialogHeader><DialogTitle>Associa la fattura n. {aperta.numero} di {aperta.controparte}</DialogTitle></DialogHeader>
            <p className="text-sm">Fattura del {dataIt(aperta.data)}, totale <b className="tabular-nums">{eur(aperta.totale)}</b>. Spunta i DDT in entrata che questa fattura copre.</p>
            {ddt === null ? <div className="grid place-items-center py-8"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
              : ddt.length === 0 ? <p className="text-sm border-2 border-ink/20 rounded-sm p-4">Questo fornitore non ha più DDT senza fattura. Puoi registrare la fattura senza DDT.</p> : (
                <div className="border-2 border-ink/20 rounded-sm overflow-x-auto">
                  <Table>
                    <TableHeader><TableRow><TableHead className="w-8" /><TableHead>DDT nostro</TableHead><TableHead>DDT del fornitore</TableHead><TableHead>Righe</TableHead><TableHead className="text-right">Imponibile</TableHead><TableHead className="text-right">Totale</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {ddt.map((d) => (
                        <TableRow key={d.id} className={scelti.has(d.id) ? "bg-dept-soft" : ""}>
                          <TableCell><input type="checkbox" aria-label={`Scegli il DDT ${d.numero}/${d.anno}`} checked={scelti.has(d.id)} onChange={(e) => { setDiverso(null); setScelti((p) => { const n = new Set(p); if (e.target.checked) n.add(d.id); else n.delete(d.id); return n; }); }} /></TableCell>
                          <TableCell className="whitespace-nowrap">n. {d.numero}/{d.anno} del {dataIt(d.data)}</TableCell>
                          <TableCell className="whitespace-nowrap">{d.riferimento_esterno ? `n. ${d.riferimento_esterno}` : "—"}{d.data_esterna ? ` del ${dataIt(d.data_esterna)}` : ""}</TableCell>
                          <TableCell className="tabular-nums">{d.righe}</TableCell>
                          <TableCell className="text-right tabular-nums">{eur(d.imponibile)}</TableCell>
                          <TableCell className="text-right tabular-nums font-medium">{eur(d.totale)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            <p className={`text-sm rounded-sm border-2 px-3 py-2 ${scelti.size === 0 ? "border-ink/20" : Math.abs(differenza) <= 0.02 ? "border-emerald-700 bg-emerald-50 text-emerald-900" : "border-amber-600 bg-amber-50 text-amber-900"}`} aria-live="polite">
              {scelti.size === 0 ? "Nessun DDT scelto." : <>DDT scelti: <b>{scelti.size}</b>, totale <b className="tabular-nums">{eur(totaleScelti)}</b> — {Math.abs(differenza) <= 0.02 ? "coincide con la fattura." : <>la fattura è {eur(aperta.totale)}: <b>{differenza > 0 ? "i DDT superano la fattura di " : "mancano "}{eur(Math.abs(differenza))}</b>.</>}</>}
            </p>
            {diverso && (
              <p className="text-sm border-2 border-destructive bg-destructive/10 rounded-sm px-3 py-2"><TriangleAlert className="w-4 h-4 inline mr-1" /> Non ho registrato niente: i DDT fanno {eur(diverso.ddt)}, la fattura {eur(diverso.fattura)}. Controlla i prezzi sui DDT o i DDT scelti; se la differenza è voluta (sconto, trasporto, arrotondamento) puoi registrare lo stesso e sistemare dopo.</p>
            )}
            <DialogFooter className="flex-wrap gap-2">
              <Button variant="outline" disabled={lavoro} onClick={() => setAperta(null)}>Annulla</Button>
              <Button variant="outline" disabled={lavoro} onClick={() => senzaDdt(aperta)} title="La fattura non riguarda merce dei DDT (servizi, trasporto…): si registra con una riga per aliquota IVA">Registra senza DDT</Button>
              {diverso && <Button variant="outline" disabled={lavoro || scelti.size === 0} onClick={() => associa(true)}>Registra lo stesso con questi DDT</Button>}
              <Button data-f10 disabled={lavoro || scelti.size === 0} onClick={() => associa(false)}>{lavoro && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}Associa e registra</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
};
