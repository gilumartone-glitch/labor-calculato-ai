import { useEffect, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** Disegna le pagine di un PDF come immagini: funziona anche dove il browser non mostra i PDF dentro la pagina. */
export async function pagineDelPdf(byte: Uint8Array, larghezza: number): Promise<string[]> {
  const pdfjs = await import("pdfjs-dist");
  const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  // pdf.js si prende il buffer che riceve: gli si dà una copia
  const pdf = await pdfjs.getDocument({ data: byte.slice() }).promise;
  const pagine: string[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const pagina = await pdf.getPage(n);
    const base = pagina.getViewport({ scale: 1 });
    const viewport = pagina.getViewport({ scale: (larghezza / base.width) * Math.min(2, window.devicePixelRatio || 1) });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
    await pagina.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport }).promise;
    pagine.push(canvas.toDataURL("image/png"));
  }
  return pagine;
}

/**
 * Il documento com'è, da guardare prima di mandarlo. Finché non si è visto (o non si è potuto mostrare)
 * non si va avanti: «prosegui» è il passo successivo, l'invio o il numero.
 */
export const AnteprimaPdfDialog = ({ titolo = "Anteprima del documento", nomeFile, creaPdf, prosegui, etichetta = "Continua con l'invio", onClose }: {
  titolo?: string;
  nomeFile: string;
  creaPdf: () => Promise<Uint8Array>;
  prosegui: () => void;
  etichetta?: string;
  onClose: () => void;
}) => {
  const [stato, setStato] = useState<{ byte: Uint8Array | null; pagine: string[]; errore: string } | null>(null);

  useEffect(() => {
    let vivo = true;
    (async () => {
      let byte: Uint8Array | null = null;
      try {
        byte = await creaPdf();
        const pagine = await pagineDelPdf(byte, 820);
        if (vivo) setStato({ byte, pagine, errore: "" });
      } catch (e) {
        if (vivo) setStato({ byte, pagine: [], errore: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => { vivo = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const scarica = () => {
    if (!stato?.byte) return;
    const url = URL.createObjectURL(new Blob([stato.byte as BlobPart], { type: "application/pdf" }));
    const link = document.createElement("a");
    link.href = url; link.download = nomeFile; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-4xl max-h-[92vh] flex flex-col">
        <DialogHeader><DialogTitle>{titolo}</DialogTitle></DialogHeader>
        <div className="flex-1 min-h-[40vh] overflow-y-auto bg-muted/60 rounded-sm p-3 space-y-3" data-testid="anteprima-pdf">
          {!stato ? (
            <div className="grid place-items-center py-20"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
          ) : stato.pagine.length > 0 ? (
            stato.pagine.map((src, i) => <img key={i} src={src} alt={`Pagina ${i + 1} di ${stato.pagine.length}`} className="w-full h-auto bg-white shadow border border-ink/10" />)
          ) : (
            <p role="alert" className="text-sm py-10 text-center">
              Non riesco a mostrare l'anteprima qui{stato.byte ? ": scarica il PDF e guardalo prima di proseguire." : ` (${stato.errore}).`}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Annulla</Button>
          <Button variant="outline" disabled={!stato?.byte} onClick={scarica}><Download className="w-4 h-4 mr-1" /> Scarica il PDF</Button>
          <Button data-f10 disabled={!stato?.byte} onClick={prosegui}>{etichetta}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
