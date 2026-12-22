import { useRef, useState } from "react";
import { AlertTriangle, ImagePlus, Loader2, ScanSearch } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { num } from "@/lib/format";
import {
  contaColori, controllaLettura, intervallo, letturaImpossibile, mancaPerLeggere, normalizzaLettura,
  type Lettura, type ProfiloLettore,
} from "@/lib/stampa3d-lettore";

const inputCls = "h-9 w-full rounded-sm border-2 border-input bg-background px-2 text-sm";
const etichetta = "text-[10px] uppercase tracking-wider text-muted-foreground font-semibold";

/** Riduce l'immagine (lato lungo 1568 punti, JPEG): oltre non si legge meglio e pesa di più. */
async function preparaImmagine(file: File): Promise<{ tipo: string; dati: string; anteprima: string; mini: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, no) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => no(new Error("immagine illeggibile"));
      i.src = url;
    });
    const k = Math.min(1, 1568 / Math.max(img.naturalWidth, img.naturalHeight));
    const tela = document.createElement("canvas");
    tela.width = Math.max(1, Math.round(img.naturalWidth * k));
    tela.height = Math.max(1, Math.round(img.naturalHeight * k));
    const ctx = tela.getContext("2d");
    if (!ctx) throw new Error("tela non disponibile");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, tela.width, tela.height);
    ctx.drawImage(img, 0, 0, tela.width, tela.height);
    const anteprima = tela.toDataURL("image/jpeg", 0.85);
    // la versione piccola che resta col pezzo e va sul preventivo
    const km = Math.min(1, 640 / Math.max(tela.width, tela.height));
    const piccola = document.createElement("canvas");
    piccola.width = Math.max(1, Math.round(tela.width * km));
    piccola.height = Math.max(1, Math.round(tela.height * km));
    piccola.getContext("2d")?.drawImage(tela, 0, 0, piccola.width, piccola.height);
    return { tipo: "image/jpeg", dati: anteprima.slice(anteprima.indexOf(",") + 1), anteprima, mini: piccola.toDataURL("image/jpeg", 0.8) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

type Props = {
  descrizione: string;
  profilo: ProfiloLettore | null;
  materiale: string;
  /** larghezza, profondità, altezza in cm; zero = non data */
  misureCm: number[];
  colori: string;
  riempimento: string;
  lettura: Lettura | null;
  /** l'immagine salvata col pezzo (in piccolo): è quella che esce sul preventivo */
  foto: string | null;
  onFoto: (foto: string | null) => void;
  readOnly: boolean;
  onDati: (patch: { colori?: string; riempimento?: string }) => void;
  /** la lettura appena fatta; `scrivi` = peso e tempo vanno messi nella riga */
  onLettura: (l: Lettura, scrivi: boolean) => void;
};

/**
 * Il lettore: si carica l'immagine del pezzo e Claude stima peso e tempo col profilo della
 * stampante. È un input della riga: scrive «Peso a pezzo» e «Tempo di stampa», che restano
 * modificabili a mano. Il prezzo lo fa il calcolo di sempre.
 */
export const Lettore3d = ({ descrizione, profilo, materiale, misureCm, colori, riempimento, lettura, foto, onFoto, readOnly, onDati, onLettura }: Props) => {
  const [immagine, setImmagine] = useState<{ tipo: string; dati: string; anteprima: string; mini: string } | null>(null);
  const [leggo, setLeggo] = useState(false);
  const [errore, setErrore] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const manca = mancaPerLeggere({ profilo, materiale, misureCm, haImmagine: !!immagine });
  const nColori = contaColori(colori);

  const scegli = async (file: File | undefined) => {
    if (!file) return;
    setErrore("");
    try { const im = await preparaImmagine(file); setImmagine(im); onFoto(im.mini); }
    catch { setImmagine(null); setErrore("Non riesco ad aprire questa immagine: usa un JPG o un PNG."); }
  };

  const leggi = async () => {
    if (readOnly || !profilo || !immagine || manca.length) return;
    setLeggo(true);
    setErrore("");
    try {
      const { data, error } = await supabase.functions.invoke("stampa3d-lettore", {
        body: {
          profilo: profilo.id, descrizione, materiale, misureCm, colori, numeroColori: nColori,
          riempimentoPct: riempimento.trim() === "" ? null : Number(riempimento.replace(",", ".")),
          immagine: { tipo: immagine.tipo, dati: immagine.dati },
        },
      });
      if (error) {
        // il messaggio vero sta nel corpo della risposta, non nell'errore generico
        let messaggio = "";
        try { messaggio = (await (error as { context?: Response }).context?.json())?.error ?? ""; } catch { /* sotto */ }
        throw new Error(messaggio || "Il lettore non ha risposto: riprova.");
      }
      if (data?.error) throw new Error(String(data.error));
      const l = normalizzaLettura(data?.lettura);
      if (!l) throw new Error("La lettura non contiene peso e tempo: riprova con un'immagine più chiara.");
      onLettura(l, !letturaImpossibile(l, materiale));
    } catch (e) {
      setErrore(e instanceof Error ? e.message : "Il lettore non ha risposto: riprova.");
    } finally {
      setLeggo(false);
    }
  };

  const avvisi = lettura && profilo ? controllaLettura(lettura, { misureCm, materiale, colori: nColori }, profilo) : [];
  const fra = lettura ? intervallo(lettura) : null;
  const VOCI: [keyof Lettura["voci"], string][] = [["pareti", "Pareti"], ["baseChiusura", "Base e chiusura"], ["riempimento", "Riempimento"], ["supporti", "Supporti"], ["spurgo", "Spurgo e torre"]];

  return (
    <div className="border-2 border-dashed border-ink/25 rounded-sm p-3 md:p-4 space-y-3">
      <div className="flex items-center gap-2">
        <ScanSearch className="w-4 h-4" />
        <span className="font-display font-semibold text-sm">Lettore</span>
        <span className="text-xs text-muted-foreground">dall'immagine a peso e tempo di stampa</span>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-[1fr_140px_auto_auto] gap-3 items-end">
        <label className="flex flex-col gap-1">
          <span className={etichetta}>Colore o colori</span>
          <input className={inputCls} value={colori} disabled={readOnly} placeholder="es. bianco · nero e rosso"
            onChange={(e) => onDati({ colori: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1">
          <span className={etichetta}>Riempimento %</span>
          <input className={inputCls} value={riempimento} disabled={readOnly} inputMode="decimal"
            placeholder={profilo ? `standard ${profilo.riempimentoPct}` : "standard"} onChange={(e) => onDati({ riempimento: e.target.value })} />
        </label>
        <div>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
            onChange={(e) => { void scegli(e.target.files?.[0]); e.target.value = ""; }} />
          <button type="button" disabled={readOnly} onClick={() => fileRef.current?.click()}
            className="h-9 px-3 border-2 border-ink/30 rounded-sm text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-muted disabled:opacity-50">
            <ImagePlus className="w-4 h-4" /> {immagine ? "Cambia immagine" : "Carica immagine"}
          </button>
        </div>
        <button type="button" disabled={readOnly || leggo || manca.length > 0} onClick={leggi}
          className="h-9 px-4 rounded-sm bg-ink text-paper text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-40">
          {leggo ? <Loader2 className="w-4 h-4 animate-spin" /> : <ScanSearch className="w-4 h-4" />} {leggo ? "Leggo…" : "Leggi"}
        </button>
      </div>

      {manca.length > 0 && !readOnly && (
        <p className="text-xs text-muted-foreground">Per leggere {manca.length === 1 ? "manca" : "mancano"}: {manca.join(", ")}. Foto del pezzo, render o schermata del programma di stampa vanno bene tutti.</p>
      )}
      {nColori > 1 && profilo && !profilo.multicolore && (
        <p className="text-xs font-semibold text-amber-700">La {profilo.nome} stampa un colore solo.</p>
      )}
      {errore && <p className="text-sm text-destructive flex gap-1.5"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> {errore}</p>}

      {(immagine || foto || lettura) && (
        <div className={`grid gap-4 ${immagine || foto ? "md:grid-cols-[160px_1fr]" : ""}`}>
          {(immagine || foto) && (
            <div className="space-y-1">
              <img src={immagine?.anteprima ?? foto ?? ""} alt="Immagine del pezzo" className="w-full max-h-48 object-contain border rounded-sm bg-white" />
              <div className="text-[11px] text-muted-foreground flex items-center justify-between gap-2">
                <span>{foto ? "Esce sul preventivo" : "Non esce sul preventivo"}</span>
                {foto && !readOnly && <button type="button" className="underline" onClick={() => { onFoto(null); setImmagine(null); }}>Togli</button>}
              </div>
              {foto && !immagine && !readOnly && <div className="text-[11px] text-muted-foreground">Per leggere di nuovo ricarica l'immagine.</div>}
            </div>
          )}
          {lettura && fra && (
            <div className="text-sm space-y-2">
              <div className="flex flex-wrap gap-x-6 gap-y-1">
                <div>
                  <div className={etichetta}>Peso a pezzo</div>
                  <div className="font-mono text-lg font-semibold">{num(lettura.pesoGrammi, 0)} g</div>
                  <div className="text-xs text-muted-foreground">fra {fra.pesoMin} e {fra.pesoMax} g</div>
                </div>
                <div>
                  <div className={etichetta}>Tempo di stampa</div>
                  <div className="font-mono text-lg font-semibold">{num(lettura.oreSlicer, 1)} h</div>
                  <div className="text-xs text-muted-foreground">fra {num(fra.oreMin, 1)} e {num(fra.oreMax, 1)} h</div>
                </div>
                <div>
                  <div className={etichetta}>Misure usate</div>
                  <div className="font-mono">{lettura.dimensioniMm.join(" × ")} mm</div>
                  {lettura.misureStimate.length > 0 && <div className="text-xs text-amber-700">stimate: {lettura.misureStimate.join(", ")}</div>}
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                {lettura.daSlicer
                  ? "Peso e tempo letti dalla schermata del programma di stampa."
                  : `Stima da ${lettura.tipoImmagine === "render" ? "render" : "foto"}, ±${lettura.incertezzaPct}%: prima di confermare un preventivo importante controlla col programma di stampa.`}
                {" "}Peso e tempo sono stati scritti nella riga e si possono correggere a mano.
              </p>
              {!lettura.daSlicer && (
                <table className="text-xs">
                  <tbody className="[&_td]:pr-4 [&_td:last-child]:text-right [&_td:last-child]:font-mono">
                    {VOCI.filter(([k]) => lettura.voci[k] > 0).map(([k, nome]) => <tr key={k}><td>{nome}</td><td>{num(lettura.voci[k], 0)} g</td></tr>)}
                    {lettura.layer > 0 && <tr><td>Layer</td><td>{lettura.layer}</td></tr>}
                    {lettura.cambiColore > 0 && <tr><td>Cambi colore</td><td>{lettura.cambiColore}</td></tr>}
                  </tbody>
                </table>
              )}
              {avvisi.map((a) => <p key={a} className="text-xs font-semibold text-amber-700 flex gap-1.5"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> {a}</p>)}
              {lettura.ipotesi.length > 0 && <p className="text-xs"><span className="font-semibold">Ipotesi:</span> {lettura.ipotesi.join(" · ")}</p>}
              {lettura.note.length > 0 && <p className="text-xs"><span className="font-semibold">Note:</span> {lettura.note.join(" · ")}</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
