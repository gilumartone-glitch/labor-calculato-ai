import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Link2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { eur } from "@/lib/format";
import { parseBankAmount } from "@/lib/bank-reconciliation";
import { candidatiCassa, chiudiSaldati, collegaResiduo, raggruppaResidui, togliCopie, type CassaCandidata, type GruppoResiduo, type ResiduoMovement } from "@/lib/residui";

type Filtro = "tutti" | "saldati" | "aperti" | "doppi";
type Props<M extends ResiduoMovement> = {
  year: number;
  movements: M[];
  /** Applica una modifica all'elenco dei movimenti dell'anno aperto. */
  onChange: (change: (movements: M[]) => M[]) => void;
  /** Legge i movimenti dell'anno precedente, senza modificarli. */
  loadPrevious: () => Promise<M[]>;
  onClose: () => void;
};

const dataIt = (d: string) => d.slice(0, 10).split("-").reverse().join("/");
const MAX_RIGHE = 150;

export function ResiduiDialog<M extends ResiduoMovement>({ year, movements, onChange, loadPrevious, onClose }: Props<M>) {
  const prima = year - 1;
  const [precedenti, setPrecedenti] = useState<M[] | null>(null);
  const [errore, setErrore] = useState(false);
  const [filtro, setFiltro] = useState<Filtro>("tutti");
  const [cerca, setCerca] = useState("");
  const [apertoId, setApertoId] = useState<string | null>(null);
  const [cercaCassa, setCercaCassa] = useState("");
  const [scelte, setScelte] = useState<string[]>([]);
  const [importo, setImporto] = useState("");

  useEffect(() => {
    let annullato = false;
    loadPrevious().then((list) => { if (!annullato) setPrecedenti(list); }).catch(() => { if (!annullato) setErrore(true); });
    return () => { annullato = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const gruppi = useMemo(() => raggruppaResidui(movements, precedenti ?? []), [movements, precedenti]);
  const saldati = gruppi.filter((g) => g.stato === "saldato");
  const copie = gruppi.reduce((n, g) => n + g.copie.length - 1, 0);
  const aperto = gruppi.find((g) => g.origineId === apertoId) ?? null;
  const cassa = useMemo<CassaCandidata<M>[]>(() => [
    ...movements.map((m) => ({ ...m, anno: year })),
    ...(precedenti ?? []).map((m) => ({ ...m, anno: prima })),
  ], [movements, precedenti, year, prima]);

  const visibili = gruppi.filter((g) => {
    if (filtro === "saldati" && g.stato !== "saldato") return false;
    if (filtro === "aperti" && g.stato === "saldato") return false;
    if (filtro === "doppi" && g.copie.length < 2) return false;
    return g.descrizione.toLocaleLowerCase("it-IT").includes(cerca.trim().toLocaleLowerCase("it-IT"));
  });

  const verbo = (g: GruppoResiduo) => (g.tipo === "entrata" ? "incassare" : "pagare");
  const statoTesto = (g: GruppoResiduo<M>) => {
    const dove = g.origineNellAnnoCorrente ? year : prima;
    if (g.stato === "saldato") return g.origine ? `Già ${g.tipo === "entrata" ? "incassato" : "pagato"} il ${dataIt(g.origine.date)}` : `Già in cassa nel ${year}`;
    if (g.stato === "parziale") return `Nel ${dove} restano ${eur(g.restaOrigine)}`;
    if (g.stato === "assente") return `La voce non c’è più nel ${prima}`;
    return `Ancora da ${verbo(g)} nel ${dove}`;
  };

  const apri = (g: GruppoResiduo<M>) => {
    setApertoId(g.origineId);
    setCercaCassa(g.descrizione.split(/\s+/).slice(0, 2).join(" "));
    const origineInCassa = g.origine?.status === "cassa" ? g.origine : null;
    setScelte(origineInCassa ? [origineInCassa.id] : []);
    setImporto(String(g.stato === "parziale" ? Math.round((g.importo - g.restaOrigine) * 100) / 100 : g.importo));
  };

  const candidati = aperto ? candidatiCassa(aperto, cassa, cercaCassa) : [];
  const valore = parseBankAmount(importo);
  const resta = aperto ? Math.round((aperto.importo - valore) * 100) / 100 : 0;
  const valido = !!aperto && Number.isFinite(valore) && valore > 0 && resta >= -0.005;

  const scegli = (c: CassaCandidata<M>, attiva: boolean) => {
    if (!aperto) return;
    const next = attiva ? [...scelte, c.id] : scelte.filter((id) => id !== c.id);
    setScelte(next);
    const somma = cassa.filter((x) => next.includes(x.id)).reduce((s, x) => s + x.amount, 0);
    if (next.length > 0) setImporto(String(Math.round(Math.min(somma, aperto.importo) * 100) / 100));
  };

  const collega = () => {
    if (!aperto || !valido) return;
    const g = aperto;
    try {
      onChange((list) => collegaResiduo(list, g, valore));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Non riesco a collegare il residuo.");
      return;
    }
    toast.success(resta > 0.005 ? `${g.descrizione}: restano ${eur(resta)} da ${verbo(g)}` : `${g.descrizione}: residuo chiuso`);
    setApertoId(null);
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{aperto ? `Collega ${aperto.tipo === "entrata" ? "un incasso" : "un pagamento"}` : `Residui riportati dal ${prima}`}</DialogTitle>
          <DialogDescription>
            {aperto
              ? "Scegli la voce di cassa che ha già saldato questo residuo. Non viene creata nessuna nuova voce di cassa: il residuo esce dalla competenza per l’importo collegato."
              : `Importi che nel ${prima} erano ancora da incassare o da pagare. Qui li colleghi a incassi e pagamenti già registrati, senza doppie voci. Ogni modifica si annulla con «Annulla».`}
          </DialogDescription>
        </DialogHeader>

        {errore ? <p role="alert" className="text-base text-destructive">Non riesco a leggere il {prima}. Chiudi e riprova.</p>
          : precedenti === null ? <p className="flex items-center gap-2 text-base"><Loader2 className="h-5 w-5 animate-spin" />Leggo il {prima}…</p>
          : aperto ? (
            <div className="space-y-4">
              <Button variant="ghost" size="sm" onClick={() => setApertoId(null)}><ArrowLeft className="h-4 w-4" />Torna ai residui</Button>
              <div className="border-y border-border py-3 text-base">
                <div className="flex flex-wrap justify-between gap-2 text-lg font-semibold"><span className="break-words">{aperto.descrizione}</span><span className="font-mono">{eur(aperto.importo)}</span></div>
                <p className="text-muted-foreground">Da {verbo(aperto)} · {statoTesto(aperto)}{aperto.copie.length > 1 ? ` · riportato ${aperto.copie.length} volte: le copie vengono tolte insieme` : ""}</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="residui-cerca-cassa" className="text-base">Cerca nella cassa del {prima} e del {year}</Label>
                <Input id="residui-cerca-cassa" value={cercaCassa} onChange={(e) => setCercaCassa(e.target.value)} placeholder="Nome o numero fattura" />
              </div>
              <div className="max-h-64 overflow-y-auto border-y border-border">
                {candidati.map((c) => (
                  <label key={`${c.anno}-${c.id}`} className="flex cursor-pointer items-start gap-3 border-b border-border py-3 text-base last:border-b-0">
                    <Checkbox aria-label={`Collega ${c.description} del ${dataIt(c.date)}`} checked={scelte.includes(c.id)} onCheckedChange={(v) => scegli(c, !!v)} />
                    <span className="min-w-0 flex-1 break-words">{c.description}<span className="block text-muted-foreground">{dataIt(c.date)}{c.invoiceNumber ? ` · Fatt. ${c.invoiceNumber}` : ""}{c.id === aperto.origineId ? ` · è la voce d’origine` : ""}</span></span>
                    <strong className="shrink-0 font-mono">{eur(c.amount)}</strong>
                  </label>
                ))}
                {candidati.length === 0 && <p className="py-4 text-base text-muted-foreground">Nessuna voce di cassa trovata con questo nome. Se {aperto.tipo === "entrata" ? "l’incasso" : "il pagamento"} non è ancora registrato, chiudi e metti il residuo come pagato dal mese.</p>}
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-2"><Label htmlFor="residui-importo" className="text-base">Importo collegato</Label><Input id="residui-importo" inputMode="decimal" className="w-40 font-mono" value={importo} onChange={(e) => setImporto(e.target.value)} /></div>
                <p className="pb-2 text-base">{!valido ? <span className="text-destructive">L’importo deve essere tra 0 e {eur(aperto.importo)}.</span> : resta > 0.005 ? <>Restano <strong>{eur(resta)}</strong> da {verbo(aperto)}.</> : <strong>Il residuo viene chiuso.</strong>}</p>
              </div>
              <Button className="w-full" disabled={!valido || scelte.length === 0} onClick={collega}><Link2 className="h-4 w-4" />{scelte.length === 0 ? "Scegli una voce di cassa" : resta > 0.005 ? "Collega e lascia la differenza" : "Collega e chiudi il residuo"}</Button>
            </div>
          ) : (
            <div className="space-y-4">
              {(saldati.length > 0 || copie > 0) && (
                <div className="space-y-3 border-y border-border py-3 text-base">
                  {saldati.length > 0 && <div className="flex flex-wrap items-center justify-between gap-2"><span><strong>{saldati.length}</strong> residui risultano già saldati ({eur(saldati.reduce((s, g) => s + g.importo, 0))}).</span><Button size="sm" variant="outline" onClick={() => { const n = saldati.length; onChange((list) => chiudiSaldati(list, raggruppaResidui(list, precedenti))); toast.success(`${n} residui già saldati chiusi`); }}>Chiudi i già saldati</Button></div>}
                  {copie > 0 && <div className="flex flex-wrap items-center justify-between gap-2"><span><strong>{copie}</strong> righe sono copie di un residuo già presente.</span><Button size="sm" variant="outline" onClick={() => { onChange((list) => togliCopie(list, raggruppaResidui(list, precedenti))); toast.success(`${copie} copie tolte`); }}>Togli le copie</Button></div>}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Input aria-label="Cerca tra i residui" className="max-w-xs" value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder="Cerca per nome" />
                {([["tutti", `Tutti (${gruppi.length})`], ["saldati", `Già saldati (${saldati.length})`], ["aperti", `Aperti (${gruppi.length - saldati.length})`], ["doppi", "Con copie"]] as [Filtro, string][]).map(([k, label]) => (
                  <Button key={k} size="sm" variant={filtro === k ? "default" : "outline"} aria-pressed={filtro === k} onClick={() => setFiltro(k)}>{label}</Button>
                ))}
              </div>
              <div className="border-y border-border">
                {visibili.slice(0, MAX_RIGHE).map((g) => (
                  <div key={g.origineId} className="flex flex-wrap items-center gap-3 border-b border-border py-3 text-base last:border-b-0">
                    <div className="min-w-0 flex-1">
                      <div className="break-words font-semibold">{g.descrizione || "(senza nome)"}</div>
                      <div className="text-muted-foreground">Da {verbo(g)} · {statoTesto(g)}{g.copie.length > 1 ? ` · ${g.copie.length} righe uguali` : ""}</div>
                    </div>
                    <strong className="shrink-0 font-mono">{eur(g.importo)}</strong>
                    <Button size="sm" variant="outline" aria-label={`Collega ${g.descrizione} ${eur(g.importo)}`} onClick={() => apri(g)}><Link2 className="h-4 w-4" />Collega</Button>
                  </div>
                ))}
                {visibili.length === 0 && <p className="py-6 text-center text-base text-muted-foreground">Nessun residuo da mostrare.</p>}
              </div>
              {visibili.length > MAX_RIGHE && <p className="text-base text-muted-foreground">Mostro i primi {MAX_RIGHE} di {visibili.length}: usa la ricerca per trovare gli altri.</p>}
            </div>
          )}
      </DialogContent>
    </Dialog>
  );
}
