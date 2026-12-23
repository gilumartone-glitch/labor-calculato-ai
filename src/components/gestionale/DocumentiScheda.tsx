import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, FilePlus2, FileText, Loader2, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { usePermissions } from "@/hooks/usePermissions";
import { toast } from "@/hooks/use-toast";
import { cambiaNumeroData, numeroDocumento } from "@/lib/gestionale/documenti";
import { documentiCorrenti, documentiDellaScheda, numeroConData, ordineDaPreventivo, type DocumentoScheda } from "@/lib/gestionale/da-progettazione";
import { EVENTO_DOCUMENTI_SCHEDA, avvisaDocumentiScheda, chiediDocumentoCliente, schedaAttivaId } from "@/lib/apri-documento-cliente";

const dataIt = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const NOME = { preventivo: "Preventivo", ordine: "Ordine" } as const;

/**
 * Progettazione, sotto l'intestazione: il preventivo e la conferma d'ordine della scheda, coi numeri del
 * Gestionale (presi in ordine, da soli) e la data. Numero e data si possono correggere; dal preventivo si
 * passa all'ordine, e l'ordine è quello che serve per mandare il lavoro al Flow.
 * `vecchi`: i numeri scritti a mano quando i documenti si facevano in Passepartout, per le schede di allora.
 */
export const DocumentiScheda = ({ onNumeri, vecchi }: {
  onNumeri: (n: { preventivo: string; ordine: string }) => void;
  vecchi: { preventivo: string; ordine: string };
}) => {
  const { can } = usePermissions();
  const navigate = useNavigate();
  const [draftId, setDraftId] = useState<string | null>(schedaAttivaId);
  const [docs, setDocs] = useState<DocumentoScheda[] | null>(null);
  const [occupato, setOccupato] = useState(false);
  const [correggi, setCorreggi] = useState<DocumentoScheda | null>(null);
  const [numero, setNumero] = useState("");
  const [data, setData] = useState("");
  const leggere = can("gestionale", "read");
  const scrivere = can("gestionale", "write");

  const carica = useCallback(() => {
    const id = schedaAttivaId();
    setDraftId(id);
    if (!id || !leggere) { setDocs([]); return; }
    documentiDellaScheda(id).then((d) => { if (schedaAttivaId() === id) setDocs(d); }).catch(() => setDocs([]));
  }, [leggere]);

  useEffect(() => {
    carica();
    const eventi = ["officina:draft-state-loaded", EVENTO_DOCUMENTI_SCHEDA, "focus"];
    eventi.forEach((e) => window.addEventListener(e, carica));
    return () => eventi.forEach((e) => window.removeEventListener(e, carica));
  }, [carica]);

  const { preventivo, ordine } = documentiCorrenti(docs ?? []);
  const nPreventivo = preventivo ? numeroConData(preventivo) : "";
  const nOrdine = ordine ? numeroConData(ordine) : "";
  // i numeri veri della scheda vanno dove servono (commessa nel Flow) senza riscriverli a mano
  useEffect(() => { if (docs && (nPreventivo || nOrdine)) onNumeri({ preventivo: nPreventivo, ordine: nOrdine }); }, [docs, nPreventivo, nOrdine]); // eslint-disable-line react-hooks/exhaustive-deps

  const errore = (e: unknown) => toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
  const inOrdine = async () => {
    if (!preventivo) return;
    setOccupato(true);
    try {
      const o = await ordineDaPreventivo(preventivo.id);
      toast({ title: `Conferma d'ordine n. ${numeroDocumento(o)}`, description: `Nata dal preventivo n. ${numeroDocumento(preventivo)}: ora il lavoro si può mandare al Flow.` });
    } catch (e) { errore(e); }
    setOccupato(false); avvisaDocumentiScheda();
  };
  const apriCorreggi = (d: DocumentoScheda) => { setCorreggi(d); setNumero(String(d.numero ?? "")); setData(d.data.slice(0, 10)); };
  const salvaCorreggi = async () => {
    if (!correggi) return;
    const n = Number(numero);
    if (!Number.isInteger(n) || n < 1) { toast({ title: "Numero non valido", description: "Scrivi un numero intero, da 1 in su.", variant: "destructive" }); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) { toast({ title: "Manca la data", variant: "destructive" }); return; }
    setOccupato(true);
    try {
      const d = await cambiaNumeroData(correggi.id, n, data);
      toast({ title: `${NOME[correggi.tipo]} n. ${numeroDocumento(d)} del ${dataIt(d.data)}` });
      setCorreggi(null);
    } catch (e) { errore(e); }
    setOccupato(false); avvisaDocumentiScheda();
  };

  const voce = (tipo: "preventivo" | "ordine", d: DocumentoScheda | null, vecchio: string) => (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <span className="font-semibold">{NOME[tipo]}</span>
      {d ? (
        <>
          <span className="inline-flex items-center gap-1.5 rounded-sm border-2 border-ink/20 bg-background px-2.5 py-1.5 text-base tabular-nums">
            <FileText className="w-4 h-4 shrink-0" />
            {d.numero == null ? <>in bozza · {dataIt(d.data)}</> : <><b>n. {numeroDocumento(d)}</b> del {dataIt(d.data)}</>}
          </span>
          {d.numero != null && scrivere && (
            <Button size="sm" variant="outline" disabled={occupato} onClick={() => apriCorreggi(d)} title="Correggi numero e data"><Pencil className="w-3.5 h-3.5 mr-1" /> Cambia</Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => navigate(`/gestionale?doc=${d.id}`)} title={d.numero == null ? "Aprilo nel Gestionale per confermarlo: lì prende il numero" : "Apri nel Gestionale"}>Apri</Button>
        </>
      ) : vecchio ? (
        <span className="rounded-sm border-2 border-ink/20 bg-background px-2.5 py-1.5 text-base" title="Numero scritto a mano, da Passepartout">{vecchio}</span>
      ) : (
        <span className="text-muted-foreground">non ancora fatto</span>
      )}
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-7xl px-3 sm:px-6 lg:px-8 pt-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-2 border-primary bg-primary/10 rounded-sm px-4 py-3">
        <span className="font-display text-base font-semibold text-ink">Documenti</span>
        {docs === null ? <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" /> : (
          <>
            {voce("preventivo", preventivo, vecchi.preventivo)}
            {voce("ordine", ordine, vecchi.ordine)}
            <span className="ml-auto flex flex-wrap items-center gap-2">
              {scrivere && preventivo?.stato === "confermato" && !ordine && (
                <Button size="sm" disabled={occupato} onClick={inOrdine} title="Crea la conferma d'ordine dal preventivo: prende da sola il numero corrente degli ordini">
                  {occupato ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <ArrowRight className="w-4 h-4 mr-1" />} Trasforma in ordine
                </Button>
              )}
              {scrivere && draftId && !ordine && (
                <>
                  {!preventivo && <Button size="sm" variant="outline" onClick={() => chiediDocumentoCliente("preventivo")}><FilePlus2 className="w-4 h-4 mr-1" /> Crea preventivo</Button>}
                  <Button size="sm" variant="outline" onClick={() => chiediDocumentoCliente("ordine")} title="Conferma d'ordine direttamente, senza passare dal preventivo"><FilePlus2 className="w-4 h-4 mr-1" /> Crea ordine</Button>
                </>
              )}
              {!draftId && <span className="text-sm text-muted-foreground">Salva la scheda per fare preventivo e ordine.</span>}
              {draftId && !ordine && !vecchi.ordine && <span className="text-sm font-semibold text-destructive">Per il Flow serve l'ordine</span>}
            </span>
          </>
        )}
      </div>

      <Dialog open={!!correggi} onOpenChange={(o) => { if (!o && !occupato) setCorreggi(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Correggi numero e data</DialogTitle></DialogHeader>
          {correggi && (
            <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void salvaCorreggi(); }}>
              <p className="text-sm text-muted-foreground">
                {NOME[correggi.tipo]} n. {numeroDocumento(correggi)} del {dataIt(correggi.data)}. Il numero lo dà il Gestionale in ordine: cambialo solo se serve.
                I prossimi documenti continuano dal numero più alto.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div><Label htmlFor="correggi-numero">Numero</Label><Input id="correggi-numero" autoFocus inputMode="numeric" value={numero} onChange={(e) => setNumero(e.target.value.replace(/\D/g, ""))} /></div>
                <div><Label htmlFor="correggi-data">Data</Label><Input id="correggi-data" type="date" value={data} onChange={(e) => setData(e.target.value)} /></div>
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" disabled={occupato} onClick={() => setCorreggi(null)}>Annulla</Button>
                <Button type="submit" disabled={occupato}>{occupato && <Loader2 className="w-4 h-4 mr-1 animate-spin" />} Salva</Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};
