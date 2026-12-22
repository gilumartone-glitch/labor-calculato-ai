import { useReadOnly } from "@/components/ReadOnlyBoundary";
import { withSalesCart } from "@/lib/sales-cart";
import { useEffect, useMemo, useRef, useState } from "react";
import { Box, ChevronDown, ChevronUp, Link2, Link2Off, Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { useSharedCloudState } from "@/hooks/useSharedCloudState";
import { eur, num, uid } from "@/lib/format";
import { Lettore3d } from "./Lettore3d";
import { completaMisure, numeroColori, profiloPer, scalaMisure, scalaTutte, testoColore, testoRiempimento, type Lettura } from "@/lib/stampa3d-lettore";
import {
  PARAMETRI_3D_DEFAULT,
  Lavoro3d,
  Materiale3d,
  Parametri3d,
  PrezzoRilevato,
  Stampante3d,
  calcolaLavori3d,
  idrataParametri3d,
  materialiPer,
} from "@/lib/stampa3d";

/** Chiave del carrello nel draft di progetto (officina:state.salesCarts.stampa3d).
 *  Le righe passano così al Riepilogo come "Vendite" (senza margine: il prezzo è
 *  già di vendita), al preventivo del Gestionale e alla commessa nel Flow. */
export const CART_KEY_3D = "stampa3d";
const DRAFT_STATE_KEY = "officina:state";
const PARAMETRI_KEY = "stampa3d:parametri:v1";
/** costante di modulo: un array nuovo a ogni render farebbe ricaricare i parametri di continuo */
const PARAMETRI_LS_KEYS = [PARAMETRI_KEY];

/** Risposta del confronto con la concorrenza (funzione stampa3d-concorrenza). */
type EsitoConcorrenza = {
  fasciaMin: number;
  fasciaMax: number;
  prezzoTipico: number | null;
  giudizio: "sotto" | "in_linea" | "sopra";
  affidabilita: "bassa" | "media" | "alta";
  prezziRegistrati: number;
  motivazione: string;
  fontiWeb?: string[];
  consiglio: string;
  quando: string;
  /** prezzo a pezzo confrontato: se poi cambia, il giudizio è da rifare */
  prezzoConfrontato: number;
};

type Riga = {
  id: string;
  descrizione: string;
  stampanteId: string;
  /** id nel listino materiali; "" = Altro (nome libero in `materiale`). Assente nelle righe vecchie. */
  materialeId?: string;
  materiale: string;
  /** misure in cm: larghezza, profondità, altezza */
  dimX?: string;
  dimY?: string;
  dimZ?: string;
  /** cambiando un lato gli altri seguono in proporzione; non detto = sì da quando c'è una lettura */
  proporzioni?: boolean;
  /** le tre misure com'erano all'ultima lettura: se cambiano, la lettura è da rifare */
  misureLette?: string;
  /** testo libero delle righe vecchie ("30x50x50"): si divide nelle tre misure */
  dimensioni: string;
  pesoGrammi: string;
  esito?: EsitoConcorrenza | null;
  costoProgramma: string;
  oreStampa: string;
  quantita: string;
  orePreparazione: string;
  /** progettazione / modellazione 3D, una volta per lavoro */
  oreProgettazione?: string;
  oreFinitura: string;
  /** dati del lettore: colori e riempimento dati dall'utente, e l'ultima lettura fatta */
  colori?: string;
  /** monocolore o multicolore, e quanti colori: non definito nelle righe fatte prima della scelta */
  multicolore?: boolean;
  numeroColori?: string;
  /** % dell'altezza con più colori nello stesso layer */
  quotaMulticolore?: string;
  riempimento?: string;
  /** che cosa stampare, detto a parole al lettore */
  indicazioni?: string;
  lettura?: Lettura | null;
  /** immagine del pezzo in piccolo (JPEG, data:…): va sul preventivo. Nel carrello sta una volta sola, nel campo `foto` della riga. */
  immagine?: string;
};

const num0 = (v: string) => {
  const x = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(x) ? x : 0;
};

const rigaVuota = (stampanteId: string): Riga => ({
  id: uid(),
  descrizione: "",
  stampanteId,
  materialeId: stampanteId === "grande" ? "pla-pellet" : "pla",
  materiale: stampanteId === "grande" ? "PLA pellet" : "PLA",
  dimX: "",
  dimY: "",
  dimZ: "",
  dimensioni: "",
  pesoGrammi: "",
  esito: null,
  costoProgramma: "",
  oreStampa: "",
  quantita: "1",
  orePreparazione: "0,25",
  oreProgettazione: "0",
  oreFinitura: "0",
});

/** id del materiale della riga; le righe vecchie (solo nome) si riconoscono dal nome. */
const idMateriale = (r: Riga, p: Parametri3d): string => {
  if (typeof r.materialeId === "string") return r.materialeId;
  const nome = (r.materiale || "").trim().toLowerCase();
  return materialiPer(r.stampanteId, p).find((m) => m.nome.toLowerCase() === nome)?.id ?? "";
};

/** Le tre misure della riga; quelle vecchie scritte "30x50x50" si dividono qui. */
const misure = (r: Riga): [string, string, string] => {
  if (r.dimX !== undefined || r.dimY !== undefined || r.dimZ !== undefined) return [r.dimX ?? "", r.dimY ?? "", r.dimZ ?? ""];
  const parti = (r.dimensioni || "").split(/[x×*\s]+/i).map((x) => x.trim()).filter(Boolean);
  return [parti[0] ?? "", parti[1] ?? "", parti[2] ?? ""];
};
const testoMisure = (r: Riga): string => {
  const m = misure(r).map((x) => num0(x));
  return m.some((x) => x > 0) ? `${m.map((x) => String(x).replace(".", ",")).join(" × ")} cm` : "";
};
/** Volume utile in cm delle stampanti note, per avvisare quando un pezzo non ci entra. */
const VOLUME_CM: Record<string, number> = { bambu: 32, grande: 100 }; // Bambu H2C: 32 cm (piatto 325×320×325 mm)

const nomeMateriale = (r: Riga, p: Parametri3d): string => {
  const id = idMateriale(r, p);
  return (id && p.materiali.find((m) => m.id === id)?.nome) || r.materiale.trim();
};

const comeLavoro = (r: Riga, p: Parametri3d): Lavoro3d => ({
  id: r.id,
  descrizione: r.descrizione,
  stampanteId: r.stampanteId,
  materialeId: idMateriale(r, p),
  pesoGrammi: num0(r.pesoGrammi),
  costoProgramma: num0(r.costoProgramma),
  oreStampa: num0(r.oreStampa),
  quantita: Math.max(1, Math.floor(num0(r.quantita) || 1)),
  orePreparazione: num0(r.orePreparazione),
  oreProgettazione: num0(r.oreProgettazione ?? "0"),
  oreFinitura: num0(r.oreFinitura),
});

const leggiRighe = (): Riga[] => {
  try {
    const raw = window.localStorage.getItem(DRAFT_STATE_KEY);
    const list = raw ? JSON.parse(raw)?.salesCarts?.[CART_KEY_3D] : null;
    if (!Array.isArray(list)) return [];
    return list
      .map((l: any) => (l?.lavoro3d && typeof l.lavoro3d === "object"
        ? { ...rigaVuota(String(l.lavoro3d.stampanteId ?? "bambu")), ...l.lavoro3d, id: l.lavoro3d.id || l.id || uid(), ...(typeof l.foto === "string" ? { immagine: l.foto } : {}) }
        : null))
      .filter(Boolean) as Riga[];
  } catch { return []; }
};

const scriviCarrello = (righe: Riga[], p: Parametri3d) => {
  try {
    const raw = window.localStorage.getItem(DRAFT_STATE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const lavori = righe.map((r) => comeLavoro(r, p));
    const tutti = calcolaLavori3d(lavori, p);
    const cart = righe.flatMap((r, i) => {
        const l = lavori[i];
        const c = tutti[i];
        const descr = r.descrizione.trim();
        const righeCarrello: any[] = [];
        // Progettazione / modellazione: voce separata del preventivo, una volta per lavoro.
        // Se nel progetto c'è solo la progettazione, la riga di stampa non c'è.
        if (c.progettazione > 0) {
          righeCarrello.push({
            id: `${r.id}-prog`,
            materialId: "",
            qty: 1,
            name: descr ? `Progettazione 3D · ${descr}` : "Progettazione 3D",
            variant: "modellazione e preparazione del file di stampa",
            unit: "pz",
            priceSell: c.progettazione,
            pricePurchase: 0,
            category: CART_KEY_3D,
          });
        }
        if (!(num0(r.oreStampa) > 0 || num0(r.pesoGrammi) > 0 || num0(r.costoProgramma) > 0)) {
          // Anche la sola progettazione deve conservare i dati per la riapertura.
          if (righeCarrello[0]) righeCarrello[0].lavoro3d = r;
          return righeCarrello;
        }
        const nome = descr ? `Stampa 3D · ${descr}` : "Stampa 3D";
        // Va sul preventivo del cliente: niente ore né stampante, solo cosa riceve.
        // mono o multicolore si scrive sempre: chi non ha toccato la scelta ha il monocolore, salvo più colori scritti a mano
        const colore = testoColore({ ...r, multicolore: r.multicolore ?? numeroColori(r) > 1, numeroColori: r.numeroColori ?? numeroColori(r) });
        const materiale = nomeMateriale(r, p);
        const riempimento = testoRiempimento(r.riempimento, profiloPer(p.stampanti.find((s) => s.id === r.stampanteId)));
        const dettagli = [materiale ? `materiale ${materiale}` : "", testoMisure(r), colore, riempimento, l.oreFinitura > 0 ? "finitura inclusa" : "senza finitura"].filter(Boolean).join(" · ");
        // la foto sta nella riga del carrello (campo `foto`), non ripetuta dentro i dati del lavoro
        const { immagine, ...senzaFoto } = r;
        righeCarrello.unshift({
          id: r.id,
          materialId: "",
          qty: l.quantita,
          name: nome,
          variant: dettagli,
          unit: "pz",
          priceSell: c.prezzoPezzo,
          pricePurchase: 0,
          category: CART_KEY_3D,
          lavoro3d: senzaFoto,
          ...(immagine ? { foto: immagine } : {}),
        });
        return righeCarrello;
      });
    const updated = withSalesCart(parsed, CART_KEY_3D, cart);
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
  const readOnly = useReadOnly();
  const { state: rawParametri, setState: setRawParametri, status } =
    useSharedCloudState<Parametri3d>(PARAMETRI_KEY, PARAMETRI_3D_DEFAULT, {
      hydrate: idrataParametri3d,
      localStorageKeys: PARAMETRI_LS_KEYS,
    });
  const parametri = useMemo(() => idrataParametri3d(rawParametri), [rawParametri]);
  // Parametri e prezzi: li vede e li salva solo il responsabile del settore Stampa 3D.
  // Le modifiche restano in bozza finché non si preme «Salva».
  const { isResponsabile, loading: permessiInCaricamento } = usePermissions();
  const responsabile = !permessiInCaricamento && isResponsabile("stampa_3d");
  const [bozza, setBozza] = useState<Parametri3d | null>(null);
  const [versioneEditor, setVersioneEditor] = useState(0);
  const pv = bozza ?? parametri;
  const setP = (patch: Partial<Parametri3d>) => { if (responsabile && !readOnly) setBozza({ ...pv, ...patch }); };
  const salvaParametri = () => { if (responsabile && !readOnly && bozza) { setRawParametri(bozza); setBozza(null); } };
  const annullaParametri = () => { setBozza(null); setVersioneEditor((v) => v + 1); };
  const setStampante = (id: string, patch: Partial<Stampante3d>) =>
    setP({ stampanti: pv.stampanti.map((s) => (s.id === id ? { ...s, ...patch } : s)) });

  const primaStampante = parametri.stampanti[0]?.id ?? "bambu";
  const [righe, setRighe] = useState<Riga[]>(() => {
    const r = leggiRighe();
    return r.length > 0 ? r : [rigaVuota(primaStampante)];
  });
  const [apriParametri, setApriParametri] = useState(false);

  useEffect(() => { if (!readOnly) scriviCarrello(righe, parametri); }, [righe, parametri, readOnly]);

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
    !readOnly && setRighe((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const rm = (id: string) => {
    if (readOnly) return;
    const next = righe.length > 1 ? righe.filter(r => r.id !== id) : [rigaVuota(primaStampante)];
    scriviCarrello(next, parametri);
    setRighe(next);
  };

  /** la percentuale di scala che si sta scrivendo, riga per riga (non si salva: una volta applicata restano le misure) */
  const [scalaPct, setScalaPct] = useState<Record<string, string>>({});
  const [inConfronto, setInConfronto] = useState<Record<string, boolean>>({});
  const [erroreConfronto, setErroreConfronto] = useState<Record<string, string>>({});

  /** le misure della riga quando si è cominciato a scriverne una: è da lì che si tengono le proporzioni */
  const misurePrima = useRef<{ id: string; valori: number[] } | null>(null);

  /** i prezzi di tutte le righe insieme: il minimo d'ordine si guarda sull'intera lavorazione */
  const calcoli = calcolaLavori3d(righe.map((r) => comeLavoro(r, parametri)), parametri);

  const confronta = async (r: Riga) => {
    const c = calcoli[righe.findIndex((x) => x.id === r.id)] ?? calcolaLavori3d([comeLavoro(r, parametri)], parametri)[0];
    setInConfronto((m) => ({ ...m, [r.id]: true }));
    setErroreConfronto((m) => ({ ...m, [r.id]: "" }));
    try {
      const { data, error } = await supabase.functions.invoke("stampa3d-concorrenza", {
        body: {
          descrizione: r.descrizione,
          stampante: c.stampante?.nome ?? "",
          materiale: nomeMateriale(r, parametri),
          dimensioni: testoMisure(r),
          pesoGrammi: num0(r.pesoGrammi),
          oreStampa: num0(r.oreStampa),
          quantita: Math.max(1, Math.floor(num0(r.quantita) || 1)),
          finitura: num0(r.oreFinitura) > 0,
          prezzoPezzo: c.prezzoPezzo,
        },
      });
      if (error) {
        const ctx = (error as any).context;
        const stato = typeof ctx?.status === "number" ? ctx.status : null;
        let msg = stato === 404
          ? "La funzione del confronto non è ancora pubblicata sul server (404)."
          : `Confronto non riuscito${stato ? ` (errore ${stato})` : ""}: ${(error as any).message ?? "nessuna risposta dal server"}.`;
        try { const b = await ctx?.clone?.().json?.(); if (b?.error) msg = b.error; } catch { /* resta il messaggio sopra */ }
        throw new Error(msg);
      }
      if ((data as any)?.error) throw new Error((data as any).error);
      upd(r.id, { esito: { ...(data as Omit<EsitoConcorrenza, "prezzoConfrontato">), prezzoConfrontato: c.prezzoPezzo } });
    } catch (e) {
      setErroreConfronto((m) => ({ ...m, [r.id]: e instanceof Error ? e.message : "Confronto non riuscito." }));
    } finally {
      setInConfronto((m) => ({ ...m, [r.id]: false }));
    }
  };

  const setRilevato = (id: string, patch: Partial<PrezzoRilevato>) =>
    setP({ rilevati: pv.rilevati.map((x) => (x.id === id ? { ...x, ...patch } : x)) });



  /** Cambio stampante: se il materiale non c'è su quella stampante si passa al primo del suo listino. */
  const cambiaStampante = (r: Riga, stampanteId: string) => {
    const disponibili = materialiPer(stampanteId, parametri);
    const attuale = idMateriale(r, parametri);
    if (attuale === "" || disponibili.some((m) => m.id === attuale)) { upd(r.id, { stampanteId }); return; }
    const primo = disponibili[0];
    upd(r.id, { stampanteId, materialeId: primo?.id ?? "", materiale: primo?.nome ?? r.materiale });
  };

  const setMateriale = (id: string, patch: Partial<Materiale3d>) =>
    setP({ materiali: pv.materiali.map((m) => (m.id === id ? { ...m, ...patch } : m)) });
  const totale = calcoli.reduce((s, c, i) =>
    s + c.prezzo + c.progettazione, 0);

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b-2 border-ink flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-3xl md:text-4xl font-semibold leading-none flex items-center gap-3">
            <Box className="w-7 h-7" /> Stampa 3D
          </h2>
          <p className="text-sm text-muted-foreground mt-2">
            Inserisci i grammi e le ore che dà il programma: il costo è quello reale della macchina (materiale, energia, ammortamento, fallimenti), poi il margine di profitto; il prezzo va nel Riepilogo tra le Vendite, senza altro margine sopra. Il confronto con la concorrenza lo fa Claude.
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
                <select className={inputCls} value={r.stampanteId} onChange={(e) => cambiaStampante(r, e.target.value)}>
                  {parametri.stampanti.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
                </select>
              </label>
              <button type="button" onClick={() => rm(r.id)} title="Togli questo pezzo"
                className="h-9 px-2 border-2 border-ink/30 rounded-sm text-ink/60 hover:bg-destructive hover:text-destructive-foreground hover:border-destructive">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Materiale</span>
                <select className={inputCls} value={idMateriale(r, parametri)}
                  onChange={(e) => {
                    const m = parametri.materiali.find((x) => x.id === e.target.value);
                    upd(r.id, { materialeId: e.target.value, materiale: m?.nome ?? "" });
                  }}>
                  {materialiPer(r.stampanteId, parametri).map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
                  <option value="">Altro…</option>
                </select>
                {idMateriale(r, parametri) === "" && (
                  <input className={inputCls} value={r.materiale} placeholder="nome del materiale" onChange={(e) => upd(r.id, { materiale: e.target.value })} />
                )}
              </label>
              <div className="flex flex-col gap-1">
                <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold flex items-center justify-between gap-2">
                  Dimensioni (cm)
                  {(() => {
                    const legate = r.proporzioni ?? !!r.lettura;
                    return (
                      <button type="button" disabled={readOnly} onClick={() => upd(r.id, { proporzioni: !legate })} aria-pressed={legate}
                        title={legate ? "Proporzioni bloccate: cambiando un lato gli altri due lo seguono. Clicca per scrivere ogni misura per conto suo." : "Misure libere. Clicca per far seguire gli altri lati in proporzione."}
                        className={`normal-case tracking-normal inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 text-[10px] ${legate ? "bg-ink text-paper border-ink" : "border-ink/30 hover:bg-muted"}`}>
                        {legate ? <Link2 className="w-3 h-3" /> : <Link2Off className="w-3 h-3" />} {legate ? "in proporzione" : "libere"}
                      </button>
                    );
                  })()}
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {(["dimX", "dimY", "dimZ"] as const).map((k, j) => (
                    <input key={k} className={inputCls} inputMode="decimal" aria-label={["Larghezza", "Profondità", "Altezza"][j]}
                      placeholder={["Largh.", "Prof.", "Alt."][j]} value={misure(r)[j]}
                      onFocus={() => { misurePrima.current = { id: r.id, valori: misure(r).map((v) => num0(v)) }; }}
                      onChange={(e) => {
                        const [x, y, z] = misure(r);
                        const nuove = { dimX: x, dimY: y, dimZ: z, [k]: e.target.value };
                        // in proporzione: gli altri due lati seguono, partendo dalle misure di quando si è cominciato a scrivere
                        const prima = misurePrima.current?.id === r.id ? misurePrima.current.valori : null;
                        const altre = (r.proporzioni ?? !!r.lettura) && prima ? scalaMisure(prima, j, num0(e.target.value)) : null;
                        if (altre) (["dimX", "dimY", "dimZ"] as const).forEach((c, i) => { if (i !== j && altre[i]) nuove[c] = altre[i]; });
                        upd(r.id, nuove);
                      }} />
                  ))}
                </div>
                {(() => {
                  // scala: ingrandisce o riduce tutto il pezzo di una percentuale, le tre misure insieme
                  const nuove = scalaTutte(misure(r).map((v) => num0(v)), num0(scalaPct[r.id] ?? ""));
                  const applica = () => {
                    if (!nuove) return;
                    upd(r.id, { dimX: nuove[0], dimY: nuove[1], dimZ: nuove[2] });
                    setScalaPct((m) => ({ ...m, [r.id]: "" }));
                  };
                  return (
                    <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      <span>Scala</span>
                      <input className="h-7 w-14 rounded-sm border-2 border-input bg-background px-1.5 text-xs text-foreground" inputMode="decimal" placeholder="100"
                        aria-label="Scala in percentuale" disabled={readOnly} value={scalaPct[r.id] ?? ""}
                        onChange={(e) => setScalaPct((m) => ({ ...m, [r.id]: e.target.value }))}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applica(); } }} />
                      <span>%</span>
                      <button type="button" disabled={readOnly || !nuove} onClick={applica}
                        className="h-7 px-2 rounded-sm border border-ink/30 font-semibold text-foreground hover:bg-muted disabled:opacity-40">Applica</button>
                      {nuove && <span className="truncate">→ {nuove.filter(Boolean).join(" × ")}</span>}
                    </div>
                  );
                })()}
                {(() => {
                  const max = VOLUME_CM[r.stampanteId];
                  const fuori = max && misure(r).some((x) => num0(x) > max);
                  return fuori ? (
                    <span className="text-[11px] font-semibold text-amber-700">Oltre {max} cm: non entra in un pezzo solo, va stampato in sezioni.</span>
                  ) : null;
                })()}
              </div>
              <Campo label="Peso a pezzo" suffix="g" value={r.pesoGrammi} onChange={(v) => upd(r.id, { pesoGrammi: v })} />
              <Campo label="Tempo di stampa" suffix="h" value={r.oreStampa} onChange={(v) => upd(r.id, { oreStampa: v })} />
              <Campo label="Quantità" suffix="pz" value={r.quantita} onChange={(v) => upd(r.id, { quantita: v })} />
              <Campo label="Preparazione file (una volta)" suffix="h" value={r.orePreparazione} onChange={(v) => upd(r.id, { orePreparazione: v })} />
              <Campo label="Finitura a pezzo" suffix="h" value={r.oreFinitura} onChange={(v) => upd(r.id, { oreFinitura: v })} />
              <Campo label="Progettazione / modellazione 3D (una volta)" suffix="h" value={r.oreProgettazione ?? "0"} onChange={(v) => upd(r.id, { oreProgettazione: v })} />
            </div>

            {/* Il lettore è un input: scrive peso e tempo qui sopra, il calcolo sotto resta quello di sempre. */}
            <Lettore3d
              descrizione={r.descrizione}
              profilo={profiloPer(parametri.stampanti.find((s) => s.id === r.stampanteId))}
              materiale={nomeMateriale(r, parametri)}
              misureCm={misure(r).map((x) => num0(x))}
              colori={r.colori ?? ""}
              multicolore={r.multicolore}
              quantiColori={r.numeroColori ?? ""}
              quotaMulticolore={r.quotaMulticolore ?? ""}
              riempimento={r.riempimento ?? ""}
              indicazioni={r.indicazioni ?? ""}
              lettura={r.lettura ?? null}
              foto={r.immagine ?? null}
              misureCambiate={r.misureLette !== undefined && r.misureLette !== misure(r).map((v) => num0(v)).join("|")}
              onFoto={(f) => upd(r.id, { immagine: f ?? undefined })}
              readOnly={readOnly}
              onDati={(patch) => upd(r.id, patch)}
              onLettura={(l, scrivi) => {
                // le misure lasciate vuote si completano con quelle ricavate dall'immagine: sul preventivo vanno tutte e tre
                const complete = scrivi ? completaMisure(misure(r).map((x) => num0(x)), l.dimensioniMm) : null;
                const [x, y, z] = misure(r);
                const cm = (n: number, scritta: string) => (num0(scritta) > 0 ? scritta : n > 0 ? String(n).replace(".", ",") : "");
                const dopo = complete ? [cm(complete[0], x), cm(complete[1], y), cm(complete[2], z)] : [x, y, z];
                upd(r.id, {
                  lettura: l,
                  misureLette: dopo.map((v) => num0(v)).join("|"),
                  ...(scrivi ? { pesoGrammi: String(Math.round(l.pesoGrammi)), oreStampa: String(l.oreSlicer).replace(".", ","), esito: null } : {}),
                  ...(complete ? { dimX: cm(complete[0], x), dimY: cm(complete[1], y), dimZ: cm(complete[2], z) } : {}),
                });
              }}
            />

            <div className="grid md:grid-cols-[1fr_260px] gap-4 items-start">
              <table className="w-full text-sm">
                <tbody className="[&_td]:py-1 [&_td:last-child]:text-right [&_td:last-child]:font-mono">
                  <tr><td>Materiale ({c.materialeDaCosto ? "costo scritto a mano" : `${num(num0(r.pesoGrammi) * qta, 0)} g × ${eur(c.materiale?.euroKg ?? 0)}/kg`})</td><td>{eur(c.materialeCosto)}</td></tr>
                  <tr><td>Energia ({num(c.oreReali, 1)} h reali × {num(c.stampante?.consumoKw ?? 0, 2)} kW × {eur(parametri.costoKwh)}/kWh)</td><td>{eur(c.energia)}</td></tr>
                  <tr><td>Ammortamento macchina ({num(c.oreReali, 1)} h × {eur(c.stampante?.ammortamentoOra ?? 0)}/h)</td><td>{eur(c.ammortamento)}</td></tr>
                  <tr><td>Attrezzaggio (una volta per lavoro)</td><td>{eur(c.attrezzaggio)}</td></tr>
                  <tr><td>Incidenza fallimenti ({num(c.fallimentiPct, 0)}%)</td><td>{eur(c.fallimenti)}</td></tr>
                  <tr className="border-t font-semibold"><td>Costo reale della stampa</td><td>{eur(c.costoStampa)}</td></tr>
                  <tr><td>Margine ({num(c.marginePct, 0)}%)</td><td>{eur(c.margine)}</td></tr>
                  {c.sconto > 0 && <tr><td>Sconto quantità ({num(c.scontoQtaPct, 0)}%)</td><td>−{eur(c.sconto)}</td></tr>}
                  {c.finitura > 0 && <tr><td>Finitura ({qta} pz × {num(num0(r.oreFinitura), 2)} h × {eur(parametri.manodoperaOra)}/h)</td><td>{eur(c.finitura)}</td></tr>}
                  {c.preparazione > 0 && <tr><td>Preparazione file</td><td>{eur(c.preparazione)}</td></tr>}
                  <tr className="border-t"><td>Totale calcolato ({qta} pz)</td><td>{eur(c.totaleCalcolato)}</td></tr>
                  {(c.oreReali > 0 && Math.abs(c.oreReali - num0(r.oreStampa) * qta) > 0.01) && (
                    <tr><td colSpan={2} className="text-xs text-muted-foreground !text-left !font-sans">
                      Ore reali = {num(num0(r.oreStampa), 2)} h del programma × {num(c.stampante?.correttoreTempo ?? 1, 2)} correttore
                      {(c.materiale?.maggiorazioneTempoPct ?? 0) > 0 ? ` × ${num(1 + c.materiale!.maggiorazioneTempoPct / 100, 2)} (${c.materiale!.nome})` : ""}{qta > 1 ? ` × ${qta} pz` : ""}
                    </td></tr>
                  )}
                  {c.progettazione > 0 && (
                    <tr className="border-t"><td>Progettazione 3D ({num(num0(r.oreProgettazione ?? "0"), 2)} h × {eur(parametri.progettazioneOra)}/h) · voce a parte nel preventivo</td><td>{eur(c.progettazione)}</td></tr>
                  )}
                </tbody>
              </table>
              <div className="border-2 border-dept bg-dept-soft/40 rounded-sm p-4 text-right">
                <div className="text-[10px] uppercase tracking-widest text-muted-foreground">Prezzo al cliente</div>
                <div className="font-display text-3xl font-semibold">{eur(c.prezzo)}</div>
                <div className="text-xs text-muted-foreground">+ IVA · {eur(c.prezzoPezzo)} a pezzo</div>
                {c.progettazione > 0 && (
                  <div className="mt-2 text-xs">
                    + progettazione {eur(c.progettazione)}<br />
                    <b>Totale lavoro {eur(c.totaleLavoro)}</b> + IVA
                  </div>
                )}
                {c.alMinimo && (
                  <div className="mt-2 text-xs font-semibold text-amber-700">
                    {righe.filter((x, j) => calcoli[j].stampante?.id === c.stampante?.id && calcoli[j].totaleCalcolato > 0).length > 1
                      ? `Tutta la lavorazione su ${c.stampante?.nome ?? "questa stampante"} portata al minimo d'ordine (${eur(c.minimo)} in tutto): questa riga ne prende la sua parte`
                      : `Portato al minimo d'ordine (${eur(c.minimo)} per tutti i pezzi insieme)`}
                  </div>
                )}
                {c.prezzo > 0 && (
                  <div className="mt-2 text-xs text-muted-foreground">
                    Guadagno sulla stampa: <b className="text-ink">{eur(c.guadagnoStampa)}</b> ({num(c.prezzo > 0 ? c.guadagnoStampa / c.prezzo * 100 : 0, 0)}% del prezzo)
                  </div>
                )}
                <button type="button" onClick={() => confronta(r)} disabled={inConfronto[r.id] || c.prezzoPezzo <= 0}
                  className="mt-3 w-full inline-flex items-center justify-center gap-2 px-3 py-2 border-2 border-ink rounded-sm text-[11px] uppercase tracking-wider font-semibold bg-background hover:bg-ink hover:text-paper disabled:opacity-50">
                  {inConfronto[r.id] ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  Confronta con la concorrenza
                </button>
              </div>
            </div>
            {erroreConfronto[r.id] && (
              <div className="text-sm text-destructive">{erroreConfronto[r.id]}</div>
            )}
            {r.esito && (() => {
              const e = r.esito;
              const stile = e.giudizio === "in_linea"
                ? "border-green-600 bg-green-50 dark:bg-green-950/30"
                : e.giudizio === "sotto" ? "border-amber-600 bg-amber-50 dark:bg-amber-950/30" : "border-red-600 bg-red-50 dark:bg-red-950/30";
              const titolo = e.giudizio === "in_linea" ? "In linea con la concorrenza"
                : e.giudizio === "sotto" ? "Sotto la concorrenza: c'è spazio per alzare" : "Sopra la concorrenza: rischi di non vendere";
              const superato = Math.abs(e.prezzoConfrontato - c.prezzoPezzo) > 0.005;
              return (
                <div className={`border-2 rounded-sm p-3 text-sm space-y-1 ${stile}`}>
                  <div className="font-semibold">{titolo}</div>
                  <div>
                    Mercato stimato: <b>{eur(e.fasciaMin)} – {eur(e.fasciaMax)}</b> a pezzo
                    {e.prezzoTipico ? <> (tipico {eur(e.prezzoTipico)})</> : null} · nostro prezzo confrontato {eur(e.prezzoConfrontato)}
                  </div>
                  {e.motivazione && <div className="text-muted-foreground">{e.motivazione}</div>}
                  {e.consiglio && <div><b>Consiglio:</b> {e.consiglio}</div>}
                  {(e.fontiWeb?.length ?? 0) > 0 && (
                    <ul className="text-xs text-muted-foreground list-disc pl-4">
                      {e.fontiWeb!.map((f, k) => <li key={k}>{f}</li>)}
                    </ul>
                  )}
                  <div className="text-[11px] text-muted-foreground">
                    Affidabilità {e.affidabilita} · basata su {e.prezziRegistrati} prezzi della concorrenza registrati
                    {e.affidabilita === "bassa" && " — registra in Parametri qualche prezzo reale di pezzi simili per una stima più sicura"}
                    {superato && " · il prezzo è cambiato dopo il confronto: rifallo"}
                  </div>
                </div>
              );
            })()}
          </section>
        );
      })}

      <button type="button" onClick={() => setRighe((rs) => [...rs, rigaVuota(primaStampante)])}
        className="inline-flex items-center gap-2 px-3 py-2 border-2 border-ink rounded-sm text-xs uppercase tracking-wider font-semibold hover:bg-ink hover:text-paper">
        <Plus className="w-4 h-4" /> Aggiungi pezzo
      </button>

      {responsabile && <section className="panel">
        <button type="button" data-readonly-allow="true" onClick={() => setApriParametri((v) => !v)}
          className="w-full flex items-center justify-between px-4 md:px-6 py-3 text-left">
          <span className="font-display text-lg font-semibold">Parametri e tariffe</span>
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            {bozza ? <span className="font-semibold text-amber-700">Modifiche non salvate</span>
              : status === "saving" ? "Salvataggio…" : status === "error" ? "Non salvato" : "Solo responsabili Stampa 3D"}
            {apriParametri ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </span>
        </button>
        {apriParametri && (
          <div key={versioneEditor} className="px-4 md:px-6 pb-6 space-y-6">
            <div className="space-y-3">
              <div className="text-[11px] uppercase tracking-widest font-semibold">Stampanti</div>
              {pv.stampanti.map((s) => (
                <div key={s.id} className="border-2 border-ink/15 rounded-sm p-3 space-y-3">
                  <div className="flex items-end gap-3">
                    <label className="flex flex-col gap-1 flex-1">
                      <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Nome</span>
                      <input className={inputCls} value={s.nome} onChange={(e) => setStampante(s.id, { nome: e.target.value })} />
                    </label>
                    <button type="button" title="Togli stampante" disabled={pv.stampanti.length <= 1}
                      onClick={() => setP({ stampanti: pv.stampanti.filter((x) => x.id !== s.id) })}
                      className="h-9 px-2 border-2 border-ink/30 rounded-sm text-ink/60 hover:bg-destructive hover:text-destructive-foreground disabled:opacity-30">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <CampoNumero label="Correttore tempo di stampa" suffix="×" value={s.correttoreTempo} onChange={(v) => setStampante(s.id, { correttoreTempo: v || 1 })} />
                    <CampoNumero label="Consumo medio" suffix="kW" value={s.consumoKw} onChange={(v) => setStampante(s.id, { consumoKw: v })} />
                    <CampoNumero label="Ammortamento macchina" suffix="€/h" value={s.ammortamentoOra} onChange={(v) => setStampante(s.id, { ammortamentoOra: v })} />
                    <CampoNumero label="Attrezzaggio per lavoro" suffix="€" value={s.attrezzaggioJob} onChange={(v) => setStampante(s.id, { attrezzaggioJob: v })} />
                    <CampoNumero label="Incidenza fallimenti" suffix="%" value={s.fallimentiPct} onChange={(v) => setStampante(s.id, { fallimentiPct: v })} />
                    <CampoNumero label="Margine di profitto" suffix="%" value={s.marginePct} onChange={(v) => setStampante(s.id, { marginePct: v })} />
                    <CampoNumero label="Minimo d'ordine" suffix="€" value={s.minimo} onChange={(v) => setStampante(s.id, { minimo: v })} />
                  </div>
                </div>
              ))}
              <button type="button"
                onClick={() => setP({ stampanti: [...pv.stampanti, { id: uid(), nome: "Nuova stampante", correttoreTempo: 1.1, consumoKw: 0.2, ammortamentoOra: 0.5, attrezzaggioJob: 1, fallimentiPct: 5, marginePct: 30, minimo: 20 }] })}
                className="inline-flex items-center gap-2 px-3 py-1.5 border-2 border-ink/40 rounded-sm text-[11px] uppercase tracking-wider font-semibold">
                <Plus className="w-3.5 h-3.5" /> Aggiungi stampante
              </button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <CampoNumero label="Manodopera" suffix="€/h" value={pv.manodoperaOra} onChange={(v) => setP({ manodoperaOra: v })} />
              <CampoNumero label="Progettazione / modellazione 3D" suffix="€/h" value={pv.progettazioneOra} onChange={(v) => setP({ progettazioneOra: v })} />
              <CampoNumero label="Costo energia elettrica" suffix="€/kWh" value={pv.costoKwh} onChange={(v) => setP({ costoKwh: v })} />
            </div>

            <div className="space-y-3">
              <div className="text-[11px] uppercase tracking-widest font-semibold">Listino materiali</div>
              <p className="text-xs text-muted-foreground">
                Per ogni materiale: su quali stampanti si usa, il prezzo d'acquisto al kg, quanto tempo in più richiede
                (materiali da stampare più piano) e quante stampe in più falliscono rispetto alla media della stampante.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[820px]">
                  <thead className="text-[10px] uppercase tracking-wider text-muted-foreground text-left">
                    <tr><th>Materiale</th><th>Stampanti</th><th>€/kg</th><th>+% tempo</th><th>+% fallimenti</th><th></th></tr>
                  </thead>
                  <tbody className="[&_td]:pr-2 [&_td]:py-1 align-middle">
                    {pv.materiali.map((m) => (
                      <tr key={m.id}>
                        <td><input className={inputCls} value={m.nome} onChange={(e) => setMateriale(m.id, { nome: e.target.value })} /></td>
                        <td>
                          <div className="flex flex-wrap gap-x-3 gap-y-1">
                            {pv.stampanti.map((st) => (
                              <label key={st.id} className="inline-flex items-center gap-1 text-xs whitespace-nowrap">
                                <input type="checkbox" checked={m.stampanti.includes(st.id)}
                                  onChange={(e) => setMateriale(m.id, { stampanti: e.target.checked ? [...m.stampanti, st.id] : m.stampanti.filter((x) => x !== st.id) })} />
                                {st.nome.split(" ")[0]}
                              </label>
                            ))}
                          </div>
                        </td>
                        <td className="w-24"><input className={inputCls} inputMode="decimal" defaultValue={String(m.euroKg).replace(".", ",")} onChange={(e) => setMateriale(m.id, { euroKg: num0(e.target.value) })} /></td>
                        <td className="w-24"><input className={inputCls} inputMode="decimal" defaultValue={String(m.maggiorazioneTempoPct)} onChange={(e) => setMateriale(m.id, { maggiorazioneTempoPct: num0(e.target.value) })} /></td>
                        <td className="w-24"><input className={inputCls} inputMode="decimal" defaultValue={String(m.fallimentiExtraPct)} onChange={(e) => setMateriale(m.id, { fallimentiExtraPct: num0(e.target.value) })} /></td>
                        <td>
                          <button type="button" title="Togli materiale" onClick={() => setP({ materiali: pv.materiali.filter((x) => x.id !== m.id) })}
                            className="h-9 px-2 border-2 border-ink/30 rounded-sm text-ink/60 hover:bg-destructive hover:text-destructive-foreground">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button type="button"
                onClick={() => setP({ materiali: [...pv.materiali, {
                  id: uid(), nome: "Nuovo materiale", stampanti: pv.stampanti.map((x) => x.id),
                  euroKg: 0, maggiorazioneTempoPct: 0, fallimentiExtraPct: 0,
                }] })}
                className="inline-flex items-center gap-2 px-3 py-1.5 border-2 border-ink/40 rounded-sm text-[11px] uppercase tracking-wider font-semibold">
                <Plus className="w-3.5 h-3.5" /> Aggiungi materiale
              </button>
            </div>

            <div>
              <div className="text-[11px] uppercase tracking-widest font-semibold mb-2">Sconto quantità (sulla sola stampa)</div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <CampoNumero label="Da" suffix="pz" value={pv.qta1} onChange={(v) => setP({ qta1: v })} />
                <CampoNumero label="Sconto" suffix="%" value={pv.scontoQta1Pct} onChange={(v) => setP({ scontoQta1Pct: v })} />
                <CampoNumero label="Da" suffix="pz" value={pv.qta2} onChange={(v) => setP({ qta2: v })} />
                <CampoNumero label="Sconto" suffix="%" value={pv.scontoQta2Pct} onChange={(v) => setP({ scontoQta2Pct: v })} />
              </div>
            </div>

            <div className="space-y-3">
              <div className="text-[11px] uppercase tracking-widest font-semibold">Prezzi della concorrenza rilevati</div>
              <p className="text-xs text-muted-foreground">
                Ogni prezzo reale che trovi (preventivo online, richiesta a un concorrente, listino) va qui, IVA esclusa e a pezzo.
                L'AI li usa per confrontare i tuoi prezzi: più pezzi simili registri, più il confronto è affidabile.
              </p>
              {pv.rilevati.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm min-w-[900px]">
                    <thead className="text-[10px] uppercase tracking-wider text-muted-foreground text-left">
                      <tr><th>Fonte</th><th>Data</th><th>Descrizione</th><th>Dimensioni cm</th><th>Peso g</th><th>Materiale</th><th>Pz</th><th>€ a pezzo</th><th></th></tr>
                    </thead>
                    <tbody className="[&_td]:pr-2 [&_td]:py-1">
                      {pv.rilevati.map((x) => (
                        <tr key={x.id}>
                          <td><input className={inputCls} value={x.fonte} onChange={(e) => setRilevato(x.id, { fonte: e.target.value })} /></td>
                          <td><input className={inputCls} value={x.data} onChange={(e) => setRilevato(x.id, { data: e.target.value })} /></td>
                          <td><input className={inputCls} value={x.descrizione} onChange={(e) => setRilevato(x.id, { descrizione: e.target.value })} /></td>
                          <td><input className={inputCls} value={x.dimensioni} onChange={(e) => setRilevato(x.id, { dimensioni: e.target.value })} /></td>
                          <td><input className={inputCls} inputMode="decimal" defaultValue={x.pesoGrammi || ""} onChange={(e) => setRilevato(x.id, { pesoGrammi: num0(e.target.value) })} /></td>
                          <td><input className={inputCls} value={x.materiale} onChange={(e) => setRilevato(x.id, { materiale: e.target.value })} /></td>
                          <td><input className={inputCls} inputMode="numeric" defaultValue={x.quantita} onChange={(e) => setRilevato(x.id, { quantita: Math.max(1, Math.floor(num0(e.target.value)) || 1) })} /></td>
                          <td><input className={inputCls} inputMode="decimal" defaultValue={x.prezzoPezzo || ""} onChange={(e) => setRilevato(x.id, { prezzoPezzo: num0(e.target.value) })} /></td>
                          <td>
                            <button type="button" title="Togli" onClick={() => setP({ rilevati: pv.rilevati.filter((y) => y.id !== x.id) })}
                              className="h-9 px-2 border-2 border-ink/30 rounded-sm text-ink/60 hover:bg-destructive hover:text-destructive-foreground">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <button type="button"
                onClick={() => setP({ rilevati: [...pv.rilevati, {
                  id: uid(), fonte: "", data: new Date().toLocaleDateString("it-IT"), descrizione: "", dimensioni: "",
                  pesoGrammi: 0, materiale: "PLA", quantita: 1, prezzoPezzo: 0,
                }] })}
                className="inline-flex items-center gap-2 px-3 py-1.5 border-2 border-ink/40 rounded-sm text-[11px] uppercase tracking-wider font-semibold">
                <Plus className="w-3.5 h-3.5" /> Aggiungi prezzo rilevato
              </button>
            </div>

            <div className="sticky bottom-0 -mx-4 md:-mx-6 px-4 md:px-6 py-3 bg-background border-t-2 border-ink/15 flex flex-wrap items-center gap-3">
              <button type="button" onClick={salvaParametri} disabled={!bozza}
                className="px-4 py-2 border-2 border-ink rounded-sm text-xs uppercase tracking-wider font-semibold bg-ink text-paper disabled:opacity-40">
                Salva
              </button>
              <button type="button" onClick={annullaParametri} disabled={!bozza}
                className="px-4 py-2 border-2 border-ink/40 rounded-sm text-xs uppercase tracking-wider font-semibold disabled:opacity-40">
                Annulla modifiche
              </button>
              <span className="text-xs text-muted-foreground">
                {bozza ? "I prezzi cambiano per tutti solo dopo «Salva»." : "Nessuna modifica in sospeso."}
              </span>
              <button type="button" onClick={() => { setBozza({ ...PARAMETRI_3D_DEFAULT, rilevati: pv.rilevati }); setVersioneEditor((v) => v + 1); }}
                className="ml-auto text-xs underline text-muted-foreground hover:text-ink">
                Ripristina i valori di partenza
              </button>
            </div>
          </div>
        )}
      </section>}
    </div>
  );
}

export default Stampa3dView;
