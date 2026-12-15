import { useEffect, useState } from "react";
import { Copy, Globe, Loader2, MessageCircle, Upload } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/hooks/use-toast";
import { AnteprimaPdfDialog } from "./AnteprimaPdf";
import { leggiAzienda } from "@/lib/gestionale/azienda";
import {
  GIORNI_LINK, NUMERO_AZIENDA, caricaPdf, linkWhatsApp, numeroInternazionale, numeroLeggibile, testoWhatsApp,
  type DocumentoWhatsApp,
} from "@/lib/gestionale/whatsapp";

export type DaInviareWhatsApp = {
  documento: DocumentoWhatsApp;
  /** Il telefono dell'anagrafica, da cui si parte per il numero del destinatario. */
  telefono: string | null;
  nomeFile: string;
  documentoId: string;
  creaPdf: () => Promise<Uint8Array>;
  /** Il documento è appena stato guardato (invio per email e WhatsApp insieme): non si ripete l'anteprima. */
  giaVisto?: boolean;
};

/**
 * Manda il documento su WhatsApp: carica il PDF, scrive il messaggio col link e apre WhatsApp
 * sulla chat del cliente. Il messaggio lo invia la persona da WhatsApp, non l'app.
 */
export const InviaWhatsAppDialog = ({ invio, onClose }: { invio: DaInviareWhatsApp | null; onClose: () => void }) => {
  const [numero, setNumero] = useState("");
  const [testo, setTesto] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [occupato, setOccupato] = useState(false);
  const [visto, setVisto] = useState(false);

  useEffect(() => {
    if (!invio) { setNumero(""); setTesto(""); setLink(null); return; }
    const cifre = numeroInternazionale(invio.telefono);
    setNumero(cifre ? numeroLeggibile(cifre) : "");
    setTesto("");
    setLink(null);
    setVisto(invio.giaVisto === true);
  }, [invio]);

  if (!invio) return null;
  if (!visto && !invio.giaVisto) return <AnteprimaPdfDialog nomeFile={invio.nomeFile} creaPdf={invio.creaPdf} prosegui={() => setVisto(true)} onClose={onClose} />;

  const cifre = numeroInternazionale(numero);

  /** Carica il PDF una volta sola e scrive il messaggio col link. */
  const preparaLink = async () => {
    setOccupato(true);
    try {
      const [azienda, pdf] = await Promise.all([leggiAzienda(), invio.creaPdf()]);
      const url = await caricaPdf(invio.nomeFile, pdf, invio.documentoId);
      setLink(url);
      setTesto(testoWhatsApp(invio.documento, azienda, url));
    } catch (e) {
      toast({ title: "Non riesco a preparare il link", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    } finally { setOccupato(false); }
  };

  /** Il messaggio negli appunti: riserva se WhatsApp non si apre o se si preferisce incollarlo. */
  const copia = async () => {
    try {
      await navigator.clipboard.writeText(testo);
      toast({ title: "Messaggio copiato", description: "Aprilo in WhatsApp e incollalo nella chat del cliente." });
    } catch {
      toast({ title: "Non riesco a copiare", description: "Seleziona il testo qui sopra e copialo a mano.", variant: "destructive" });
    }
  };

  return (
    <Dialog open onOpenChange={(a) => { if (!a) onClose(); }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><MessageCircle className="w-5 h-5" /> Invia con WhatsApp</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label>Numero del cliente</Label>
            <Input value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="+39 333 1234567" />
            <p className="text-xs text-muted-foreground mt-1">
              {numero && !cifre
                ? "Non riesco a leggere questo numero: scrivilo col prefisso del paese."
                : "Preso dalla scheda del cliente. Controllalo: un numero sbagliato apre la chat di un'altra persona."}
            </p>
          </div>

          {!link ? (
            <div className="rounded-md border p-3 space-y-2">
              <p className="text-sm">
                WhatsApp non allega i file da un collegamento: il PDF si carica qui e nel messaggio va il link per
                scaricarlo, valido {GIORNI_LINK} giorni.
              </p>
              <Button size="sm" variant="outline" disabled={occupato} onClick={preparaLink}>
                {occupato ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Upload className="w-4 h-4 mr-1" />}
                Prepara il PDF e il messaggio
              </Button>
            </div>
          ) : (
            <div>
              <Label>Messaggio</Label>
              <Textarea value={testo} onChange={(e) => setTesto(e.target.value)} rows={9} className="font-mono text-xs" />
              <p className="text-xs text-muted-foreground mt-1">
                «Apri WhatsApp» apre l'applicazione sul computer, «WhatsApp Web» il sito. In tutti e due il
                messaggio è già scritto e l'invio lo dai tu: controlla che l'account aperto sia quello
                dell'azienda, {NUMERO_AZIENDA}. Se non si apre nulla, copia il messaggio e incollalo in WhatsApp.
              </p>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="ghost" onClick={onClose}>Chiudi</Button>
          {link && (
            <Button variant="outline" onClick={copia}><Copy className="w-4 h-4 mr-1" /> Copia il messaggio</Button>
          )}
          {link && cifre ? (
            <>
              <Button asChild variant="outline">
                <a href={linkWhatsApp(cifre, testo, "web")} target="_blank" rel="noopener noreferrer">
                  <Globe className="w-4 h-4 mr-1" /> WhatsApp Web
                </a>
              </Button>
              <Button asChild onClick={onClose}>
                <a href={linkWhatsApp(cifre, testo)}>
                  <MessageCircle className="w-4 h-4 mr-1" /> Apri WhatsApp
                </a>
              </Button>
            </>
          ) : (
            <Button disabled><MessageCircle className="w-4 h-4 mr-1" /> Apri WhatsApp</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
