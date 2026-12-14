import { useMemo, useRef, useState } from "react";
import { FileUp, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { creaArticolo, creaVariante, rinominaArticolo } from "@/lib/gestionale/api";
import { eRotto, somigliano } from "@/lib/gestionale/correggi-accenti";
import { daCreare, leggiArticoliMexal, proponiArticoli, type ArticoloMexal } from "@/lib/gestionale/import-articoli-mexal";
import { leggiInventarioMexal, testoFileMexal } from "@/lib/gestionale/mexal-export";
import { CATEGORIA_LABEL, type Articolo, type Variante } from "@/lib/gestionale/types";

const errore = (e: unknown) => toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" });

/** Magazzino › Articoli e varianti: porta gli articoli di Mexal, con anteprima. Crea solo quello che manca, per codice. */
export const ImportaArticoliMexal = ({ articoli, varianti, onFatto }: { articoli: Articolo[]; varianti: Variante[]; onFatto: () => void }) => {
  const [mexal, setMexal] = useState<ArticoloMexal[] | null>(null);
  const [aMagazzino, setAMagazzino] = useState<Set<string> | null>(null);
  const [lavoro, setLavoro] = useState<string | null>(null);
  const scegli = useRef<HTMLInputElement>(null);
  const scegliInventario = useRef<HTMLInputElement>(null);

  const leggi = async (file: File | undefined) => {
    if (!file) return;
    try { setMexal(leggiArticoliMexal(await testoFileMexal(file))); setAMagazzino(null); } catch (e) { errore(e); } finally { if (scegli.current) scegli.current.value = ""; }
  };
  const leggiInventario = async (file: File | undefined) => {
    if (!file) return;
    try { setAMagazzino(new Set(leggiInventarioMexal(await testoFileMexal(file)).righe.map((r) => r.codice))); } catch (e) { errore(e); } finally { if (scegliInventario.current) scegliInventario.current.value = ""; }
  };

  const piano = useMemo(() => (mexal ? daCreare(proponiArticoli(mexal, aMagazzino ?? undefined), articoli.map((a) => a.codice), varianti.map((v) => v.codice)) : null), [mexal, aMagazzino, articoli, varianti]);

  const importa = async () => {
    if (!piano) return;
    const perCodice = new Map(articoli.map((a) => [a.codice.trim().toUpperCase(), a]));
    let fatte = 0;
    let corretti = 0;
    const falliti: string[] = [];
    try {
      for (const a of piano.articoli) {
        setLavoro(`${fatte} di ${piano.nuoveVarianti}`);
        try {
          const esistente = perCodice.get(a.codice.trim().toUpperCase());
          // un articolo che c'è già non si duplica; se il suo nome è rovinato dalla vecchia
          // lettura sbagliata, il file lo rimette a posto — ma solo se è lo stesso nome
          if (esistente && eRotto(esistente.nome) && !eRotto(a.nome) && somigliano(esistente.nome, a.nome)) {
            await rinominaArticolo(esistente.id, a.nome);
            corretti += 1;
          }
          const id = esistente?.id ?? (await creaArticolo({ codice: a.codice, nome: a.nome, categoria: a.categoria, um: a.um, note: a.note })).id;
          for (const v of a.varianti) {
            await creaVariante({ articolo_id: id, codice: v.codice, colore: v.colore, costo_um: v.costo_um, note: v.note });
            fatte += 1;
          }
        } catch (e) { falliti.push(`${a.codice}: ${e instanceof Error ? e.message : String(e)}`); }
      }
      toast({ title: `${fatte} varianti create${corretti ? `, ${corretti} nomi corretti` : ""}`, description: falliti.length > 0 ? `${falliti.length} articoli non creati: ${falliti.slice(0, 3).join(" · ")}` : "Le giacenze restano a zero: si caricano con l'inventario.", variant: falliti.length > 0 ? "destructive" : undefined });
      setMexal(null);
      onFatto();
    } finally { setLavoro(null); }
  };

  return (
    <>
      <input ref={scegli} type="file" accept=".xml,.xls" className="hidden" onChange={(e) => leggi(e.target.files?.[0])} />
      <input ref={scegliInventario} type="file" accept=".xml,.xls" className="hidden" onChange={(e) => leggiInventario(e.target.files?.[0])} />
      <Button size="sm" variant="outline" onClick={() => scegli.current?.click()} title="Carica la stampa «Anagrafica Articoli per Excel» di Mexal"><FileUp className="w-4 h-4 mr-1" /> Importa articoli da Mexal</Button>
      <Dialog open={mexal !== null} onOpenChange={(o) => { if (!o && !lavoro) setMexal(null); }}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Articoli di Mexal da portare nel Gestionale</DialogTitle></DialogHeader>
          {mexal && piano && (
            <div className="space-y-3 text-sm">
              <p>
                Nel file ci sono {mexal.length} articoli. {aMagazzino ? `Tengo solo i ${aMagazzino.size} presenti nell'inventario di Mexal.` : "Li propongo tutti."}
                {" "}Da creare: <b>{piano.nuoviArticoli}</b> articoli e <b>{piano.nuoveVarianti}</b> varianti; quelli con un codice già presente si saltano.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" disabled={lavoro !== null} onClick={() => scegliInventario.current?.click()}>Tieni solo quelli a magazzino (carica l'inventario di Mexal)</Button>
                {aMagazzino && <Button size="sm" variant="ghost" disabled={lavoro !== null} onClick={() => setAMagazzino(null)}>Torna a tutti</Button>}
              </div>
              <p className="text-muted-foreground">
                Ogni variante prende il codice di Mexal. I colori dello stesso materiale scritti come «NOME-numero_COLORE» diventano un solo articolo con più varianti; il resto resta un articolo per codice.
                Categoria e unità sono dedotte dalla descrizione: controllale. Gli articoli creati non si cancellano, si archiviano.
              </p>
              <div className="border border-ink/20 rounded-sm overflow-x-auto max-h-[45vh] overflow-y-auto">
                <Table>
                  <TableHeader><TableRow><TableHead>Articolo</TableHead><TableHead>Categoria</TableHead><TableHead>UM</TableHead><TableHead>Varianti (codice Mexal · colore)</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {piano.articoli.slice(0, 1000).map((a) => (
                      <TableRow key={a.codice}>
                        <TableCell><span className="font-mono text-xs">{a.codice}</span><br />{a.nome}{a.esiste && <span className="text-xs text-muted-foreground"> (articolo già presente)</span>}</TableCell>
                        <TableCell>{CATEGORIA_LABEL[a.categoria]}</TableCell>
                        <TableCell>{a.um}</TableCell>
                        <TableCell className="text-xs">{a.varianti.length === 1 && !a.varianti[0].colore ? <span className="font-mono">{a.varianti[0].codice}</span> : a.varianti.map((v) => `${v.codice} · ${v.colore ?? ""}`).join(", ")}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={lavoro !== null} onClick={() => setMexal(null)}>Chiudi senza importare</Button>
            <Button data-f10 disabled={lavoro !== null || !piano || piano.nuoveVarianti === 0} onClick={importa}>{lavoro ? <><Loader2 className="w-4 h-4 mr-1 animate-spin" /> {lavoro}</> : `Crea ${piano?.nuoveVarianti ?? 0} varianti`}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};
