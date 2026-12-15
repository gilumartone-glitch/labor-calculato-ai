import { useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronUp, Scissors, Timer, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useReadOnly } from "@/components/ReadOnlyBoundary";
import { usePermissions } from "@/hooks/usePermissions";
import { useSharedCloudState } from "@/hooks/useSharedCloudState";
import {
  MM_PER, PARAMETRI_TAGLIO_DEFAULT, componiContorni, durata, idrataParametriTaglio, leggiDxf, leggiSvg,
  eImmagine, lineeLeggere, misura, modoProbabile, sogliaAutomatica, stimaTaglio, tipoFile, tracciaImmagine,
  type Disegno, type FileTaglio, type Immagine, type ModoImmagine, type MaterialeTaglio, type ParametriTaglio, type StimaMacchina, type Unita,
} from "@/lib/taglio-sim";

const PARAMETRI_KEY = "taglio:parametri:v1";
/** costante di modulo: un array nuovo a ogni render farebbe ricaricare i parametri di continuo */
const PARAMETRI_LS_KEYS = [PARAMETRI_KEY];

const num0 = (v: string) => {
  const x = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(x) ? x : 0;
};
const it = (n: number, decimali = 0) => n.toLocaleString("it-IT", { maximumFractionDigits: decimali, minimumFractionDigits: 0 });

/** «3:1000, 5:500» ⇄ punti spessore:velocità del laser. */
const puntiInTesto = (m: MaterialeTaglio) => (m.laser ? m.laser.punti.map((p) => `${it(p.spessore, 1)}:${Math.round(p.velocita)}`).join("  ") : "");
const testoInPunti = (t: string) =>
  t.split(/[\s;]+/).map((x) => x.split(":")).filter((x) => x.length === 2)
    .map(([s, v]) => ({ spessore: num0(s), velocita: num0(v) })).filter((p) => p.spessore > 0 && p.velocita > 0)
    .sort((a, b) => a.spessore - b.spessore);

/**
 * Simulatore del tempo di taglio: si carica il disegno (DXF o SVG), si dice materiale, spessore
 * e pezzi, e si legge il tempo col pantografo e col laser, uno accanto all'altro.
 * I numeri delle macchine li tiene il responsabile del taglio nei «Parametri».
 */
export const SimulatoreTaglio = ({ onAggiungi }: { /** se c'è, il disegno si può salvare sul pezzo: finisce nel preventivo */ onAggiungi?: (f: FileTaglio) => void }) => {
  const readOnly = useReadOnly();
  const [aperto, setAperto] = useState(false);
  const { state: grezzi, setState: salvaParametri } = useSharedCloudState<ParametriTaglio>(PARAMETRI_KEY, PARAMETRI_TAGLIO_DEFAULT, {
    hydrate: idrataParametriTaglio,
    localStorageKeys: PARAMETRI_LS_KEYS,
  });
  const parametri = useMemo(() => idrataParametriTaglio(grezzi), [grezzi]);
  const { isResponsabile, loading: permessiInCaricamento } = usePermissions();
  const responsabile = !permessiInCaricamento && isResponsabile("taglio") && !readOnly;

  const [nomeFile, setNomeFile] = useState("");
  const [disegno, setDisegno] = useState<Disegno | null>(null);
  const [errore, setErrore] = useState("");
  const [unita, setUnita] = useState<Unita>("mm");
  const [materialeId, setMaterialeId] = useState("mdf");
  const [spessore, setSpessore] = useState("10");
  const [pezzi, setPezzi] = useState("1");
  const [mostraParametri, setMostraParametri] = useState(false);
  const [bozza, setBozza] = useState<ParametriTaglio | null>(null);
  /** cambia quando si salva o si annulla: i campi si ricaricano coi valori veri */
  const [versione, setVersione] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  /** "dxf" | "svg" | "immagine": cambia come si legge e come si disegna l'anteprima */
  const [tipo, setTipo] = useState<"dxf" | "svg" | "immagine" | null>(null);
  // immagini: i punti letti, e come ricavarne i contorni
  const [immagine, setImmagine] = useState<Immagine | null>(null);
  const [soglia, setSoglia] = useState(128);
  const [inverti, setInverti] = useState(false);
  const [modo, setModo] = useState<ModoImmagine>("pieno");
  const [larghezzaReale, setLarghezzaReale] = useState("");

  const pv = bozza ?? parametri;
  const materiale = pv.materiali.find((m) => m.id === materialeId) ?? pv.materiali[0];

  const carica = async (file: File | undefined) => {
    if (!file) return;
    setErrore("");
    setNomeFile(file.name);
    try {
      if (eImmagine(file.name, file.type)) {
        const im = await leggiImmagine(file);
        const s0 = sogliaAutomatica(im);
        // chiaro su scuro: se più di metà risulta «disegno», il disegno è la parte chiara
        let scuri = 0;
        for (let p = 0; p < im.w * im.h; p++) if ((im.dati[p * 4] + im.dati[p * 4 + 1] + im.dati[p * 4 + 2]) / 3 <= s0 && im.dati[p * 4 + 3] > 127) scuri++;
        const inv = scuri > (im.w * im.h) / 2;
        setImmagine(im); setSoglia(s0); setInverti(inv); setModo(modoProbabile(im, s0, inv));
        setLarghezzaReale(""); setDisegno(null); setTipo("immagine");
        return;
      }
      const testo = await file.text();
      const t = tipoFile(file.name, testo);
      if (!t) {
        setDisegno(null); setImmagine(null); setTipo(null);
        setErrore("Leggo DXF, SVG e immagini (JPG, PNG). I file di Illustrator e i PDF vanno esportati in DXF o SVG.");
        return;
      }
      const d = t === "dxf" ? leggiDxf(testo) : leggiSvg(testo);
      setImmagine(null); setTipo(t);
      setDisegno(d);
      setUnita(d.unita ?? "mm");
    } catch {
      setDisegno(null); setImmagine(null); setTipo(null);
      setErrore("Non riesco a leggere questo file.");
    }
  };

  // dall'immagine: i contorni si rifanno quando cambiano soglia, verso o modo
  const tracciato = useMemo(() => (immagine ? tracciaImmagine(immagine, { soglia, inverti, modo }) : null), [immagine, soglia, inverti, modo]);
  const letto: Disegno | null = tracciato ?? disegno;
  /** millimetri per punto dell'immagine: dalla larghezza vera del pezzo detta dall'utente */
  const mmPerPunto = tracciato && tracciato.larghezzaPunti > 0 && num0(larghezzaReale) > 0 ? num0(larghezzaReale) / tracciato.larghezzaPunti : 0;
  const contorni = useMemo(() => {
    if (tracciato) return mmPerPunto > 0 ? componiContorni(tracciato.tratti, mmPerPunto, 1.5 * mmPerPunto) : componiContorni(tracciato.tratti, 1, 1.5);
    return disegno ? componiContorni(disegno.tratti, MM_PER[unita]) : [];
  }, [tracciato, mmPerPunto, disegno, unita]);
  /** con un'immagine i tempi hanno senso solo quando si sa la misura vera */
  const misureVere = !tracciato || mmPerPunto > 0;
  const misure = useMemo(() => misura(contorni), [contorni]);
  const stima = useMemo(
    () => (materiale ? stimaTaglio(misure, materiale, num0(spessore), Math.max(1, Math.floor(num0(pezzi))), pv) : null),
    [misure, materiale, spessore, pezzi, pv],
  );
  const piuVeloce = stima && stima.cnc.fattibile && stima.laser.fattibile ? (stima.cnc.totale <= stima.laser.totale ? "cnc" : "laser") : null;

  // anteprima: i contorni nel loro ingombro
  const anteprima = useMemo(() => {
    if (!contorni.length) return null;
    let minX = Infinity, minY = Infinity;
    for (const c of contorni) for (const p of c.punti) { if (p.x < minX) minX = p.x; if (p.y < minY) minY = p.y; }
    const w = Math.max(misure.larghezza, 1), h = Math.max(misure.altezza, 1);
    const capovolgi = tipo === "dxf"; // nel DXF la y sale, in SVG e immagini scende
    const d = contorni.slice(0, 4000).map((c) =>
      c.punti.map((p, i) => `${i ? "L" : "M"}${(p.x - minX).toFixed(2)} ${(capovolgi ? h - (p.y - minY) : p.y - minY).toFixed(2)}`).join("") + (c.chiuso ? "Z" : ""),
    ).join("");
    return { d, w, h };
  }, [contorni, misure, tipo]);

  const setMat = (id: string, patch: Partial<MaterialeTaglio>) =>
    setBozza({ ...pv, materiali: pv.materiali.map((m) => (m.id === id ? { ...m, ...patch } : m)) });

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setAperto(true)}>
        <Timer className="w-3.5 h-3.5 mr-1.5" /> Simulatore tempo di taglio
      </Button>

      <Dialog open={aperto} onOpenChange={setAperto}>
        <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Scissors className="w-4 h-4" /> Simulatore tempo di taglio</DialogTitle>
            <DialogDescription>
              Carica il disegno o un'immagine, scegli materiale, spessore e pezzi: il tempo esce per il pantografo e per il laser.
              È una stima prudente, da correggere con i tagli veri.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-3 sm:grid-cols-[1fr_auto] items-end">
            <div>
              <p className="text-[11px] uppercase tracking-wider font-mono text-muted-foreground mb-1">Disegno (DXF, SVG) o immagine (JPG, PNG)</p>
              <input ref={fileRef} type="file" accept=".dxf,.svg,image/*" className="hidden" onChange={(e) => { void carica(e.target.files?.[0]); e.target.value = ""; }} />
              <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                <Upload className="w-3.5 h-3.5 mr-1.5" /> {nomeFile || "Scegli il file"}
              </Button>
            </div>
            {disegno && !immagine && (
              <label className="text-[12px]">
                <span className="block text-[11px] uppercase tracking-wider font-mono text-muted-foreground mb-1">Il disegno è in</span>
                <select value={unita} onChange={(e) => setUnita(e.target.value as Unita)} className="h-9 rounded-md border bg-background px-2 text-[13px]">
                  <option value="mm">millimetri</option>
                  <option value="cm">centimetri</option>
                  <option value="m">metri</option>
                  <option value="in">pollici</option>
                </select>
              </label>
            )}
          </div>

          {errore && <p className="text-sm text-destructive">{errore}</p>}
          {immagine && (
            <div className="border rounded-md p-3 space-y-2 bg-muted/20">
              <p className="text-[12px] text-muted-foreground">
                Da un'immagine il tempo è una stima per il preventivo: guarda l'anteprima e regola finché i contorni
                sono quelli che taglieresti. Per tagliare davvero il file va comunque vettorializzato.
              </p>
              <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto_auto] items-end">
                <label className="text-[12px]">
                  <span className="block text-[11px] uppercase tracking-wider font-mono text-muted-foreground mb-1">Larghezza vera del pezzo (mm)</span>
                  <Input value={larghezzaReale} onChange={(e) => setLarghezzaReale(e.target.value)} inputMode="decimal" placeholder="es. 1200" className="h-9" />
                </label>
                <label className="text-[12px]">
                  <span className="block text-[11px] uppercase tracking-wider font-mono text-muted-foreground mb-1">Che cosa si taglia</span>
                  <select value={modo} onChange={(e) => setModo(e.target.value as ModoImmagine)} className="h-9 rounded-md border bg-background px-2 text-[13px]">
                    <option value="pieno">Il bordo delle sagome piene</option>
                    <option value="linee">Le linee del disegno</option>
                  </select>
                </label>
                <label className="text-[12px]">
                  <span className="block text-[11px] uppercase tracking-wider font-mono text-muted-foreground mb-1">Soglia chiaro/scuro: {soglia}</span>
                  <input type="range" min={10} max={245} value={soglia} onChange={(e) => setSoglia(Number(e.target.value))} className="w-36" />
                </label>
                <label className="text-[12px] flex items-center gap-1.5 h-9">
                  <input type="checkbox" checked={inverti} onChange={(e) => setInverti(e.target.checked)} /> Disegno chiaro su fondo scuro
                </label>
              </div>
              {!misureVere && <p className="text-[12px] text-amber-700">Scrivi la larghezza vera del pezzo: senza, non posso calcolare né i metri né il tempo.</p>}
            </div>
          )}
          {letto?.avvisi.map((a) => (
            <p key={a} className="text-[12px] text-amber-700 flex gap-1.5"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> {a}</p>
          ))}

          {letto && contorni.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-[220px_1fr]">
              <div className="border rounded-md p-2 bg-muted/30 grid place-items-center min-h-[140px]">
                {anteprima && (
                  <svg viewBox={`${-anteprima.w * 0.02} ${-anteprima.h * 0.02} ${anteprima.w * 1.04} ${anteprima.h * 1.04}`} className="w-full max-h-[200px]">
                    <path d={anteprima.d} fill="none" stroke="currentColor" strokeWidth={Math.max(anteprima.w, anteprima.h) / 300} vectorEffect="non-scaling-stroke" />
                  </svg>
                )}
              </div>
              {!misureVere ? (
                <div className="text-[13px] space-y-1">
                  <p className="text-[11px] uppercase tracking-wider font-mono text-muted-foreground">Cosa ho trovato nell'immagine</p>
                  <p>Contorni: <b>{misure.contorni}</b>, di cui {misure.chiusi} chiusi</p>
                  <p className="text-muted-foreground text-[12px]">A sinistra c'è quello che verrebbe tagliato.</p>
                </div>
              ) : (
              <div className="text-[13px] space-y-1">
                <p className="text-[11px] uppercase tracking-wider font-mono text-muted-foreground">Cosa ho letto — controlla che le misure tornino</p>
                <p>Ingombro: <b>{it(misure.larghezza, 1)} × {it(misure.altezza, 1)} mm</b></p>
                <p>Lunghezza di taglio: <b>{it(misure.lunghezza / 1000, 2)} m</b></p>
                <p>Contorni (ingressi della macchina): <b>{misure.contorni}</b>, di cui {misure.chiusi} chiusi</p>
                <p>Angoli vivi: <b>{misure.angoli}</b> · Spostamenti a vuoto: <b>{it(misure.vuoto / 1000, 2)} m</b></p>
                {(misure.larghezza > 3100 || misure.altezza > 3100) && (
                  <p className="text-[12px] text-amber-700">L'ingombro supera i 3 metri: forse l'unità del disegno non è quella giusta.</p>
                )}
                {misure.larghezza < 5 && misure.altezza < 5 && (
                  <p className="text-[12px] text-amber-700">Il disegno è più piccolo di 5 mm: forse l'unità del disegno non è quella giusta.</p>
                )}
              </div>
              )}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-[12px]">
              <span className="block text-[11px] uppercase tracking-wider font-mono text-muted-foreground mb-1">Materiale</span>
              <select value={materiale?.id ?? ""} onChange={(e) => setMaterialeId(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-[13px]">
                {pv.materiali.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
              </select>
            </label>
            <label className="text-[12px]">
              <span className="block text-[11px] uppercase tracking-wider font-mono text-muted-foreground mb-1">Spessore (mm)</span>
              <Input value={spessore} onChange={(e) => setSpessore(e.target.value)} inputMode="decimal" className="h-9" />
            </label>
            <label className="text-[12px]">
              <span className="block text-[11px] uppercase tracking-wider font-mono text-muted-foreground mb-1">Pezzi</span>
              <Input value={pezzi} onChange={(e) => setPezzi(e.target.value)} inputMode="numeric" className="h-9" />
            </label>
          </div>

          {stima && contorni.length > 0 && misureVere && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Esito s={stima.cnc} pezzi={Math.max(1, Math.floor(num0(pezzi)))} migliore={piuVeloce === "cnc"} />
              <Esito s={stima.laser} pezzi={Math.max(1, Math.floor(num0(pezzi)))} migliore={piuVeloce === "laser"} />
            </div>
          )}
          {onAggiungi && stima && contorni.length > 0 && misureVere && (
            <div className="flex items-center gap-3 flex-wrap border rounded-md p-2 bg-muted/20">
              <Button size="sm" onClick={() => {
                const n = Math.max(1, Math.floor(num0(pezzi)));
                const leggere = lineeLeggere(contorni, tipo === "dxf");
                onAggiungi({
                  id: `t-${Date.now().toString(36)}`, nome: nomeFile || "disegno", pezzi: n,
                  larghezzaMm: leggere.larghezzaMm, altezzaMm: leggere.altezzaMm, linee: leggere.linee,
                  lunghezzaM: Math.round(misure.lunghezza) / 1000, materiale: materiale?.nome ?? "", spessoreMm: num0(spessore),
                  tempoCncSec: stima.cnc.fattibile ? Math.round(stima.cnc.totale) : null,
                  tempoLaserSec: stima.laser.fattibile ? Math.round(stima.laser.totale) : null,
                });
                setAperto(false);
              }}>Aggiungi al pezzo</Button>
              <span className="text-[12px] text-muted-foreground">
                Il disegno e il numero di pezzi compariranno nel preventivo, sotto il pezzo. I tempi restano qui: al cliente non vanno.
              </span>
            </div>
          )}
          {!letto && !errore && <p className="text-sm text-muted-foreground">Carica un disegno o un'immagine per vedere i tempi.</p>}

          {responsabile && (
            <div className="border-t pt-3">
              <button className="text-[13px] font-medium flex items-center gap-1" onClick={() => setMostraParametri((v) => !v)}>
                {mostraParametri ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />} Parametri del taglio
              </button>
              {mostraParametri && (
                <div className="mt-3 space-y-3" key={versione}>
                  <p className="text-[12px] text-muted-foreground">
                    Valori di partenza medio-bassi. Cronometra due o tre tagli veri e correggi qui: avanzamenti in mm/min,
                    passata e spessori in mm, tempi in secondi. Per il laser: coppie spessore:velocità, es. «3:1000 5:500».
                    Un campo vuoto vuol dire che quel materiale su quella macchina non si lavora.
                  </p>
                  <div className="grid gap-2 sm:grid-cols-4 text-[12px]">
                    <Campo etichetta="CNC rapido (mm/min)" valore={pv.cnc.rapido} onChange={(v) => setBozza({ ...pv, cnc: { ...pv.cnc, rapido: v } })} />
                    <Campo etichetta="CNC risalita per ingresso (s)" valore={pv.cnc.risalita} onChange={(v) => setBozza({ ...pv, cnc: { ...pv.cnc, risalita: v } })} />
                    <Campo etichetta="CNC accelerazione (mm/s²)" valore={pv.cnc.accelerazione} onChange={(v) => setBozza({ ...pv, cnc: { ...pv.cnc, accelerazione: v } })} />
                    <Campo etichetta="CNC attrezzaggio (min)" valore={pv.cnc.attrezzaggioMin} onChange={(v) => setBozza({ ...pv, cnc: { ...pv.cnc, attrezzaggioMin: v } })} />
                    <Campo etichetta="Laser rapido (mm/min)" valore={pv.laser.rapido} onChange={(v) => setBozza({ ...pv, laser: { ...pv.laser, rapido: v } })} />
                    <Campo etichetta="Laser accelerazione (mm/s²)" valore={pv.laser.accelerazione} onChange={(v) => setBozza({ ...pv, laser: { ...pv.laser, accelerazione: v } })} />
                    <Campo etichetta="Laser attrezzaggio (min)" valore={pv.laser.attrezzaggioMin} onChange={(v) => setBozza({ ...pv, laser: { ...pv.laser, attrezzaggioMin: v } })} />
                    <Campo etichetta="Margine di prudenza (%)" valore={pv.prudenza} onChange={(v) => setBozza({ ...pv, prudenza: v })} />
                  </div>
                  <div className="overflow-x-auto border rounded-md">
                    <table className="w-full text-[12px]">
                      <thead className="bg-muted/50 text-left">
                        <tr>
                          <th className="p-1.5">Materiale</th>
                          <th className="p-1.5">CNC avanz.</th>
                          <th className="p-1.5">Passata</th>
                          <th className="p-1.5">Affondo</th>
                          <th className="p-1.5">Sp. max</th>
                          <th className="p-1.5">Laser spessore:velocità</th>
                          <th className="p-1.5">Sfond. (s)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pv.materiali.map((m) => (
                          <RigaMateriale key={m.id} m={m} onChange={(patch) => setMat(m.id, patch)} />
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    <Button size="sm" variant="outline" onClick={() => {
                      const id = `m-${Date.now().toString(36)}`;
                      setBozza({ ...pv, materiali: [...pv.materiali, { id, nome: "Nuovo materiale", cnc: { avanzamento: 2000, passata: 4, affondo: 500, spessoreMax: 30 }, laser: null }] });
                    }}>Aggiungi materiale</Button>
                    <Button size="sm" disabled={!bozza} onClick={() => { if (bozza) { salvaParametri(idrataParametriTaglio(bozza)); setBozza(null); setVersione((v) => v + 1); } }}>Salva</Button>
                    <Button size="sm" variant="ghost" disabled={!bozza} onClick={() => { setBozza(null); setVersione((v) => v + 1); }}>Annulla le modifiche</Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};

/** Legge un'immagine nei suoi punti; le grandi si riducono, perché oltre non si guadagna precisione. */
async function leggiImmagine(file: File): Promise<Immagine> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, no) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => no(new Error("immagine illeggibile"));
      i.src = url;
    });
    const LATO = 1400;
    const k = Math.min(1, LATO / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
    const tela = document.createElement("canvas");
    tela.width = w; tela.height = h;
    const ctx = tela.getContext("2d");
    if (!ctx) throw new Error("tela non disponibile");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return { w, h, dati: ctx.getImageData(0, 0, w, h).data };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const Esito = ({ s, pezzi, migliore }: { s: StimaMacchina; pezzi: number; migliore: boolean }) => (
  <div className={`border rounded-md p-3 ${migliore ? "border-primary ring-1 ring-primary/40" : ""} ${s.fattibile ? "" : "opacity-70"}`}>
    <div className="flex items-center gap-2 mb-1">
      <p className="font-display font-semibold text-[14px] flex-1">{s.nome}</p>
      {migliore && <span className="text-[10px] uppercase tracking-wider font-mono text-primary">più veloce</span>}
    </div>
    {!s.fattibile ? (
      <p className="text-[13px] text-muted-foreground">{s.motivo}</p>
    ) : (
      <>
        <p className="text-2xl font-semibold tabular-nums">{durata(s.totale)}</p>
        <p className="text-[12px] text-muted-foreground mb-2">
          {pezzi > 1 ? `${pezzi} pezzi · ${durata(s.perPezzo)} a pezzo · ` : ""}{it(s.totale / 3600, 2)} ore macchina
        </p>
        <dl className="text-[12px] grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 tabular-nums">
          <dt>Taglio a {it(s.velocita)} mm/min{s.passate > 1 ? `, ${s.passate} passate` : ""}</dt><dd>{durata(s.taglio * pezzi)}</dd>
          <dt>Ingressi nel materiale</dt><dd>{durata(s.ingressi * pezzi)}</dd>
          <dt>Rallentamenti sugli angoli</dt><dd>{durata(s.angoli * pezzi)}</dd>
          <dt>Spostamenti a vuoto</dt><dd>{durata(s.vuoto * pezzi)}</dd>
          <dt>Margine di prudenza</dt><dd>{durata(s.prudenza * pezzi)}</dd>
          <dt>Attrezzaggio (una volta)</dt><dd>{durata(s.attrezzaggio)}</dd>
        </dl>
      </>
    )}
  </div>
);

const Campo = ({ etichetta, valore, onChange }: { etichetta: string; valore: number; onChange: (v: number) => void }) => (
  <label>
    <span className="block text-[11px] text-muted-foreground mb-0.5">{etichetta}</span>
    <Input defaultValue={String(valore).replace(".", ",")} onBlur={(e) => { const v = num0(e.target.value); if (v !== valore) onChange(v); }} inputMode="decimal" className="h-8 text-[12px]" />
  </label>
);

const cella = "h-7 text-[12px] px-1.5 min-w-[64px]";

const RigaMateriale = ({ m, onChange }: { m: MaterialeTaglio; onChange: (patch: Partial<MaterialeTaglio>) => void }) => {
  const cnc = (campo: "avanzamento" | "passata" | "affondo" | "spessoreMax", testo: string) => {
    const v = num0(testo);
    if (campo === "avanzamento" && v <= 0) return onChange({ cnc: null });
    const base = m.cnc ?? { avanzamento: 2000, passata: 4, affondo: 500, spessoreMax: 30 };
    onChange({ cnc: { ...base, [campo]: v } });
  };
  return (
    <tr className="border-t">
      <td className="p-1"><Input defaultValue={m.nome} onBlur={(e) => { if (e.target.value.trim() && e.target.value !== m.nome) onChange({ nome: e.target.value.trim() }); }} className={`${cella} min-w-[150px]`} /></td>
      <td className="p-1"><Input defaultValue={m.cnc ? String(m.cnc.avanzamento) : ""} onBlur={(e) => cnc("avanzamento", e.target.value)} placeholder="—" className={cella} /></td>
      <td className="p-1"><Input defaultValue={m.cnc ? String(m.cnc.passata).replace(".", ",") : ""} disabled={!m.cnc} onBlur={(e) => cnc("passata", e.target.value)} className={cella} /></td>
      <td className="p-1"><Input defaultValue={m.cnc ? String(m.cnc.affondo) : ""} disabled={!m.cnc} onBlur={(e) => cnc("affondo", e.target.value)} className={cella} /></td>
      <td className="p-1"><Input defaultValue={m.cnc ? String(m.cnc.spessoreMax) : ""} disabled={!m.cnc} onBlur={(e) => cnc("spessoreMax", e.target.value)} className={cella} /></td>
      <td className="p-1">
        <Input defaultValue={puntiInTesto(m)} placeholder="—" className={`${cella} min-w-[190px]`}
          onBlur={(e) => { const punti = testoInPunti(e.target.value); onChange({ laser: punti.length ? { punti, sfondamento: m.laser?.sfondamento ?? 1 } : null }); }} />
      </td>
      <td className="p-1"><Input defaultValue={m.laser ? String(m.laser.sfondamento).replace(".", ",") : ""} disabled={!m.laser} onBlur={(e) => { if (m.laser) onChange({ laser: { ...m.laser, sfondamento: num0(e.target.value) } }); }} className={cella} /></td>
    </tr>
  );
};
