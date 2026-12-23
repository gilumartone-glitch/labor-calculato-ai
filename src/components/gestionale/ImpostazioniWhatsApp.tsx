import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { NOME_MODELLO, TESTO_MODELLO, salvaChiaveTelnyx, salvaModelloWhatsApp, statoDiretto, type StatoDiretto } from "@/lib/gestionale/whatsapp-diretto";

const errore = (e: unknown) => toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" });

/**
 * Impostazioni › Servizi: invio diretto dei documenti su WhatsApp (Telnyx).
 * La chiave la scrive l'amministratore qui: viene provata, cifrata sul server e non si rilegge più.
 */
export const ImpostazioniWhatsApp = () => {
  const { isAdmin } = usePermissions();
  const [stato, setStato] = useState<StatoDiretto | null>(null);
  const [chiave, setChiave] = useState("");
  const [modello, setModello] = useState("");
  const [lingua, setLingua] = useState("it");
  const [occupato, setOccupato] = useState(false);

  const carica = useCallback(async () => {
    const s = await statoDiretto(isAdmin);
    setStato(s); setModello(s.modello); setLingua(s.lingua || "it");
  }, [isAdmin]);
  useEffect(() => { void carica(); }, [carica]);
  if (!stato) return <div className="grid place-items-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;

  const fai = async (cosa: () => Promise<void>) => { setOccupato(true); try { await cosa(); } catch (e) { errore(e); } finally { setOccupato(false); } };
  const salvaChiave = (valore: string) => fai(async () => {
    setStato(await salvaChiaveTelnyx(valore)); setChiave("");
    toast({ title: valore ? "Chiave salvata" : "Chiave tolta", description: valore ? "Telnyx l'ha riconosciuta: sui documenti compare «Invia ora»." : "Senza chiave resta solo «Apri WhatsApp»." });
  });
  const salvaModello = (nome: string) => fai(async () => {
    const s = await salvaModelloWhatsApp(nome, lingua);
    setStato(s); setModello(s.modello);
    toast({ title: nome ? "Modello salvato" : "Modello tolto", description: nome ? "Gli invii partono con questo modello: arrivano anche a chi non vi ha mai scritto." : "Gli invii tornano messaggi liberi: arrivano solo entro 24 ore dall'ultimo messaggio del cliente." });
  });

  return (
    <div className="space-y-4 max-w-3xl">
      <h2 className="font-display text-lg font-semibold">Invio diretto su WhatsApp (Telnyx)</h2>
      <p className="text-sm text-muted-foreground">
        Con la chiave di Telnyx, su preventivi e conferme d'ordine compare «Invia ora»: il messaggio col PDF allegato parte dal numero dell'azienda
        {stato.numero ? ` (${stato.numero})` : ""} senza aprire WhatsApp, e il documento risulta inviato da solo. Il numero resta anche sull'app del telefono.
      </p>
      {!isAdmin ? (
        <p className="text-sm">Lo configura l'amministratore.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline" className={stato.attivo ? "border-emerald-700 text-emerald-800" : "border-amber-600 text-amber-800"}>
              {stato.attivo ? `Chiave di Telnyx salvata il ${new Date(stato.aggiornato_il ?? "").toLocaleDateString("it-IT")}` : "Nessuna chiave di Telnyx: l'invio diretto è spento"}
            </Badge>
            {stato.attivo && (
              <Badge variant="outline" className={stato.modello ? "border-emerald-700 text-emerald-800" : "border-amber-600 text-amber-800"}>
                {stato.modello ? `Modello «${stato.modello}» (${stato.lingua})` : "Senza modello: arriva solo entro 24 ore dall'ultimo messaggio del cliente"}
              </Badge>
            )}
          </div>
          {!stato.disponibile && <p className="text-xs font-semibold text-amber-700">Il servizio sul server non risponde{stato.motivo ? `: ${stato.motivo}` : ""}.</p>}

          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (chiave.trim()) void salvaChiave(chiave); }}>
            <div className="grow min-w-64">
              <Label htmlFor="telnyx-chiave">{stato.attivo ? "Nuova chiave API (sostituisce quella salvata)" : "Chiave API di Telnyx (comincia con KEY)"}</Label>
              <Input id="telnyx-chiave" type="password" autoComplete="new-password" value={chiave} disabled={!stato.disponibile} onChange={(e) => setChiave(e.target.value)} />
            </div>
            <Button type="submit" disabled={occupato || !chiave.trim() || !stato.disponibile}>Salva chiave</Button>
            {stato.attivo && <Button type="button" variant="outline" disabled={occupato} onClick={() => salvaChiave("")}>Togli chiave</Button>}
          </form>
          <p className="text-xs text-muted-foreground">Si crea nel portale di Telnyx › Developer Center › API Keys › Create API Key. Viene cifrata sul server e qui non si rilegge più.</p>

          {stato.attivo && (
            <div className="border-t border-ink/15 pt-4 space-y-2">
              <h3 className="font-semibold text-sm">Modello di messaggio</h3>
              <p className="text-xs text-muted-foreground">
                WhatsApp lascia scrivere liberamente solo a chi vi ha scritto nelle ultime 24 ore. Per tutti gli altri serve un modello approvato da Meta
                (WhatsApp Manager › Modelli di messaggio): categoria «Utilità», intestazione «Documento», nome <b>{NOME_MODELLO}</b>, lingua italiano, con questo testo:
              </p>
              <pre className="text-xs whitespace-pre-wrap border border-ink/20 rounded-sm bg-muted/40 p-2">{TESTO_MODELLO}</pre>
              <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void salvaModello(modello); }}>
                <div className="grow min-w-56"><Label htmlFor="wa-modello">Nome del modello approvato</Label><Input id="wa-modello" value={modello} placeholder={NOME_MODELLO} onChange={(e) => setModello(e.target.value)} /></div>
                <div className="w-24"><Label htmlFor="wa-lingua">Lingua</Label><Input id="wa-lingua" value={lingua} onChange={(e) => setLingua(e.target.value)} /></div>
                <Button type="submit" disabled={occupato || (modello.trim() === stato.modello && lingua.trim() === stato.lingua)}>Salva modello</Button>
                {stato.modello && <Button type="button" variant="outline" disabled={occupato} onClick={() => salvaModello("")}>Togli modello</Button>}
              </form>
              <p className="text-xs text-muted-foreground">Al salvataggio si controlla che il modello esista e sia approvato. Ogni messaggio inviato col modello ha il costo di Meta per i messaggi di utilità, più quello di Telnyx.</p>
            </div>
          )}
        </>
      )}
    </div>
  );
};
