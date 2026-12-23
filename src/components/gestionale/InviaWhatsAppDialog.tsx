import { useEffect, useState } from "react";
import { Check, Copy, Globe, Loader2, MessageCircle, Send, Upload } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/hooks/use-toast";
import { AnteprimaPdfDialog } from "./AnteprimaPdf";
import { leggiAzienda } from "@/lib/gestionale/azienda";
import {
  GIORNI_LINK, NUMERO_AZIENDA, caricaPdf, codiceDelCollegamento, invDelDocumentoWhatsApp, linkWhatsApp, numeroInternazionale, numeroLeggibile, partiPerModello, registraInvioWhatsApp, testoWhatsApp,
  type DocumentoWhatsApp, type InvioWhatsApp,
} from "@/lib/gestionale/whatsapp";
import { esitoDiretto, inviaDiretto, leggiStato, statoDiretto, type StatoDiretto } from "@/lib/gestionale/whatsapp-diretto";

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
 * sulla chat del cliente. Il messaggio lo invia la persona da WhatsApp, non l'app: per questo, aperto WhatsApp,
 * la finestra chiede se il messaggio è partito. Solo il «sì» lo scrive nel registro e sul documento, così si sa
 * con certezza che cosa è stato mandato e non lo si manda due volte.
 * Se in Impostazioni › Servizi c'è la chiave di Telnyx, il primo pulsante è «Invia ora»: il messaggio col PDF allegato
 * parte dal numero dell'azienda senza aprire WhatsApp, e il documento risulta inviato da solo.
 */
export const InviaWhatsAppDialog = ({ invio, onClose, onInviato }: {
  invio: DaInviareWhatsApp | null;
  onClose: () => void;
  /** Chiamata quando la persona conferma di aver inviato il messaggio: riceve il numero, solo cifre. */
  onInviato?: (numero: string) => void;
}) => {
  const [numero, setNumero] = useState("");
  const [testo, setTesto] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [occupato, setOccupato] = useState(false);
  const [visto, setVisto] = useState(false);
  /** WhatsApp è stato aperto col messaggio pronto: si aspetta di sapere se è partito */
  const [aperto, setAperto] = useState<"app" | "web" | null>(null);
  /** Che cosa è già partito su WhatsApp per questo documento: si vede prima di aprire la chat, per non mandarlo due volte. */
  const [gia, setGia] = useState<InvioWhatsApp[]>([]);
  /** L'invio diretto dal Gestionale (Telnyx): acceso se in Impostazioni c'è la chiave. */
  const [diretto, setDiretto] = useState<StatoDiretto | null>(null);
  const [invioDiretto, setInvioDiretto] = useState(false);
  useEffect(() => { let vivo = true; void statoDiretto().then((s) => { if (vivo) setDiretto(s); }); return () => { vivo = false; }; }, []);
  useEffect(() => {
    setGia([]);
    if (!invio) return;
    let vivo = true;
    void invDelDocumentoWhatsApp(invio.documentoId).then((c) => { if (vivo) setGia(c.filter((x) => x.stato === "aperto")); });
    return () => { vivo = false; };
  }, [invio]);

  useEffect(() => {
    if (!invio) { setNumero(""); setTesto(""); setLink(null); return; }
    const cifre = numeroInternazionale(invio.telefono);
    setNumero(cifre ? numeroLeggibile(cifre) : "");
    setTesto("");
    setLink(null);
    setAperto(null);
    setVisto(invio.giaVisto === true);
  }, [invio]);

  /** Carica il PDF una volta sola e scrive il messaggio col link. */
  const preparaLink = async () => {
    if (!invio) return;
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

  // vista l'anteprima, il PDF si carica e il messaggio si scrive da soli: un passaggio in meno
  const pronto = !!invio && (visto || invio.giaVisto === true);
  useEffect(() => {
    if (pronto && !link && !occupato) void preparaLink();
  }, [pronto]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!invio) return null;
  if (!visto && !invio.giaVisto) return <AnteprimaPdfDialog nomeFile={invio.nomeFile} creaPdf={invio.creaPdf} prosegui={() => setVisto(true)} onClose={onClose} />;

  const cifre = numeroInternazionale(numero);
  /** La persona conferma di aver inviato il messaggio: solo ora finisce nel registro e sul documento. */
  const confermaInviato = () => {
    if (!cifre || !aperto) return;
    void registraInvioWhatsApp({ documentoId: invio.documentoId, numero: cifre, canale: aperto, link });
    toast({ title: "Inviato su WhatsApp", description: `Segnato sul documento: inviato a ${numeroLeggibile(cifre)}.` });
    onInviato?.(cifre);
    onClose();
  };
  /** Manda messaggio e PDF dal numero dell'azienda, senza aprire WhatsApp. Poi guarda se è stato consegnato. */
  const inviaOra = async () => {
    const codice = codiceDelCollegamento(link);
    if (!cifre || !link || !codice) return;
    setInvioDiretto(true);
    try {
      const parti = partiPerModello(invio.documento, link);
      const r = await inviaDiretto({ documentoId: invio.documentoId, numero: cifre, linkCodice: codice, testo, cosa: parti.cosa, riga: parti.riga });
      toast({
        title: "Inviato su WhatsApp",
        description: `A ${numeroLeggibile(cifre)}, col PDF allegato.${r.con_modello ? "" : " Senza modello approvato arriva solo se il cliente vi ha scritto nelle ultime 24 ore: fra poco ti dico se è stato consegnato."}${r.registrato ? "" : " Non sono riuscito a segnarlo sul documento."}`,
      });
      onInviato?.(cifre);
      onClose();
      // l'esito della consegna arriva dopo qualche secondo: se WhatsApp lo scarta, lo si dice
      if (r.messaggio_id) {
        const guarda = async (giro: number) => {
          try {
            const e = await esitoDiretto(r.messaggio_id);
            const s = leggiStato(e.stato);
            if (s.fallito) toast({ title: "WhatsApp non ha consegnato il messaggio", description: `A ${numeroLeggibile(cifre)}: ${e.errori[0] ?? "il cliente non vi ha scritto nelle ultime 24 ore, oppure il numero non è su WhatsApp"}. Riprova da «Apri WhatsApp».`, variant: "destructive" });
            else if (s.arrivato) toast({ title: `WhatsApp: ${s.testo}`, description: numeroLeggibile(cifre) });
            else if (giro < 3) setTimeout(() => void guarda(giro + 1), 8000);
          } catch { /* l'esito non si riesce a leggere: resta «inviato» */ }
        };
        setTimeout(() => void guarda(1), 6000);
      }
    } catch (e) {
      toast({ title: "Non riesco a inviare", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    } finally { setInvioDiretto(false); }
  };
  const quando = (iso: string) => new Date(iso).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

  /** Il messaggio negli appunti: riserva se WhatsApp non si apre o se si preferisce incollarlo. */
  const copia = async () => {
    try {
      await navigator.clipboard.writeText(testo);
      toast({ title: "Messaggio copiato", description: "Aprilo in WhatsApp e incollalo nella chat del cliente." });
    } catch {
      toast({ title: "Non riesco a copiare", description: "Seleziona il testo qui sopra e copialo a mano.", variant: "destructive" });
    }
  };

  if (aperto && cifre) {
    return (
      <Dialog open onOpenChange={(a) => { if (!a) onClose(); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><MessageCircle className="w-5 h-5" /> Hai inviato il messaggio?</DialogTitle>
          </DialogHeader>
          <p className="text-sm">
            {aperto === "app" ? "WhatsApp" : "WhatsApp Web"} si è aperto sulla chat di <b>{numeroLeggibile(cifre)}</b> con il messaggio già scritto.
            Lì devi solo premere Invio. Quando l'hai fatto, dimmelo qui: il documento risulterà <b>inviato su WhatsApp</b>, così non lo mandi due volte.
          </p>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="ghost" onClick={onClose}>Non l'ho inviato</Button>
            <Button variant="outline" onClick={() => setAperto(null)}>Torna al messaggio</Button>
            <Button autoFocus data-f10 onClick={confermaInviato}><Check className="w-4 h-4 mr-1" /> Sì, l'ho inviato</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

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
                {occupato ? "Preparo il PDF e il messaggio…" : "Riprova a preparare il PDF e il messaggio"}
              </Button>
            </div>
          ) : (
            <div>
              <Label>Messaggio</Label>
              <Textarea value={testo} onChange={(e) => setTesto(e.target.value)} rows={9} className="font-mono text-xs" />
              {diretto?.attivo && (
                <p className="text-xs mt-1">
                  <b>«Invia ora»</b> manda il messaggio e il PDF allegato dal numero dell'azienda, senza aprire WhatsApp.{" "}
                  {diretto.modello
                    ? "Parte col testo approvato da WhatsApp (non quello scritto qui sopra, che serve agli altri due pulsanti)."
                    : "Finché non c'è un modello approvato, arriva solo ai clienti che vi hanno scritto nelle ultime 24 ore."}
                </p>
              )}
              <p className="text-xs text-muted-foreground mt-1">
                «Apri WhatsApp» apre l'applicazione di WhatsApp installata sul computer (non serve WhatsApp Web);
                «WhatsApp Web» apre il sito, per chi non ha l'applicazione. In tutti e due il messaggio è già scritto e l'invio lo dai tu: controlla che l'account aperto sia quello
                dell'azienda, {NUMERO_AZIENDA}. Se non si apre nulla, copia il messaggio e incollalo in WhatsApp.
              </p>
            </div>
          )}
          {gia.length > 0 && (
            <div role="status" data-testid="whatsapp-gia" className="text-xs border-t border-ink/20 pt-2">
              <p className="font-semibold mb-1">Già inviato su WhatsApp per questo documento</p>
              <ul className="space-y-0.5">
                {gia.slice(0, 5).map((g, i) => (
                  <li key={i} className={cifre && g.numero === cifre ? "font-semibold" : ""}>
                    {quando(g.quando)} — a {g.numero ? numeroLeggibile(g.numero) : "numero non registrato"}{cifre && g.numero === cifre ? " (stesso numero)" : ""}
                  </li>
                ))}
              </ul>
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
                <a href={linkWhatsApp(cifre, testo, "web")} target="_blank" rel="noopener noreferrer" onClick={() => setAperto("web")}>
                  <Globe className="w-4 h-4 mr-1" /> WhatsApp Web
                </a>
              </Button>
              <Button asChild variant={diretto?.attivo ? "outline" : "default"} {...(diretto?.attivo ? {} : { "data-f10": true })} onClick={() => setAperto("app")}>
                <a href={linkWhatsApp(cifre, testo)}>
                  <MessageCircle className="w-4 h-4 mr-1" /> Apri WhatsApp
                </a>
              </Button>
              {diretto?.attivo && (
                <Button autoFocus data-f10 disabled={invioDiretto} onClick={() => void inviaOra()}>
                  {invioDiretto ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Send className="w-4 h-4 mr-1" />} Invia ora
                </Button>
              )}
            </>
          ) : (
            <Button disabled><MessageCircle className="w-4 h-4 mr-1" /> Apri WhatsApp</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
