import { useEffect, useMemo, useState } from "react";
import { Download, Loader2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import { eur } from "@/lib/format";
import { leggiAzienda } from "@/lib/gestionale/azienda";
import { autofatturaDelDocumento, creaAutofattura, datiDaSalvata, type AutofatturaSalvata } from "@/lib/gestionale/autofatture";
import {
  AZIENDA_VUOTA, controllaAutofattura, creaAutofatturaXml, nomeFileAutofattura, numeroAutofattura, TIPI_AUTOFATTURA, totaliAutofattura,
  type DatiAzienda, type RigaAutofattura, type TipoAutofattura,
} from "@/lib/gestionale/fattura-pa";
import { InvioSdiRiquadro } from "./InvioSdi";

const errore = (e: unknown) => toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
const oggi = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const dataIt = (iso: string) => iso.split("-").reverse().join("/");

export type FatturaEstera = {
  documentoId: string;
  fornitore: { ragione_sociale: string; nazione: string; partita_iva: string | null; indirizzo: string | null; citta: string | null };
  /** numero e data scritti sulla fattura del fornitore */
  numero: string;
  data: string;
  righe: { descrizione: string; imponibile: number }[];
};

/** Dalla fattura di un fornitore estero crea l'autofattura elettronica (TD17, TD18, TD19) da inviare allo SDI. */
export const AutofatturaDialog = ({ fattura, onClose }: { fattura: FatturaEstera | null; onClose: () => void }) => {
  const [azienda, setAzienda] = useState<DatiAzienda>(AZIENDA_VUOTA);
  const [fatta, setFatta] = useState<AutofatturaSalvata | null | undefined>(undefined);
  const [carico, setCarico] = useState(true);
  const [tipo, setTipo] = useState<TipoAutofattura>("TD17");
  const [data, setData] = useState(oggi());
  const [righe, setRighe] = useState<RigaAutofattura[]>([]);
  const [occupato, setOccupato] = useState(false);

  useEffect(() => {
    if (!fattura) return;
    setCarico(true);
    setData(oggi());
    setRighe(fattura.righe.filter((r) => r.imponibile !== 0).map((r) => ({ descrizione: r.descrizione, imponibile: r.imponibile, aliquota: 22, natura: null })));
    Promise.all([leggiAzienda(), autofatturaDelDocumento(fattura.documentoId)])
      .then(([a, f]) => { setAzienda(a); setFatta(f); })
      .catch(errore)
      .finally(() => setCarico(false));
  }, [fattura]);

  const dati = useMemo(() => (fattura ? { tipo, data, fornitore: fattura.fornitore, riferimento: { numero: fattura.numero, data: fattura.data }, righe } : null), [fattura, tipo, data, righe]);
  const controllo = useMemo(() => (dati ? controllaAutofattura(azienda, { ...dati, numero: 1, anno: Number(data.slice(0, 4)) || 0 }) : { errori: [], avvisi: [] }), [dati, azienda, data]);
  const totali = totaliAutofattura({ righe });

  const scarica = (a: AutofatturaSalvata) => {
    try {
      const d = datiDaSalvata(a);
      const url = URL.createObjectURL(new Blob([creaAutofatturaXml(azienda, d)], { type: "application/xml" }));
      const link = document.createElement("a"); link.href = url; link.download = nomeFileAutofattura(azienda, d); link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) { errore(e); }
  };
  const crea = async () => {
    if (!fattura || !dati) return;
    setOccupato(true);
    try {
      const nuova = await creaAutofattura(fattura.documentoId, dati);
      setFatta(nuova);
      toast({ title: `Autofattura n. ${numeroAutofattura(nuova)} creata`, description: "Ora si può inviare allo SDI da questa finestra." });
    } catch (e) { errore(e); } finally { setOccupato(false); }
  };
  const cambia = (i: number, pezzo: Partial<RigaAutofattura>) => setRighe((p) => p.map((r, n) => (n === i ? { ...r, ...pezzo } : r)));

  return (
    <Dialog open={fattura !== null} onOpenChange={(o) => { if (!o && !occupato) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Autofattura per acquisto dall'estero</DialogTitle></DialogHeader>
        {fattura && (carico ? <div className="grid place-items-center py-10"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div> : (
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">Fattura n. {fattura.numero || "—"} del {fattura.data ? dataIt(fattura.data) : "—"} di {fattura.fornitore.ragione_sociale} ({fattura.fornitore.nazione || "nazione mancante"}).</p>
            {fatta === undefined && <p className="border-2 border-amber-600 bg-amber-50 text-amber-900 rounded-sm px-3 py-2"><TriangleAlert className="w-4 h-4 inline mr-1" /> Le autofatture non sono ancora attive sul server.</p>}
            {fatta ? (
              <div className="border-2 border-ink/20 rounded-sm p-3 space-y-1">
                <p className="font-semibold">Autofattura n. {numeroAutofattura(fatta)} del {dataIt(fatta.data)} — {TIPI_AUTOFATTURA[fatta.tipo]}</p>
                <p>Imponibile {eur(fatta.imponibile)} · IVA {eur(fatta.imposta)} · Totale {eur(fatta.totale)}</p>
                <p className="text-muted-foreground">Già creata: non si modifica. Il file si può riscaricare quando serve.</p>
                <InvioSdiRiquadro riferimento={{ autofattura_id: fatta.id }}
                  file={() => { const d = datiDaSalvata(fatta); return { nome: nomeFileAutofattura(azienda, d), xml: creaAutofatturaXml(azienda, d) }; }} />
              </div>
            ) : (
              <>
                <div className="grid sm:grid-cols-[1fr_auto] gap-3">
                  <div>
                    <Label>Tipo di documento</Label>
                    <select className="h-9 w-full rounded-md border border-input bg-background px-2" value={tipo} onChange={(e) => setTipo(e.target.value as TipoAutofattura)}>
                      {(Object.keys(TIPI_AUTOFATTURA) as TipoAutofattura[]).map((t) => <option key={t} value={t}>{TIPI_AUTOFATTURA[t]}</option>)}
                    </select>
                  </div>
                  <div><Label>Data dell'autofattura</Label><Input type="date" value={data} onChange={(e) => setData(e.target.value)} /></div>
                </div>
                <p className="text-xs text-muted-foreground">Per le merci che passano dalla dogana non serve l'autofattura: vale la bolletta doganale. Tipo, aliquota e natura fateli confermare al commercialista.</p>
                <table className="w-full">
                  <thead><tr className="text-muted-foreground"><th className="text-left font-normal">Descrizione</th><th className="text-right font-normal">Imponibile</th><th className="text-right font-normal w-20">IVA %</th><th className="text-left font-normal w-24 pl-2">Natura</th></tr></thead>
                  <tbody>{righe.map((r, i) => (
                    <tr key={i}>
                      <td className="pr-2">{r.descrizione}</td>
                      <td className="text-right tabular-nums">{eur(r.imponibile)}</td>
                      <td><Input className="h-8 text-right" type="number" min={0} step="0.5" value={r.aliquota} onChange={(e) => cambia(i, { aliquota: Number(e.target.value) || 0 })} /></td>
                      <td className="pl-2"><Input className="h-8" placeholder="es. N3.4" disabled={r.aliquota !== 0} value={r.natura ?? ""} onChange={(e) => cambia(i, { natura: e.target.value.trim().toUpperCase() || null })} /></td>
                    </tr>
                  ))}</tbody>
                </table>
                <p className="text-right">Imponibile {eur(totali.imponibile)} · IVA {eur(totali.imposta)} · <b>Totale {eur(totali.totale)}</b></p>
                {controllo.errori.length > 0 && <ul className="border border-destructive text-destructive rounded-sm px-3 py-2 list-disc list-inside">{controllo.errori.map((e) => <li key={e}>{e}</li>)}</ul>}
                {controllo.avvisi.length > 0 && <ul className="border border-amber-600/50 bg-amber-50 text-amber-900 rounded-sm px-3 py-2 list-disc list-inside">{controllo.avvisi.map((e) => <li key={e}>{e}</li>)}</ul>}
              </>
            )}
          </div>
        ))}
        <DialogFooter>
          <Button variant="outline" data-esc disabled={occupato} onClick={onClose}>Chiudi</Button>
          {fatta
            ? <Button data-f10 onClick={() => scarica(fatta)}><Download className="w-4 h-4 mr-1" /> Scarica il file XML</Button>
            : <Button data-f10 disabled={carico || occupato || fatta === undefined || controllo.errori.length > 0} onClick={crea}>{occupato && <Loader2 className="w-4 h-4 mr-1 animate-spin" />} Crea l'autofattura e dai il numero</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
