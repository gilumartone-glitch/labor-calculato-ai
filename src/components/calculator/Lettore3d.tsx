import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Box, ImagePlus, Loader2, ScanSearch } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { num } from "@/lib/format";
import {
  SECONDI_CAMBIO, controllaLettura, intervallo, letturaImpossibile, letturaSuperata, riempimentoDa, mancaPerLeggere, normalizzaLettura, numeroColori, quotaDa, stimaDaModello,
  type Lettura, type ProfiloLettore,
} from "@/lib/stampa3d-lettore";
import { leggiModello, misuraModello, scalaDubbia, scalaModello, type AsseSu, type Triangoli } from "@/lib/modello3d";
import { disegnaModello } from "@/lib/modello3d-vista";

/** la casella senza larghezza: chi la usa sceglie la sua (insieme a `w-full` una larghezza fissa non vale) */
const campoCls = "h-9 rounded-sm border-2 border-input bg-background px-2 text-sm";
const inputCls = `${campoCls} w-full`;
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

const eModello = (nome: string) => /\.(stl|obj)$/i.test(nome);
const mm = (n: number) => (n >= 100 ? Math.round(n) : Math.round(n * 10) / 10).toLocaleString("it-IT");

type Props = {
  descrizione: string;
  profilo: ProfiloLettore | null;
  materiale: string;
  /** larghezza, profondità, altezza in cm; zero = non data */
  misureCm: number[];
  /** nomi dei colori, per il preventivo (facoltativi) */
  colori: string;
  /** monocolore o multicolore; non definito nelle righe fatte prima della scelta */
  multicolore: boolean | undefined;
  /** quanti colori, se multicolore */
  quantiColori: string;
  /** % dell'altezza con più colori nello stesso layer; vuoto = tutta (modello) o stimata dal lettore (immagine) */
  quotaMulticolore: string;
  riempimento: string;
  /** che cosa stampare, detto a parole: serve quando nell'immagine c'è altro oltre al pezzo */
  indicazioni: string;
  lettura: Lettura | null;
  /** l'immagine salvata col pezzo (in piccolo): è quella che esce sul preventivo */
  foto: string | null;
  onFoto: (foto: string | null) => void;
  /** le misure della riga non sono più quelle con cui è stata fatta la lettura */
  misureCambiate?: boolean;
  readOnly: boolean;
  onDati: (patch: { colori?: string; riempimento?: string; indicazioni?: string; multicolore?: boolean; numeroColori?: string; quotaMulticolore?: string }) => void;
  /** la lettura appena fatta; `scrivi` = peso e tempo vanno messi nella riga */
  onLettura: (l: Lettura, scrivi: boolean) => void;
};

/**
 * Il lettore: si carica l'immagine del pezzo e Claude stima peso e tempo col profilo della
 * stampante. È un input della riga: scrive «Peso a pezzo» e «Tempo di stampa», che restano
 * modificabili a mano. Il prezzo lo fa il calcolo di sempre.
 */
/** scelte rapide del riempimento, in % */
const RIEMPIMENTI = [0, 10, 15, 20, 30, 50, 100];

export const Lettore3d = ({ descrizione, profilo, materiale, misureCm, colori, multicolore, quantiColori, quotaMulticolore, riempimento, indicazioni, lettura, foto, onFoto, misureCambiate, readOnly, onDati, onLettura }: Props) => {
  const [immagine, setImmagine] = useState<{ tipo: string; dati: string; anteprima: string; mini: string } | null>(null);
  /** in alternativa all'immagine: il modello 3D, da cui peso e tempo si calcolano senza chiamare nessuno */
  const [modello, setModello] = useState<{ nome: string; tri: Triangoli } | null>(null);
  const [su, setSu] = useState<AsseSu>("z");
  const misureModello = useMemo(() => (modello ? misuraModello(modello.tri, su) : null), [modello, su]);
  const scala = misureModello ? scalaModello(misureModello.ingombro, misureCm.map((x) => x * 10)) : null;
  /** il file non è in scala vera e manca una misura per portarcelo: non si può calcolare */
  const fuoriScala = !!(misureModello && scala && scalaDubbia(misureModello.ingombro.map((x) => x * scala.scala)));
  const [leggo, setLeggo] = useState(false);
  const [errore, setErrore] = useState("");
  /** il lettore non ha capito che cosa stampare: si apre la casella per dirglielo */
  const [chiede, setChiede] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // col modello bastano stampante e materiale: le misure, se non scritte, sono quelle del file
  const manca = modello
    ? mancaPerLeggere({ profilo, materiale, misureCm: [1], haImmagine: true })
    : mancaPerLeggere({ profilo, materiale, misureCm, haImmagine: !!immagine });
  const nColori = numeroColori({ multicolore, numeroColori: quantiColori, colori });
  const multi = nColori > 1;
  const quota = multi ? quotaDa(quotaMulticolore) : null;

  const scegli = async (file: File | undefined) => {
    if (!file) return;
    setErrore("");
    if (eModello(file.name)) {
      try {
        const tri = leggiModello(await file.arrayBuffer(), file.name);
        if (!tri) throw new Error("vuoto");
        setModello({ nome: file.name, tri });
        setImmagine(null);
        const vista = disegnaModello(tri, su);
        if (vista) onFoto(vista);
      } catch { setModello(null); setErrore("Non riesco a leggere questo modello: servono un file STL o OBJ."); }
      return;
    }
    if (/\.(glb|gltf|fbx|3mf|step|stp|usdz)$/i.test(file.name)) {
      setErrore("Questo formato non lo leggo: esporta il modello in STL (o OBJ) e ricaricalo.");
      return;
    }
    setModello(null);
    try { const im = await preparaImmagine(file); setImmagine(im); onFoto(im.mini); }
    catch { setImmagine(null); setErrore("Non riesco ad aprire questa immagine: usa un JPG o un PNG."); }
  };

  const cambiaAsse = (nuovo: AsseSu) => {
    setSu(nuovo);
    if (modello) { const vista = disegnaModello(modello.tri, nuovo); if (vista) onFoto(vista); }
  };

  /** il riempimento scritto a mano, fra 0 e 100; null = quello standard della stampante */
  const riemp = riempimentoDa(riempimento);

  const leggi = async () => {
    if (readOnly || !profilo || manca.length) return;
    if (modello && misureModello && scala) {
      // dal modello: è un calcolo fatto qui, non una richiesta a Claude
      setErrore("");
      if (fuoriScala) { setErrore("Il modello non è in scala vera: scrivi l'altezza che deve avere il pezzo, poi calcola."); return; }
      const l = stimaDaModello(misureModello, scala.scala, profilo, {
        materiale, colori: nColori, riempimentoPct: riemp, quotaMulticolorePct: quota,
      });
      if (!l) { setErrore("Il modello non ha un volume: controlla il file."); return; }
      onLettura(l, !letturaImpossibile(l, materiale));
      return;
    }
    if (!immagine) return;
    setLeggo(true);
    setErrore("");
    try {
      const { data, error } = await supabase.functions.invoke("stampa3d-lettore", {
        body: {
          profilo: profilo.id, descrizione, materiale, misureCm, colori, numeroColori: nColori, quotaMulticolorePct: quota, indicazioni: indicazioni.trim(),
          riempimentoPct: riemp,
          immagine: { tipo: immagine.tipo, dati: immagine.dati },
        },
      });
      if (error) {
        // il messaggio vero sta nel corpo della risposta, non nell'errore generico
        let messaggio = "";
        try {
          const corpo = await (error as { context?: Response }).context?.json();
          messaggio = corpo?.error ?? "";
          if (corpo?.chiedeIndicazioni) setChiede(true);
        } catch { /* sotto */ }
        throw new Error(messaggio || "Il lettore non ha risposto: riprova.");
      }
      if (data?.error) throw new Error(String(data.error));
      const letta = normalizzaLettura(data?.lettura);
      if (!letta) throw new Error("La lettura non contiene peso e tempo: riprova con un'immagine più chiara.");
      const l = { ...letta, colori: nColori, riempimentoChiesto: riemp, ...(multi ? { quotaChiesta: quota } : {}) };
      setChiede(false);
      onLettura(l, !letturaImpossibile(l, materiale));
    } catch (e) {
      setErrore(e instanceof Error ? e.message : "Il lettore non ha risposto: riprova.");
    } finally {
      setLeggo(false);
    }
  };

  // Col modello caricato il calcolo è immediato e gratuito: se cambiano i colori o il riempimento si rifà da solo,
  // così peso, tempo e prezzo seguono la scelta. Con le immagini no (ogni lettura è una richiesta a Claude): lì si avvisa.
  // col modello anche le misure: cambiato un lato, il pezzo si riporta in scala e si ricalcola
  const impostazioni = `${nColori}|${quota ?? ""}|${riemp ?? ""}|${su}|${scala ? scala.scala.toFixed(5) : ""}`;
  const ultime = useRef(impostazioni);
  useEffect(() => {
    if (ultime.current === impostazioni) return;
    ultime.current = impostazioni;
    if (readOnly || !modello || !misureModello || !scala || !profilo || fuoriScala || !lettura?.daModello) return;
    const l = stimaDaModello(misureModello, scala.scala, profilo, {
      materiale, colori: nColori, riempimentoPct: riemp, quotaMulticolorePct: quota,
    });
    if (l) onLettura(l, !letturaImpossibile(l, materiale));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- si rifà solo quando cambiano le impostazioni di stampa
  }, [impostazioni]);
  const colModello = !!(modello && lettura?.daModello);
  const superata = letturaSuperata(lettura, nColori, quota, riemp) && !colModello;
  const misureSuperate = !!lettura && !!misureCambiate && !colModello;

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

      <div className="flex flex-wrap gap-x-4 gap-y-3 items-start">
        <div className="flex flex-col gap-1 flex-1 min-w-[260px]">
          <span className={etichetta}>Colore</span>
          <div className="flex gap-1.5">
            <select className={`${campoCls} w-auto shrink-0`} value={multi ? "multi" : "mono"} disabled={readOnly}
              onChange={(e) => onDati(e.target.value === "multi" ? { multicolore: true, numeroColori: quantiColori.trim() || "2" } : { multicolore: false })}>
              <option value="mono">Monocolore</option>
              <option value="multi">Multicolore</option>
            </select>
            {multi && (
              <input className={`${campoCls} w-16 shrink-0`} type="number" min={2} max={16} value={String(nColori)} disabled={readOnly} aria-label="Numero di colori" title="Numero di colori"
                onChange={(e) => onDati({ multicolore: true, numeroColori: e.target.value })} />
            )}
            <input className={inputCls} value={colori} disabled={readOnly} placeholder={multi ? "quali: bianco, rosso, nero" : "quale: bianco"}
              onChange={(e) => onDati({ colori: e.target.value })} />
          </div>
          {multi && profilo?.multicolore && (
            <label className="flex items-center gap-2 text-xs mt-1">
              <span className="text-muted-foreground">Altezza del pezzo con più colori insieme</span>
              <input className={`${campoCls} w-20`} value={quotaMulticolore} disabled={readOnly} inputMode="decimal"
                placeholder={modello ? "100" : "auto"} onChange={(e) => onDati({ quotaMulticolore: e.target.value })} />
              <span className="text-muted-foreground">% {modello ? "(vuoto = tutta)" : "(vuoto = la stima il lettore dall'immagine)"}</span>
            </label>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <span className={etichetta}>Riempimento %</span>
          <div className="flex flex-wrap items-center gap-1">
            <input className={`${campoCls} w-20`} value={riempimento} disabled={readOnly} inputMode="decimal" aria-label="Riempimento in percentuale"
              placeholder={profilo ? String(profilo.riempimentoPct) : "std"} onChange={(e) => onDati({ riempimento: e.target.value })} />
            {RIEMPIMENTI.map((v) => (
              <button key={v} type="button" disabled={readOnly} onClick={() => onDati({ riempimento: String(v) })}
                className={`h-9 min-w-9 px-1.5 rounded-sm border text-xs font-semibold disabled:opacity-50 ${riemp === v ? "bg-ink text-paper border-ink" : "border-ink/30 hover:bg-muted"}`}>{v}</button>
            ))}
          </div>
          <span className="text-[11px] text-muted-foreground">
            {riemp === null
              ? `Vuoto = standard${profilo ? ` della ${profilo.nome}: ${profilo.riempimentoPct}%` : ""}`
              : <button type="button" disabled={readOnly} className="underline" onClick={() => onDati({ riempimento: "" })}>torna allo standard{profilo ? ` (${profilo.riempimentoPct}%)` : ""}</button>}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-[19px]">
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,.stl,.obj" className="hidden"
            onChange={(e) => { void scegli(e.target.files?.[0]); e.target.value = ""; }} />
          <button type="button" disabled={readOnly} onClick={() => fileRef.current?.click()}
            className="h-9 px-3 border-2 border-ink/30 rounded-sm text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-muted disabled:opacity-50">
            <ImagePlus className="w-4 h-4" /> {immagine || modello ? "Cambia file" : "Carica immagine o modello 3D"}
          </button>
          <button type="button" disabled={readOnly || leggo || manca.length > 0 || (!!modello && fuoriScala)} onClick={leggi}
            className="h-9 px-4 rounded-sm bg-ink text-paper text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-40">
            {leggo ? <Loader2 className="w-4 h-4 animate-spin" /> : <ScanSearch className="w-4 h-4" />} {leggo ? "Leggo…" : modello ? "Calcola" : "Leggi"}
          </button>
        </div>
      </div>

      {modello && misureModello && scala && (
        <div className="text-xs space-y-1 border rounded-sm p-2 bg-muted/30">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-semibold inline-flex items-center gap-1"><Box className="w-3.5 h-3.5" /> {modello.nome}</span>
            <span>{misureModello.triangoli.toLocaleString("it-IT")} facce</span>
            <span>{mm(misureModello.ingombro[0] * scala.scala)} × {mm(misureModello.ingombro[1] * scala.scala)} × {mm(misureModello.ingombro[2] * scala.scala)} mm</span>
            <label className="inline-flex items-center gap-1">
              In alto nel file:
              <select value={su} disabled={readOnly} onChange={(e) => cambiaAsse(e.target.value as AsseSu)} className="h-7 rounded-sm border bg-background px-1">
                <option value="z">asse Z (file per la stampa)</option>
                <option value="y">asse Y (programmi di grafica)</option>
              </select>
            </label>
          </div>
          <p className="text-muted-foreground">
            {scala.daMisura === null
              ? "Misure prese dal file, in millimetri: non serve scriverle. Dopo il calcolo compaiono nei tre campi."
              : `Modello portato ${["alla larghezza", "alla profondità", "all'altezza"][scala.daMisura]} scritta nella riga; le altre misure seguono le sue proporzioni.`}
            {" "}Peso e tempo si calcolano dal volume e dalla superficie del modello, senza chiamare Claude. Se il pezzo è disegnato sdraiato, cambia l'asse.
          </p>
          {fuoriScala && (
            <p className="font-semibold text-amber-700">
              {scala.daMisura === null
                ? `Il file dice che il pezzo misura ${mm(Math.max(...misureModello.ingombro))} mm sul lato più lungo: non è in scala vera. Scrivi l'altezza che deve avere e il modello viene portato a quella.`
                : "Con la misura che hai scritto il pezzo esce sotto i 5 mm o sopra i 3 metri: controllala."}
            </p>
          )}
          {scala.discordi && <p className="font-semibold text-amber-700">Le misure che hai scritto non hanno le proporzioni del modello: vale {["la larghezza", "la profondità", "l'altezza"][scala.daMisura ?? 2]}, le altre restano come le hai scritte ma il calcolo segue il modello.</p>}
          {!misureModello.chiuso && <p className="font-semibold text-amber-700">Il modello non è una superficie chiusa: il volume può essere sbagliato.</p>}
        </div>
      )}

      {manca.length > 0 && !readOnly && (
        <p className="text-xs text-muted-foreground">Per leggere {manca.length === 1 ? "manca" : "mancano"}: {manca.join(", ")}. Vanno bene la foto del pezzo, un render, la schermata del programma di stampa, oppure il modello 3D (STL o OBJ), che dà il risultato più preciso.</p>
      )}
      {multi && profilo && !profilo.multicolore && (
        <p className="text-xs font-semibold text-amber-700">La {profilo.nome} stampa un colore solo: per il multicolore scegli l'altra stampante. Peso, tempo e prezzo restano quelli del monocolore.</p>
      )}
      {multi && profilo?.multicolore && (
        <p className="text-xs text-muted-foreground">Multicolore, {nColori} colori: i cambi testa si contano dentro il tempo di stampa, {SECONDI_CAMBIO} secondi per ogni colore in più in ogni layer dove i colori stanno insieme; lì c'è anche lo spurgo. Se il secondo colore è solo una scritta o una fascia, scrivi quanta altezza occupa.</p>
      )}
      {superata && (
        <p className="text-sm font-semibold text-amber-700 flex gap-1.5"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          Hai cambiato colori o riempimento dopo la lettura: peso, tempo e prezzo sono ancora quelli di prima. Premi «Leggi» per aggiornarli.
        </p>
      )}
      {misureSuperate && (
        <p className="text-sm font-semibold text-amber-700 flex gap-1.5"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          Hai cambiato le misure dopo la lettura: peso, tempo e prezzo sono ancora quelli delle misure di prima. {lettura?.daModello ? "Ricarica il modello 3D e premi «Calcola»" : "Premi «Leggi»"} per aggiornarli.
        </p>
      )}
      {errore && <p className="text-sm text-destructive flex gap-1.5"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> {errore}</p>}

      {/* la casella per dire al lettore che cosa stampare: sempre disponibile per le immagini, in evidenza quando è lui a chiederlo */}
      {!modello && !readOnly && (
        <div className={chiede ? "border-2 border-ink rounded-sm p-3 space-y-2 bg-muted/40" : "space-y-1"}>
          <label className="flex flex-col gap-1">
            <span className={etichetta}>{chiede ? "Rispondi al lettore: che cosa va stampato?" : "Che cosa stampare (facoltativo)"}</span>
            <textarea
              className="w-full rounded-sm border-2 border-input bg-background px-2 py-1.5 text-sm min-h-[38px]" rows={chiede ? 2 : 1}
              value={indicazioni} placeholder="es. solo le persone · solo il vaso a sinistra · senza la base"
              onChange={(e) => onDati({ indicazioni: e.target.value })}
              onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void leggi(); } }}
            />
          </label>
          {chiede && (
            <div className="flex items-center gap-3 flex-wrap">
              <button type="button" disabled={leggo || manca.length > 0 || !indicazioni.trim()} onClick={leggi}
                className="h-9 px-4 rounded-sm bg-ink text-paper text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-40">
                {leggo ? <Loader2 className="w-4 h-4 animate-spin" /> : <ScanSearch className="w-4 h-4" />} {leggo ? "Leggo…" : "Rileggi con questa indicazione"}
              </button>
              <span className="text-xs text-muted-foreground">Scrivi che cosa prendere dall'immagine: il lettore stima solo quello, alla misura che hai dato.</span>
            </div>
          )}
        </div>
      )}

      {(immagine || foto || lettura) && (
        <div className={`grid gap-4 ${immagine || foto ? "md:grid-cols-[160px_1fr]" : ""}`}>
          {(immagine || foto) && (
            <div className="space-y-1">
              <img src={immagine?.anteprima ?? foto ?? ""} alt="Immagine del pezzo" className="w-full max-h-48 object-contain border rounded-sm bg-white" />
              <div className="text-[11px] text-muted-foreground flex items-center justify-between gap-2">
                <span>{foto ? "Esce sul preventivo" : "Non esce sul preventivo"}</span>
                {foto && !readOnly && <button type="button" className="underline" onClick={() => { onFoto(null); setImmagine(null); }}>Togli dal preventivo</button>}
              </div>
              {foto && !immagine && !modello && !readOnly && <div className="text-[11px] text-muted-foreground">Per leggere di nuovo ricarica il file.</div>}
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
                {lettura.daModello
                  ? `Calcolato dal modello 3D, ±${lettura.incertezzaPct}% sul peso; il tempo dipende dalla portata media del profilo e va confrontato con le stampe vere.`
                  : lettura.daSlicer
                  ? "Peso e tempo letti dalla schermata del programma di stampa."
                  : `Stima da ${lettura.tipoImmagine === "render" ? "render" : "foto"}, ±${lettura.incertezzaPct}%: prima di confermare un preventivo importante controlla col programma di stampa.`}
                {" "}Peso e tempo sono stati scritti nella riga e si possono correggere a mano.
              </p>
              {!lettura.daSlicer && (
                <table className="text-xs">
                  <tbody className="[&_td]:pr-4 [&_td:last-child]:text-right [&_td:last-child]:font-mono">
                    {VOCI.filter(([k]) => lettura.voci[k] > 0).map(([k, nome]) => <tr key={k}><td>{k === "pareti" && lettura.daModello ? "Pareti e chiusure" : nome}</td><td>{num(lettura.voci[k], 0)} g</td></tr>)}
                    {lettura.layer > 0 && <tr><td>Layer</td><td>{lettura.layer}</td></tr>}
                    {lettura.cambiColore > 0 && (
                      <tr>
                        <td>Cambi testa{lettura.quotaMulticolore ? ` (${lettura.quotaMulticolore}% dell'altezza a più colori)` : ""}</td>
                        <td>{lettura.cambiColore} = {num((lettura.cambiColore * SECONDI_CAMBIO) / 3600, 1)} h, già nel tempo</td>
                      </tr>
                    )}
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
