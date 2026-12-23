import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Plus, Trash2, Truck } from "lucide-react";
import { useReadOnly } from "@/components/ReadOnlyBoundary";
import { withSalesCart } from "@/lib/sales-cart";
import { leggiClienteScheda } from "@/lib/scheda-cliente";
import { leggiCliente } from "@/lib/gestionale/documenti";
import { elencoDestinazioni, luogoDaSede, testoLuogo, type Luogo } from "@/lib/gestionale/destinazioni";
import { CampiCitta } from "@/components/gestionale/CampiCitta";
import {
  NOME_CORRIERE, PROVINCE, descrizioneSpedizione, misuraColli, preventivoArco, preventivoTnt, prezzoCliente,
  type Collo, type Corriere, type Preventivo,
} from "@/lib/spedizione";

/**
 * Progettazione › Spedizione: destinazione, colli (peso e misure) e i prezzi dei due corrieri, Arco e TNT, dai loro
 * listini (`src/lib/spedizione.ts`). Si sceglie il corriere, si aggiunge il ricarico e la spedizione entra nel prezzo
 * come una riga di vendita (`salesCarts.spedizione`): da lì va nel Riepilogo, nel preventivo e nella conferma
 * d'ordine, con scritto il corriere. Tutto percorribile da tastiera: campi con Tab, corriere e destinazione con le frecce.
 */
export const CART_KEY_SPEDIZIONE = "spedizione";
const STATE_KEY = "officina:state";
const PREFERITI_KEY = "officina:spedizione:preferiti";   // ricarico e carburante dell'ultima volta, per le schede nuove

type RigaCollo = { id: string; quanti: string; peso: string; l: string; p: string; h: string };
type Scheda = {
  /** id dell'indirizzo del cliente, «sede», oppure «altro» */
  origine: string;
  destinazione: string;
  cap: string | null; citta: string | null; provincia: string | null;
  colli: RigaCollo[];
  corriere: Corriere | "";
  ricarico: string;
  carburanteArco: string;
  carburanteTnt: string;
  /** prezzo al cliente scritto a mano: vince su costo e ricarico */
  prezzoAMano: string;
};
const num = (t: string | null | undefined) => { const n = Number(String(t ?? "").replace(/\s/g, "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };
const eur = (n: number) => `${n.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const colloVuoto = (): RigaCollo => ({ id: crypto.randomUUID(), quanti: "1", peso: "", l: "", p: "", h: "" });
const preferiti = (): Partial<Scheda> => { try { return JSON.parse(localStorage.getItem(PREFERITI_KEY) || "{}"); } catch { return {}; } };
const schedaVuota = (): Scheda => ({ origine: "", destinazione: "", cap: null, citta: null, provincia: null, colli: [colloVuoto()], corriere: "", ricarico: preferiti().ricarico ?? "0", carburanteArco: preferiti().carburanteArco ?? "0", carburanteTnt: preferiti().carburanteTnt ?? "0", prezzoAMano: "" });

const leggiScheda = (): Scheda => {
  try {
    const riga = JSON.parse(localStorage.getItem(STATE_KEY) || "{}")?.salesCarts?.[CART_KEY_SPEDIZIONE]?.[0];
    const s = riga?.spedizione;
    return s && Array.isArray(s.colli) ? { ...schedaVuota(), ...s, colli: s.colli.length ? s.colli : [colloVuoto()] } : schedaVuota();
  } catch { return schedaVuota(); }
};
const comeColli = (righe: RigaCollo[]): Collo[] => righe.map((r) => ({ quanti: num(r.quanti), pesoKg: num(r.peso), lunghezzaCm: num(r.l), larghezzaCm: num(r.p), altezzaCm: num(r.h) }));

/** Scrive (o toglie) la riga di spedizione nel carrello della scheda. Senza corriere scelto non c'è riga: restano solo i dati. */
const scriviCarrello = (s: Scheda, prezzo: number, nome: string, dettagli: string) => {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    const stato = raw ? JSON.parse(raw) : {};
    const haDati = s.colli.some((c) => num(c.peso) > 0) || !!s.provincia;
    const riga = s.corriere && prezzo > 0
      ? [{ id: "spedizione", materialId: "", qty: 1, name: nome, variant: dettagli, unit: "sped", priceSell: prezzo, pricePurchase: 0, category: CART_KEY_SPEDIZIONE, spedizione: s }]
      // corriere non ancora scelto: i dati scritti non si perdono, ma a prezzo zero la riga non entra in preventivo
      : haDati ? [{ id: "spedizione", materialId: "", qty: 0, name: "Spedizione", variant: "", unit: "sped", priceSell: 0, pricePurchase: 0, category: CART_KEY_SPEDIZIONE, spedizione: s }] : [];
    const serializzato = JSON.stringify(withSalesCart(stato, CART_KEY_SPEDIZIONE, riga));
    if (serializzato === raw) return;
    localStorage.setItem(STATE_KEY, serializzato);
    window.dispatchEvent(new CustomEvent("officina:draft-state-changed"));
  } catch { /* archivio del browser non disponibile: la spedizione resta solo a schermo */ }
};

const inputCls = "h-9 w-full rounded-sm border-2 border-input bg-background px-2 text-sm";
const etichetta = "text-[10px] uppercase tracking-wider text-muted-foreground font-semibold";

export const SpedizioneView = () => {
  const readOnly = useReadOnly();
  const [s, setS] = useState<Scheda>(leggiScheda);
  const [luoghi, setLuoghi] = useState<{ id: string; nome: string; luogo: Luogo }[]>([]);
  const set = (patch: Partial<Scheda>) => { if (!readOnly) setS((x) => ({ ...x, ...patch })); };

  // cambio scheda: si ricaricano i dati della spedizione di quella scheda
  useEffect(() => {
    const ricarica = () => setS(leggiScheda());
    window.addEventListener("officina:draft-state-loaded", ricarica);
    return () => window.removeEventListener("officina:draft-state-loaded", ricarica);
  }, []);

  // gli indirizzi del cliente della scheda: sede e indirizzi di spedizione
  useEffect(() => {
    let vivo = true;
    const carica = () => {
      const cliente = leggiClienteScheda();
      if (!cliente) { setLuoghi([]); return; }
      void Promise.all([elencoDestinazioni(cliente.id), leggiCliente(cliente.id).catch(() => null)]).then(([dest, a]) => {
        if (!vivo) return;
        const sede = luogoDaSede(a);
        const tutti = [...dest.map((d) => ({ id: d.id, nome: `${d.nome}${d.predefinita ? " (predefinito)" : ""}`, luogo: d as Luogo })), ...(sede ? [{ id: "sede", nome: "Sede del cliente", luogo: sede }] : [])];
        setLuoghi(tutti);
        // prima volta su questa scheda: si propone l'indirizzo predefinito, o la sede
        setS((x) => {
          if (x.origine || x.provincia) return x;
          const primo = dest.find((d) => d.predefinita) ? tutti[0] : tutti.find((t) => t.id === "sede") ?? tutti[0];
          return primo ? { ...x, origine: primo.id, destinazione: testoLuogo(primo.luogo), cap: primo.luogo.cap, citta: primo.luogo.citta, provincia: primo.luogo.provincia } : x;
        });
      });
    };
    carica();
    window.addEventListener("officina:draft-state-loaded", carica);
    return () => { vivo = false; window.removeEventListener("officina:draft-state-loaded", carica); };
  }, []);

  const misure = useMemo(() => misuraColli(comeColli(s.colli)), [s.colli]);
  const provincia = (s.provincia ?? "").trim().toUpperCase();
  const arco = useMemo(() => preventivoArco(misure, provincia, num(s.carburanteArco)), [misure, provincia, s.carburanteArco]);
  const tnt = useMemo(() => preventivoTnt(misure, provincia, num(s.carburanteTnt)), [misure, provincia, s.carburanteTnt]);
  const scelto: Preventivo | null = s.corriere === "arco" ? arco : s.corriere === "tnt" ? tnt : null;
  // il corriere scelto non può più fare questa spedizione (per esempio TNT con un collo oltre i 200 cm): la scelta si toglie
  useEffect(() => { if (s.corriere && misure.colli > 0 && provincia && scelto && !scelto.disponibile) setS((x) => ({ ...x, corriere: "", prezzoAMano: "" })); }, [s.corriere, scelto, misure.colli, provincia]);
  const calcolato = scelto?.disponibile ? prezzoCliente(scelto.costo, num(s.ricarico)) : 0;
  const prezzo = scelto?.disponibile ? (num(s.prezzoAMano) > 0 ? Math.round(num(s.prezzoAMano) * 100) / 100 : calcolato) : 0;
  const destinazione = s.destinazione.trim() || [s.cap, s.citta, provincia ? `(${provincia})` : ""].filter(Boolean).join(" ");
  const testo = s.corriere ? descrizioneSpedizione(s.corriere, misure, destinazione) : { nome: "", dettagli: "" };

  useEffect(() => { if (!readOnly) scriviCarrello(s, prezzo, testo.nome, testo.dettagli); }, [s, prezzo, testo.nome, testo.dettagli, readOnly]);
  useEffect(() => { try { localStorage.setItem(PREFERITI_KEY, JSON.stringify({ ricarico: s.ricarico, carburanteArco: s.carburanteArco, carburanteTnt: s.carburanteTnt })); } catch { /* niente */ } }, [s.ricarico, s.carburanteArco, s.carburanteTnt]);

  const scegliLuogo = (id: string) => {
    if (id === "altro") { set({ origine: "altro", destinazione: "" }); return; }
    const l = luoghi.find((x) => x.id === id);
    if (l) set({ origine: id, destinazione: testoLuogo(l.luogo), cap: l.luogo.cap, citta: l.luogo.citta, provincia: l.luogo.provincia });
  };
  const collo = (id: string, patch: Partial<RigaCollo>) => set({ colli: s.colli.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
  const convieneArco = arco.disponibile && tnt.disponibile ? arco.costo < tnt.costo : null;

  const scheda = (p: Preventivo, piuBasso: boolean) => {
    const attivo = s.corriere === p.corriere;
    return (
      <label key={p.corriere} className={`block rounded-sm border-2 p-3 cursor-pointer ${attivo ? "border-primary bg-primary/5" : "border-ink/20 hover:bg-muted"} ${p.disponibile ? "" : "opacity-70"}`}>
        <div className="flex items-center gap-2">
          <input type="radio" name="corriere-spedizione" checked={attivo} disabled={readOnly || !p.disponibile} onChange={() => set({ corriere: p.corriere, prezzoAMano: "" })} />
          <span className="font-display text-lg font-semibold">{NOME_CORRIERE[p.corriere]}</span>
          {piuBasso && <span className="text-[10px] uppercase tracking-wider font-bold text-emerald-800 border border-emerald-700 rounded-sm px-1.5 py-0.5">costa meno</span>}
          <span className="ml-auto font-mono text-lg font-bold">{p.disponibile ? eur(p.costo) : "—"}</span>
        </div>
        {p.disponibile && (
          <>
            <div className="text-xs text-muted-foreground mt-1">Peso tassabile {String(p.pesoTassabileKg).replace(".", ",")} kg · costo per Tecnofra, IVA esclusa</div>
            <table className="w-full text-xs mt-2"><tbody className="[&_td]:py-0.5 [&_td:last-child]:text-right [&_td:last-child]:font-mono">
              {p.voci.map((v) => <tr key={v.nome}><td>{v.nome}</td><td>{eur(v.importo)}</td></tr>)}
            </tbody></table>
          </>
        )}
        {p.avvisi.length > 0 && <ul className="mt-2 space-y-0.5 text-[11px] text-amber-800">{p.avvisi.map((a) => <li key={a} className="flex gap-1"><AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />{a}</li>)}</ul>}
      </label>
    );
  };

  return (
    <div className="space-y-5 max-w-5xl">
      <div>
        <h2 className="font-display text-3xl font-semibold flex items-center gap-2"><Truck className="w-7 h-7" /> Spedizione</h2>
        <p className="text-sm text-muted-foreground mt-1 max-w-3xl">
          Scrivi dove va la merce, quanti colli sono, quanto pesano e che misure hanno: escono i prezzi di Arco e di TNT dai loro listini.
          Scegli il corriere e la spedizione si aggiunge al prezzo, con il nome del corriere sul preventivo e sulla conferma d'ordine.
        </p>
      </div>

      <section className="border-2 border-ink bg-paper rounded-sm p-4 grid gap-3">
        <span className={etichetta}>Destinazione</span>
        {luoghi.length > 0 && (
          <div role="radiogroup" aria-label="Destinazione" className="grid gap-1.5 md:grid-cols-2">
            {[...luoghi.map((l) => ({ id: l.id, titolo: l.nome, sotto: testoLuogo({ ...l.luogo, nome: "" }) })), { id: "altro", titolo: "Un altro indirizzo", sotto: "lo scrivo qui sotto" }].map((v) => (
              <label key={v.id} className={`flex items-start gap-2 rounded-sm border-2 px-2.5 py-1.5 cursor-pointer text-sm ${s.origine === v.id ? "border-primary bg-primary/5" : "border-ink/15 hover:bg-muted"}`}>
                <input type="radio" name="destinazione-spedizione" className="mt-1" checked={s.origine === v.id} disabled={readOnly} onChange={() => scegliLuogo(v.id)} />
                <span className="min-w-0"><span className="font-semibold">{v.titolo}</span><span className="block text-xs text-muted-foreground">{v.sotto}</span></span>
              </label>
            ))}
          </div>
        )}
        {luoghi.length === 0 && <p className="text-xs text-muted-foreground">Scegli il cliente sulla scheda (pulsante «Cliente…» in alto) per avere qui la sua sede e i suoi indirizzi di spedizione. Intanto puoi scrivere la destinazione a mano.</p>}
        <div className="grid md:grid-cols-2 gap-3 items-start">
          <label className="flex flex-col gap-1"><span className={etichetta}>Indirizzo (come esce sul preventivo)</span>
            <input className={inputCls} value={s.destinazione} disabled={readOnly} placeholder="via, numero, luogo" onChange={(e) => set({ destinazione: e.target.value, origine: s.origine || "altro" })} />
          </label>
          <fieldset disabled={readOnly} className="min-w-0"><CampiCitta cap={s.cap} citta={s.citta} provincia={s.provincia} italia onChange={(p) => set({ ...p, origine: s.origine || "altro" })} /></fieldset>
        </div>
        {provincia && !PROVINCE.includes(provincia) && <p className="text-xs font-semibold text-amber-700">La provincia «{provincia}» non è nei listini dei corrieri: correggi la sigla (due lettere, per esempio NA).</p>}
      </section>

      <section className="border-2 border-ink bg-paper rounded-sm p-4 grid gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className={etichetta}>Colli</span>
          <button type="button" disabled={readOnly} onClick={() => set({ colli: [...s.colli, colloVuoto()] })} className="h-8 px-3 border-2 border-ink/30 rounded-sm text-xs font-semibold inline-flex items-center gap-1 hover:bg-muted disabled:opacity-50"><Plus className="w-3.5 h-3.5" /> Aggiungi collo</button>
        </div>
        <div className="grid gap-2">
          <div className="hidden md:grid grid-cols-[70px_1fr_1fr_1fr_1fr_40px] gap-2 text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
            <span>Quanti</span><span>Peso l'uno (kg)</span><span>Lunghezza (cm)</span><span>Larghezza (cm)</span><span>Altezza (cm)</span><span />
          </div>
          {s.colli.map((c, i) => (
            <div key={c.id} className="grid grid-cols-3 md:grid-cols-[70px_1fr_1fr_1fr_1fr_40px] gap-2">
              <input className={inputCls} inputMode="numeric" aria-label={`Collo ${i + 1}: quanti`} value={c.quanti} disabled={readOnly} onChange={(e) => collo(c.id, { quanti: e.target.value })} />
              <input className={inputCls} inputMode="decimal" aria-label={`Collo ${i + 1}: peso in kg`} placeholder="kg" value={c.peso} disabled={readOnly} onChange={(e) => collo(c.id, { peso: e.target.value })} />
              <input className={inputCls} inputMode="decimal" aria-label={`Collo ${i + 1}: lunghezza in cm`} placeholder="cm" value={c.l} disabled={readOnly} onChange={(e) => collo(c.id, { l: e.target.value })} />
              <input className={inputCls} inputMode="decimal" aria-label={`Collo ${i + 1}: larghezza in cm`} placeholder="cm" value={c.p} disabled={readOnly} onChange={(e) => collo(c.id, { p: e.target.value })} />
              <input className={inputCls} inputMode="decimal" aria-label={`Collo ${i + 1}: altezza in cm`} placeholder="cm" value={c.h} disabled={readOnly} onChange={(e) => collo(c.id, { h: e.target.value })} />
              <button type="button" aria-label={`Togli il collo ${i + 1}`} disabled={readOnly || s.colli.length === 1} onClick={() => set({ colli: s.colli.filter((x) => x.id !== c.id) })} className="h-9 grid place-items-center border-2 border-ink/20 rounded-sm hover:bg-muted disabled:opacity-40"><Trash2 className="w-4 h-4" /></button>
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          In tutto: <b>{misure.colli}</b> {misure.colli === 1 ? "collo" : "colli"}, <b>{String(misure.pesoRealeKg).replace(".", ",")} kg</b>, {String(misure.volumeM3).replace(".", ",")} m³.
          I corrieri fanno pagare il maggiore fra il peso vero e quello del volume (Arco 300 kg per m³, TNT 250): senza le misure il prezzo può uscire più basso del vero.
        </p>
      </section>

      <section className="grid gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <span className={`${etichetta} mr-auto`}>Prezzi dei due corrieri</span>
          <label className="flex flex-col gap-1"><span className={etichetta}>Carburante Arco %</span><input className={`${inputCls} w-28`} inputMode="decimal" value={s.carburanteArco} disabled={readOnly} onChange={(e) => set({ carburanteArco: e.target.value })} /></label>
          <label className="flex flex-col gap-1"><span className={etichetta}>Carburante TNT %</span><input className={`${inputCls} w-28`} inputMode="decimal" value={s.carburanteTnt} disabled={readOnly} onChange={(e) => set({ carburanteTnt: e.target.value })} /></label>
        </div>
        <div role="radiogroup" aria-label="Corriere" className="grid md:grid-cols-2 gap-3 items-start">
          {scheda(arco, convieneArco === true)}
          {scheda(tnt, convieneArco === false)}
        </div>
      </section>

      <section className="border-2 border-ink bg-paper rounded-sm p-4 grid gap-3">
        <span className={etichetta}>Prezzo al cliente</span>
        {!scelto?.disponibile ? (
          <p className="text-sm text-muted-foreground">Scegli uno dei due corrieri qui sopra: la spedizione entra nel prezzo solo dopo la scelta.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex flex-col gap-1"><span className={etichetta}>Costo {NOME_CORRIERE[scelto.corriere]}</span><span className="h-9 grid items-center font-mono">{eur(scelto.costo)}</span></div>
              <label className="flex flex-col gap-1"><span className={etichetta}>Ricarico %</span><input className={`${inputCls} w-28`} inputMode="decimal" value={s.ricarico} disabled={readOnly} onChange={(e) => set({ ricarico: e.target.value })} /></label>
              <label className="flex flex-col gap-1"><span className={etichetta}>Oppure prezzo a mano (€)</span><input className={`${inputCls} w-36`} inputMode="decimal" placeholder={String(calcolato).replace(".", ",")} value={s.prezzoAMano} disabled={readOnly} onChange={(e) => set({ prezzoAMano: e.target.value })} /></label>
              <div className="flex flex-col gap-1 ml-auto text-right"><span className={etichetta}>Nel preventivo, + IVA</span><span className="font-display text-3xl font-semibold">{eur(prezzo)}</span></div>
            </div>
            <p className="text-xs text-muted-foreground">Sul preventivo esce: <b>{testo.nome}</b>{testo.dettagli ? ` — ${testo.dettagli}` : ""}. La trovi nel Riepilogo fra le Vendite.</p>
            {prezzo < scelto.costo && <p className="text-xs font-semibold text-amber-700">Il prezzo al cliente è più basso del costo del corriere: la spedizione è in perdita.</p>}
          </>
        )}
      </section>
    </div>
  );
};
