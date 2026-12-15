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
  misura, stimaTaglio, tipoFile,
  type Disegno, type MaterialeTaglio, type ParametriTaglio, type StimaMacchina, type Unita,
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
export const SimulatoreTaglio = () => {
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

  const pv = bozza ?? parametri;
  const materiale = pv.materiali.find((m) => m.id === materialeId) ?? pv.materiali[0];

  const carica = async (file: File | undefined) => {
    if (!file) return;
    setErrore("");
    setNomeFile(file.name);
    try {
      const testo = await file.text();
      const tipo = tipoFile(file.name, testo);
      if (!tipo) {
        setDisegno(null);
        setErrore("Leggo solo file DXF e SVG. Da Illustrator, CorelDraw o AutoCAD: Esporta › DXF.");
        return;
      }
      const d = tipo === "dxf" ? leggiDxf(testo) : leggiSvg(testo);
      setDisegno(d);
      setUnita(d.unita ?? "mm");
    } catch {
      setDisegno(null);
      setErrore("Non riesco a leggere questo file.");
    }
  };

  const contorni = useMemo(() => (disegno ? componiContorni(disegno.tratti, MM_PER[unita]) : []), [disegno, unita]);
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
    const capovolgi = !nomeFile.toLowerCase().endsWith(".svg"); // nel DXF la y sale, nell'SVG scende
    const d = contorni.slice(0, 4000).map((c) =>
      c.punti.map((p, i) => `${i ? "L" : "M"}${(p.x - minX).toFixed(2)} ${(capovolgi ? h - (p.y - minY) : p.y - minY).toFixed(2)}`).join("") + (c.chiuso ? "Z" : ""),
    ).join("");
    return { d, w, h };
  }, [contorni, misure, nomeFile]);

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
              Carica il disegno, scegli materiale, spessore e pezzi: il tempo esce per il pantografo e per il laser.
              È una stima prudente, da correggere con i tagli veri.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-3 sm:grid-cols-[1fr_auto] items-end">
            <div>
              <p className="text-[11px] uppercase tracking-wider font-mono text-muted-foreground mb-1">Disegno (DXF o SVG)</p>
              <input ref={fileRef} type="file" accept=".dxf,.svg,image/svg+xml" className="hidden" onChange={(e) => { void carica(e.target.files?.[0]); e.target.value = ""; }} />
              <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                <Upload className="w-3.5 h-3.5 mr-1.5" /> {nomeFile || "Scegli il file"}
              </Button>
            </div>
            {disegno && (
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
          {disegno?.avvisi.map((a) => (
            <p key={a} className="text-[12px] text-amber-700 flex gap-1.5"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> {a}</p>
          ))}

          {disegno && contorni.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-[220px_1fr]">
              <div className="border rounded-md p-2 bg-muted/30 grid place-items-center min-h-[140px]">
                {anteprima && (
                  <svg viewBox={`${-anteprima.w * 0.02} ${-anteprima.h * 0.02} ${anteprima.w * 1.04} ${anteprima.h * 1.04}`} className="w-full max-h-[200px]">
                    <path d={anteprima.d} fill="none" stroke="currentColor" strokeWidth={Math.max(anteprima.w, anteprima.h) / 300} vectorEffect="non-scaling-stroke" />
                  </svg>
                )}
              </div>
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

          {stima && contorni.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Esito s={stima.cnc} pezzi={Math.max(1, Math.floor(num0(pezzi)))} migliore={piuVeloce === "cnc"} />
              <Esito s={stima.laser} pezzi={Math.max(1, Math.floor(num0(pezzi)))} migliore={piuVeloce === "laser"} />
            </div>
          )}
          {!disegno && !errore && <p className="text-sm text-muted-foreground">Carica un disegno per vedere i tempi.</p>}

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
