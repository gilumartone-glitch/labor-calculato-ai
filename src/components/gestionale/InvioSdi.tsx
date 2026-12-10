import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { aggiornaInvioSdi, inviaSdi, inviiDi, invioCorrente, siPuoInviare, STATO_SDI, statoSdi, type InvioSdi, type Riferimento, type StatoSdi } from "@/lib/gestionale/sdi";

const errore = (e: unknown) => toast({ title: "Invio allo SDI", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
const TONO = { attesa: "border-amber-600 text-amber-800", bene: "border-emerald-700 text-emerald-800", male: "border-destructive text-destructive" } as const;
const quando = (iso: string) => new Date(iso).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Riquadro "Invio allo SDI" di un documento confermato: stato dell'ultimo invio, pulsante di invio con conferma, aggiornamento dello stato. */
export const InvioSdiRiquadro = ({ riferimento, file, bloccato, bozza }: { riferimento: Riferimento; file: () => { nome: string; xml: string }; bloccato?: boolean; bozza?: boolean }) => {
  const { can } = usePermissions();
  const puoScrivere = can("gestionale", "write");
  const [servizio, setServizio] = useState<StatoSdi | null>(null);
  const [invii, setInvii] = useState<InvioSdi[] | null>(null);
  const [occupato, setOccupato] = useState(false);
  const [conferma, setConferma] = useState(false);
  const chiave = "documento_id" in riferimento ? riferimento.documento_id : riferimento.autofattura_id;

  const carica = useCallback(async () => {
    const rif: Riferimento = "documento_id" in riferimento ? { documento_id: chiave } : { autofattura_id: chiave };
    const [s, i] = await Promise.all([statoSdi(), inviiDi(rif).catch(() => null)]);
    setServizio(s); setInvii(i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chiave]);
  useEffect(() => { setConferma(false); void carica(); }, [carica]);

  if (!servizio) return <p className="text-xs text-muted-foreground"><Loader2 className="w-3 h-3 inline animate-spin mr-1" /> Controllo dello SDI…</p>;
  if (!servizio.disponibile || invii === null) return <p className="text-xs text-muted-foreground">Invio allo SDI non ancora attivo sul server: per ora il file si scarica soltanto.</p>;

  // una bozza si invia solo all'ambiente di prova: nell'ambiente vero il riquadro non compare
  if (bozza && servizio.ambiente !== "prova") return null;
  const corrente = invioCorrente(invii, servizio.ambiente);
  const invia = async () => {
    setOccupato(true);
    try {
      const f = file();
      const nuovo = await inviaSdi(riferimento, f.nome, f.xml);
      setInvii((p) => [nuovo, ...(p ?? [])]);
      toast({ title: servizio.ambiente === "prova" ? "Inviata all'ambiente di prova" : "Fattura inviata allo SDI", description: "Lo stato si aggiorna con il pulsante «Aggiorna stato»." });
    } catch (e) { errore(e); await carica(); } finally { setOccupato(false); setConferma(false); }
  };
  const aggiorna = async () => {
    if (!corrente) return;
    setOccupato(true);
    try { const n = await aggiornaInvioSdi(corrente.id); setInvii((p) => (p ?? []).map((i) => (i.id === n.id ? n : i))); } catch (e) { errore(e); } finally { setOccupato(false); }
  };

  return (
    <div className="border-2 border-ink/20 rounded-sm p-3 space-y-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">{bozza ? "Invio di prova della bozza" : "Invio allo SDI"}</span>
        {servizio.ambiente === "prova" && <Badge variant="outline" className="border-amber-600 text-amber-800">Ambiente di prova: niente arriva all'Agenzia</Badge>}
      </div>
      {!servizio.pronto ? (
        <p className="text-muted-foreground">Mancano le credenziali dell'intermediario: si inseriscono in Impostazioni › Servizi.</p>
      ) : (
        <>
          {corrente ? (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className={TONO[STATO_SDI[corrente.stato].tono]}>{STATO_SDI[corrente.stato].etichetta}</Badge>
                <span className="text-xs text-muted-foreground">{corrente.nome_file} · {quando(corrente.inviata_il)}</span>
              </div>
              <p className="text-xs text-muted-foreground">{STATO_SDI[corrente.stato].spiegazione}</p>
              {corrente.messaggio && <p className="text-xs border border-destructive/50 text-destructive rounded-sm px-2 py-1 whitespace-pre-wrap">{corrente.messaggio}</p>}
            </div>
          ) : <p className="text-muted-foreground">Non ancora inviata.</p>}
          <div className="flex flex-wrap items-center gap-2">
            {corrente?.uuid_esterno && corrente.stato !== "scartata" && (
              <Button size="sm" variant="outline" disabled={occupato} onClick={aggiorna}>{occupato ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-1" />} Aggiorna stato</Button>
            )}
            {puoScrivere && siPuoInviare(invii, servizio.ambiente) && (conferma ? (
              <span className="inline-flex flex-wrap items-center gap-2">
                {servizio.ambiente === "prova" ? "Inviare all'ambiente di prova?" : "Inviare allo SDI? Non si può annullare."}
                <Button size="sm" disabled={occupato} onClick={invia}>{occupato && <Loader2 className="w-4 h-4 mr-1 animate-spin" />} Sì, invia</Button>
                <Button size="sm" variant="outline" disabled={occupato} onClick={() => setConferma(false)}>No</Button>
              </span>
            ) : (
              <Button size="sm" disabled={occupato || bloccato} onClick={() => setConferma(true)}><Send className="w-4 h-4 mr-1" /> {corrente ? "Invia di nuovo" : "Invia allo SDI"}</Button>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
