import { useEffect, useMemo, useState } from "react";
import { Box, ChevronDown, ChevronUp, Plus, Trash2 } from "lucide-react";
import { useSharedCloudState } from "@/hooks/useSharedCloudState";
import { eur, num, uid } from "@/lib/format";
import {
  PARAMETRI_3D_DEFAULT,
  Lavoro3d,
  Parametri3d,
  Stampante3d,
  calcolaLavoro3d,
  idrataParametri3d,
} from "@/lib/stampa3d";

/** Chiave del carrello nel draft di progetto (officina:state.salesCarts.stampa3d).
 *  Le righe passano così al Riepilogo come "Vendite" (senza margine: il prezzo è
 *  già di vendita), al preventivo del Gestionale e alla commessa nel Flow. */
export const CART_KEY_3D = "stampa3d";
const DRAFT_STATE_KEY = "officina:state";
const PARAMETRI_KEY = "stampa3d:parametri:v1";
/** costante di modulo: un array nuovo a ogni render farebbe ricaricare i parametri di continuo */
const PARAMETRI_LS_KEYS = [PARAMETRI_KEY];

type Riga = {
  id: string;
  descrizione: string;
  stampanteId: string;
  costoProgramma: string;
  oreStampa: string;
  quantita: string;
  orePreparazione: string;
  oreFinitura: string;
};

const num0 = (v: string) => {
  const x = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(x) ? x : 0;
};

const rigaVuota = (stampanteId: string): Riga => ({
  id: uid(),
  descrizione: "",
  stampanteId,
  costoProgramma: "",
  oreStampa: "",
  quantita: "1",
  orePreparazione: "0,25",
  oreFinitura: "0",
});

const comeLavoro = (r: Riga): Lavoro3d => ({
  id: r.id,
  descrizione: r.descrizione,
  stampanteId: r.stampanteId,
  costoProgramma: num0(r.costoProgramma),
  oreStampa: num0(r.oreStampa),
  quantita: Math.max(1, Math.floor(num0(r.quantita) || 1)),
  orePreparazione: num0(r.orePreparazione),
  oreFinitura: num0(r.oreFinitura),
});

const leggiRighe = (): Riga[] => {
  try {
    const raw = window.localStorage.getItem(DRAFT_STATE_KEY);
    const list = raw ? JSON.parse(raw)?.salesCarts?.[CART_KEY_3D] : null;
    if (!Array.isArray(list)) return [];
    return list
      .map((l: any) => (l?.lavoro3d && typeof l.lavoro3d === "object" ? { ...l.lavoro3d, id: l.id || uid() } : null))
      .filter(Boolean) as Riga[];
  } catch { return []; }
};

const scriviCarrello = (righe: Riga[], p: Parametri3d) => {
  try {
    const raw = window.localStorage.getItem(DRAFT_STATE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const cart = righe
      .filter((r) => num0(r.oreStampa) > 0 || num0(r.costoProgramma) > 0)
      .map((r) => {
        const l = comeLavoro(r);
        const c = calcolaLavoro3d(l, p);
        const nome = r.descrizione.trim() ? `Stampa 3D · ${r.descrizione.trim()}` : "Stampa 3D";
        // Va sul preventivo del cliente: niente ore né stampante, solo cosa riceve.
        const dettagli = l.oreFinitura > 0 ? "finitura inclusa" : "senza finitura";
        return {
          id: r.id,
          materialId: "",
          qty: l.quantita,
          name: nome,
          variant: dettagli,
          unit: "pz",
          priceSell: c.prezzoPezzo,
          pricePurchase: 0,
          category: CART_KEY_3D,
          lavoro3d: r,
        };
      });
    const salesCarts = { ...(parsed?.salesCarts || {}) };
    if (cart.length === 0) delete salesCarts[CART_KEY_3D];
    else salesCarts[CART_KEY_3D] = cart;
    const updated: any = { ...parsed };
    if (Object.keys(salesCarts).length === 0) delete updated.salesCarts;
    else updated.salesCarts = salesCarts;
    const serialized = JSON.stringify(updated);
    if (serialized === raw) return;
    window.localStorage.setItem(DRAFT_STATE_KEY, serialized);
    window.dispatchEvent(new CustomEvent("officina:draft-state-changed"));
  } catch { /* ignore */ }
};

const inputCls = "h-9 w-full rounded-sm border-2 border-input bg-background px-2 text-sm";

function Campo({ label, value, onChange, suffix, wide }: {
  label: string; value: string; onChange: (v: string) => void; suffix?: string; wide?: boolean;
}) {
  return (
    <label className={`flex flex-col gap-1 ${wide ? "col-span-2" : ""}`}>
      <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">{label}</span>
      <div className="flex items-center gap-1">
        <input className={inputCls} inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} />
        {suffix && <span className="text-xs text-muted-foreground shrink-0">{suffix}</span>}
      </div>
    </label>
  );
}

function CampoNumero({ label, value, onChange, suffix }: {
  label: string; value: number; onChange: (v: number) => void; suffix?: string;
}) {
  const [txt, setTxt] = useState(String(value).replace(".", ","));
  useEffect(() => {
    if (num0(txt) !== value) setTxt(String(value).replace(".", ","));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <Campo
      label={label}
      value={txt}
      suffix={suffix}
      onChange={(v) => { setTxt(v); onChange(num0(v)); }}
    />
  );
}

export function Stampa3dView() {
  const { state: rawParametri, setState: setRawParametri, status } =
    useSharedCloudState<Parametri3d>(PARAMETRI_KEY, PARAMETRI_3D_DEFAULT, {
      hydrate: idrataParametri3d,
      localStorageKeys: PARAMETRI_LS_KEYS,
    });
  const parametri = useMemo(() => idrataParametri3d(rawParametri), [rawParametri]);
  const setP = (patch: Partial<Parametri3d>) => setRawParametri({ ...parametri, ...patch });
  const setStampante = (id: string, patch: Partial<Stampante3d>) =>
    setP({ stampanti: parametri.stampanti.map((s) => (s.id === id ? { ...s, ...patch } : s)) });

  const primaStampante = parametri.stampanti[0]?.id ?? "bambu";
  const [righe, setRighe] = useState<Riga[]>(() => {
    const r = leggiRighe();
    return r.length > 0 ? r : [rigaVuota(primaStampante)];
  });
  const [apriParametri, setApriParametri] = useState(false);

  useEffect(() => { scriviCarrello(righe, parametri); }, [righe, parametri]);

  // Cambio scheda progetto: ricarica le righe della nuova scheda.
  useEffect(() => {
    const onLoaded = () => {
      const r = leggiRighe();
      setRighe(r.length > 0 ? r : [rigaVuota(primaStampante)]);
    };
    window.addEventListener("officina:draft-state-loaded", onLoaded);
    return () => window.removeEventListener("officina:draft-state-loaded", onLoaded);
  }, [primaStampante]);

  const upd = (id: string, patch: Partial<Riga>) =>
    setRighe((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const rm = (id: string) =>
    setRighe((rs) => (rs.length > 1 ? rs.filter((r) => r.id !== id) : [rigaVuota(primaStampante)]));

  const calcoli = righe.map((r) => calcolaLavoro3d(comeLavoro(r), parametri));
  const totale = calcoli.reduce((s, c, i) =>
    s + (num0(righe[i].oreStampa) > 0 || num0(righe[i].costoProgramma) > 0 ? c.prezzo : 0), 0);

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b-2 border-ink flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-3xl md:text-4xl font-semibold leading-none flex items-center gap-3">
            <Box className="w-7 h-7" /> Stampa 3D
          </h2>
          <p className="text-sm text-muted-foreground mt-2">
            Inserisci i costi che dà il programma e le ore: il prezzo esce già di vendita (+ IVA) e va nel Riepilogo tra le Vendite, senza margine sopra.
          </p>
        </div>
        <div className="text-right">
          <div className="text-[10px] uppercase tracking-widest text-muted-foreground">Totale stampa 3D</div>
          <div className="font-display text-2xl font-semibold">{eur(totale)} <span className="text-xs text-muted-foreground">+ IVA</span></div>
        </div>
      </div>

      {righe.map((r, i) => {
        const c = calcoli[i];
        const qta = Math.max(1, Math.floor(num0(r.quantita) || 1));
        return (
          <section key={r.id} className="panel p-4 md:p-6 space-y-4">
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 flex-1 min-w-[220px]">
                <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Descrizione pezzo</span>
                <input className={inputCls} value={r.descrizione} placeholder="es. capitello colonna, logo in rilievo…"
                  onChange={(e) => upd(r.id, { descrizione: e.target.value })} />
              </label>
              <label className="flex flex-col gap-1 min-w-[220px]">
                <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Stampante</span>
                <select className={inputCls} value={r.stampanteId} onChange={(e) => upd(r.id, { stampanteId: e.target.value })}>
                  {parametri.stampanti.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
                </select>
              </label>
              <button type="button" onClick={() => rm(r.id)} title="Togli questo pezzo"
                className="h-9 px-2 border-2 border-ink/30 rounded-sm text-ink/60 hover:bg-destructive hover:text-destructive-foreground hover:border-destructive">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <Campo label="Costi dal programma a pezzo" suffix="€" value={r.costoProgramma} onChange={(v) => upd(r.id, { costoProgramma: v })} />
              <Campo label="Ore di stampa a pezzo" suffix="h" value={r.oreStampa} onChange={(v) => upd(r.id, { oreStampa: v })} />
              <Campo label="Quantità" suffix="pz" value={r.quantita} onChange={(v) => upd(r.id, { quantita: v })} />
              <Campo label="Preparazione file (una volta)" suffix="h" value={r.orePreparazione} onChange={(v) => upd(r.id, { orePreparazione: v })} />
              <Campo label="Finitura a pezzo" suffix="h" value={r.oreFinitura} onChange={(v) => upd(r.id, { oreFinitura: v })} />
            </div>

            <div className="grid md:grid-cols-[1fr_260px] gap-4 items-start">
              <table className="w-full text-sm">
                <tbody className="[&_td]:py-1 [&_td:last-child]:text-right [&_td:last-child]:font-mono">
                  <tr><td>Materiali con scarti (×{num(parametri.moltiplicatoreMateriali, 2)})</td><td>{eur(c.materiali)}</td></tr>
                  <tr><td>Ore macchina, scala decrescente ({eur(c.stampante?.tariffaOra ?? 0)}/h piena)</td><td>{eur(c.oreMacchina)}</td></tr>
                  {c.riserva > 0 && <tr><td>Riserva rischio ({num(c.stampante?.riservaPct ?? 0, 0)}%)</td><td>{eur(c.riserva)}</td></tr>}
                  {c.scontoQtaPct > 0 && <tr><td>Sconto quantità sulla stampa</td><td>−{num(c.scontoQtaPct, 0)}%</td></tr>}
                  <tr><td>Stampa a pezzo</td><td>{eur(c.stampaPezzo)}</td></tr>
                  {c.finituraPezzo > 0 && <tr><td>Finitura a pezzo</td><td>{eur(c.finituraPezzo)}</td></tr>}
                  <tr><td>Preparazione file</td><td>{eur(c.preparazione)}</td></tr>
                  <tr className="border-t"><td>Totale calcolato ({qta} pz)</td><td>{eur(c.totaleCalcolato)}</td></tr>
                  <tr><td className="text-muted-foreground">Costo vivo (programma + manodopera)</td><td className="text-muted-foreground">{eur(c.costoVivo)}</td></tr>
                </tbody>
              </table>
              <div className="border-2 border-dept bg-dept-soft/40 rounded-sm p-4 text-right">
                <div className="text-[10px] uppercase tracking-widest text-muted-foreground">Prezzo al cliente</div>
                <div className="font-display text-3xl font-semibold">{eur(c.prezzo)}</div>
                <div className="text-xs text-muted-foreground">+ IVA · {eur(c.prezzoPezzo)} a pezzo</div>
                {c.alMinimo && (
                  <div className="mt-2 text-xs font-semibold text-amber-700">Portato al minimo d'ordine ({eur(c.minimo)})</div>
                )}
              </div>
            </div>
          </section>
        );
      })}

      <button type="button" onClick={() => setRighe((rs) => [...rs, rigaVuota(primaStampante)])}
        className="inline-flex items-center gap-2 px-3 py-2 border-2 border-ink rounded-sm text-xs uppercase tracking-wider font-semibold hover:bg-ink hover:text-paper">
        <Plus className="w-4 h-4" /> Aggiungi pezzo
      </button>

      <section className="panel">
        <button type="button" onClick={() => setApriParametri((v) => !v)}
          className="w-full flex items-center justify-between px-4 md:px-6 py-3 text-left">
          <span className="font-display text-lg font-semibold">Parametri e tariffe</span>
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            {status === "saving" ? "Salvataggio…" : status === "error" ? "Non salvato" : "Condivisi con tutti"}
            {apriParametri ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </span>
        </button>
        {apriParametri && (
          <div className="px-4 md:px-6 pb-6 space-y-6">
            <div className="space-y-3">
              <div className="text-[11px] uppercase tracking-widest font-semibold">Stampanti</div>
              {parametri.stampanti.map((s) => (
                <div key={s.id} className="grid grid-cols-2 md:grid-cols-[2fr_1fr_1fr_1fr_auto] gap-3 items-end">
                  <label className="flex flex-col gap-1 col-span-2 md:col-span-1">
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Nome</span>
                    <input className={inputCls} value={s.nome} onChange={(e) => setStampante(s.id, { nome: e.target.value })} />
                  </label>
                  <CampoNumero label="Tariffa oraria piena" suffix="€/h" value={s.tariffaOra} onChange={(v) => setStampante(s.id, { tariffaOra: v })} />
                  <CampoNumero label="Minimo d'ordine" suffix="€" value={s.minimo} onChange={(v) => setStampante(s.id, { minimo: v })} />
                  <CampoNumero label="Riserva rischio" suffix="%" value={s.riservaPct} onChange={(v) => setStampante(s.id, { riservaPct: v })} />
                  <button type="button" title="Togli stampante" disabled={parametri.stampanti.length <= 1}
                    onClick={() => setP({ stampanti: parametri.stampanti.filter((x) => x.id !== s.id) })}
                    className="h-9 px-2 border-2 border-ink/30 rounded-sm text-ink/60 hover:bg-destructive hover:text-destructive-foreground disabled:opacity-30">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
              <button type="button"
                onClick={() => setP({ stampanti: [...parametri.stampanti, { id: uid(), nome: "Nuova stampante", tariffaOra: 3, minimo: 30, riservaPct: 0 }] })}
                className="inline-flex items-center gap-2 px-3 py-1.5 border-2 border-ink/40 rounded-sm text-[11px] uppercase tracking-wider font-semibold">
                <Plus className="w-3.5 h-3.5" /> Aggiungi stampante
              </button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <CampoNumero label="Manodopera" suffix="€/h" value={parametri.manodoperaOra} onChange={(v) => setP({ manodoperaOra: v })} />
              <CampoNumero label="Moltiplicatore materiali" suffix="×" value={parametri.moltiplicatoreMateriali} onChange={(v) => setP({ moltiplicatoreMateriali: v })} />
            </div>

            <div>
              <div className="text-[11px] uppercase tracking-widest font-semibold mb-2">Scala ore macchina</div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <CampoNumero label="Tariffa piena fino a" suffix="h" value={parametri.soglia1Ore} onChange={(v) => setP({ soglia1Ore: v })} />
                <CampoNumero label="Poi sconto" suffix="%" value={parametri.sconto1Pct} onChange={(v) => setP({ sconto1Pct: v })} />
                <CampoNumero label="Oltre" suffix="h" value={parametri.soglia2Ore} onChange={(v) => setP({ soglia2Ore: v })} />
                <CampoNumero label="Sconto" suffix="%" value={parametri.sconto2Pct} onChange={(v) => setP({ sconto2Pct: v })} />
              </div>
            </div>

            <div>
              <div className="text-[11px] uppercase tracking-widest font-semibold mb-2">Sconto quantità (sulla sola stampa)</div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <CampoNumero label="Da" suffix="pz" value={parametri.qta1} onChange={(v) => setP({ qta1: v })} />
                <CampoNumero label="Sconto" suffix="%" value={parametri.scontoQta1Pct} onChange={(v) => setP({ scontoQta1Pct: v })} />
                <CampoNumero label="Da" suffix="pz" value={parametri.qta2} onChange={(v) => setP({ qta2: v })} />
                <CampoNumero label="Sconto" suffix="%" value={parametri.scontoQta2Pct} onChange={(v) => setP({ scontoQta2Pct: v })} />
              </div>
            </div>

            <button type="button" onClick={() => setRawParametri(PARAMETRI_3D_DEFAULT)}
              className="text-xs underline text-muted-foreground hover:text-ink">
              Ripristina i valori di partenza
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

export default Stampa3dView;
