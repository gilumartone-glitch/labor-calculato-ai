import { WorkshopSummaryItems } from "./WorkshopSummaryItems";
import type { QuoteCollection } from "@/lib/quote-removal";
import { pieceTitle } from "@/lib/confection";
import { misureScheda } from "@/lib/gestionale/scheda-tecnica";
import { useState } from "react";
import { motion } from "framer-motion";
import { Wrench, FileText, Printer, Trash2 } from "lucide-react";
import { costiPezziReparto } from "@/lib/gestionale/da-progettazione";
import { perimeterCost } from "@/lib/perimeter";
import { eur, num } from "@/lib/format";
import { Catalog, DepartmentState, DepartmentTotals, SubProject, getProductWorks } from "./types";
import { DEPT_LABEL } from "@/lib/produzione/types";
import { CustomerType } from "@/lib/pricing";
import { CreateCommessaButton } from "./CreateCommessaButton";
import { generateQuotePdf, pdfAnteprimaCliente } from "@/lib/quote-pdf";
import { elencoAliquote } from "@/lib/gestionale/documenti";
import { AnteprimaPagine } from "@/components/gestionale/AnteprimaPdf";
import type { DettaglioFalegnameria, VoceReparto } from "@/lib/falegnameria-preventivo";
import { pctSconto, totaliScontati, type Sconti } from "@/lib/sconti";
import { CreaPreventivoGestionaleButton } from "@/components/gestionale/CreaPreventivoGestionaleButton";

interface GeneralSummaryProps {
  jobName: string;
  setJobName: (s: string) => void;
  quantity: number;
  setQuantity: (n: number) => void;
  margin: number;
  setMargin: (n: number) => void;
  vat: number;
  setVat: (n: number) => void;
  applyVat: boolean;
  setApplyVat: (b: boolean) => void;
  /** Sconti del preventivo: uno per reparto e uno sul totale */
  sconti?: Sconti;
  setSconti?: (s: Sconti) => void;
  canRemoveDepartment?: (key: string) => boolean;
  onRemoveItem?: (department: string, collection: QuoteCollection, id: string, pieceId?: string) => void;
  onRemoveProductWork?: (subId: string, id: string) => void;
  onRemoveSale?: (categoria: string, indice: number) => void;
  departments: {
    key: string;
    label: string;
    totals: DepartmentTotals;
    state?: DepartmentState;
    catalog?: Catalog;
    customerType?: CustomerType;
    /** Reparto Vendite: i prodotti del carrello, uno per riga */
    vendite?: { nome: string; variante: string | null; um: string | null; quantita: number; prezzo: number; categoria?: string; indice?: number; schede?: import("@/lib/gestionale/scheda-tecnica").SchedaTecnica[] }[];
    /** Falegnameria: materiali per settore, costo costruzione e trasporto a parte */
    falegnameria?: DettaglioFalegnameria;
    /** Reparti che preparano da sé le righe del preventivo */
    voci?: VoceReparto[];
    details?: {
      materials?: string[];
      accessories?: string[];
      workerCount?: number;
      laborHours?: number;
      transports?: string[];
    };
  }[];
  /** Sub-progetti del preventivo (per calcolare "Assemblaggio in laboratorio"). */
  subProjects?: SubProject[];
}

export const GeneralSummary = ({
  jobName, setJobName, quantity, setQuantity,
  vat, setVat, applyVat, setApplyVat, sconti, setSconti,
  departments, subProjects = [], onRemoveSale, onRemoveItem, canRemoveDepartment, onRemoveProductWork,
}: GeneralSummaryProps) => {
  /** A sinistra: i conti dei reparti oppure il documento come lo riceve il cliente. */
  const [vista, setVista] = useState<"riepilogo" | "anteprima">("riepilogo");
  const confezioniMancanti = departments.flatMap((d) =>
    // il tipo di confezione (fondale, quinta, sipario…) è solo della Tappezzeria
    d.key === "tappezzeria"
      ? (d.state?.pieces ?? []).filter((p) => !p.confectionType).map((p) => `${d.label}: ${p.productName || "Nuovo pezzo"}`)
      : []);
  const allMaterials = departments.reduce((s, d) => s + d.totals.materials, 0);
  const allWorks = departments.reduce(
    (s, d) => s + d.totals.operations + (d.totals.perimeters ?? 0) + (d.totals.pieces ?? 0),
    0,
  );
  const allTransports = departments.reduce((s, d) => s + (d.totals.transports ?? 0), 0);
  // Lavorazioni prodotto (decorazione, assemblaggio, ignifugazione, ...): righe aggregate.
  const productWorkRows = subProjects.flatMap((s) =>
    getProductWorks(s)
      .filter((w) => (Number(w.hours) || 0) > 0)
      .map((w) => ({
        id: `${s.id}:${w.id}`,
        subId: s.id, workId: w.id,
        subName: s.name,
        name: w.name || "Lavorazione",
        dept: w.dept,
        hours: Number(w.hours) || 0,
        rate: Number(w.hourlyCost) || 0,
        cost: (Number(w.hours) || 0) * (Number(w.hourlyCost) || 0),
      })),
  );
  const productWorksTotal = productWorkRows.reduce((s, r) => s + r.cost, 0);
  // alias per retrocompatibilità con nome vecchio usato in snapshot
  const assemblyLabRows = productWorkRows;
  const assemblyLabTotal = productWorksTotal;
  const cost = departments.reduce((s, d) => s + d.totals.total, 0) + productWorksTotal;

  // Il margine è già conteggiato nei prezzi dei reparti.
  const marginAmount = 0;
  const scontati = totaliScontati(departments.map((d) => ({ key: d.key, totale: d.totals.total })), productWorksTotal, sconti);
  const scontoDi = (key: string) => scontati.reparti.find((r) => r.key === key);
  const cambiaSconto = (key: string | null, valore: string) => {
    if (!setSconti) return;
    const pct = pctSconto(valore.replace(",", "."));
    if (key === null) setSconti({ ...sconti, finale: pct });
    else setSconti({ ...sconti, reparti: { ...(sconti?.reparti ?? {}), [key]: pct } });
  };
  const net = scontati.netto + marginAmount;
  const vatAmount = applyVat ? net * (vat / 100) : 0;
  const total = net + vatAmount;

  // Titolo schedina (draft attivo) come default per il dialog "Crea commessa nel Flow"
  const schedinaTitle = (() => {
    try {
      if (typeof window === "undefined") return "";
      return localStorage.getItem("officina:active-draft-name") || "";
    } catch { return ""; }
  })();

  /** Il progetto così com'è: lo usano le stampe e il preventivo del Gestionale, così mostrano le stesse voci. */
  const riepilogoProgetto = () => ({
    jobName: jobName || schedinaTitle,
    quantity, margin: 0, vat, applyVat, sconti,
    departments: departments.map((d) => ({ key: d.key, label: d.label, totals: d.totals, state: d.state, catalog: d.catalog, customer: d.customerType, vendite: d.vendite, voci: d.voci })),
    subProjects,
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_420px] gap-8">
      {/* Breakdown reparti */}
      <div className="space-y-6">
        <div className="pb-4 border-b-2 border-ink">
          <h2 className="font-display text-3xl md:text-4xl font-semibold leading-none">
            Riepilogo generale
          </h2>
          <p className="text-sm text-muted-foreground mt-2">
            Somma di tutti i reparti.
          </p>
        </div>

        <div className="inline-flex border-2 border-ink rounded-sm overflow-hidden text-xs font-bold uppercase tracking-wider" role="group" aria-label="Cosa vedere">
          {(["riepilogo", "anteprima"] as const).map((v) => (
            <button key={v} type="button" aria-pressed={vista === v} onClick={() => setVista(v)}
              className={`px-4 py-2 ${vista === v ? "bg-ink text-paper" : "bg-paper text-ink hover:bg-ink/10"}`}>
              {v === "riepilogo" ? "Riepilogo" : "Anteprima del documento"}
            </button>
          ))}
        </div>

        {vista === "anteprima" && (
          confezioniMancanti.length > 0
            ? <p role="alert" className="text-sm text-destructive">Scegli il tipo di confezione sui pezzi prima di vedere il preventivo: {confezioniMancanti.join(", ")}.</p>
            : total === 0
            ? <p className="text-sm text-muted-foreground">La scheda non ha ancora costi: non c'è nulla da mostrare.</p>
            : <AnteprimaPagine versione={JSON.stringify(riepilogoProgetto())} creaPdf={async () => (await pdfAnteprimaCliente(riepilogoProgetto(), await elencoAliquote().catch(() => []))).byte} />
        )}
        {vista === "riepilogo" && (<>
        <section className="panel p-6">
          <div className="flex items-center justify-between mb-4">
            <span className="font-mono text-xs text-primary font-bold tracking-widest">§ REPARTI</span>
            <span className="label-cap">Costi diretti</span>
          </div>
          <div className="rule-line mb-4" />

          {departments.map((d) => {
            const costiPezzi = costiPezziReparto({ ...d, customer: d.customerType });
            return (
            <div key={d.key} className="py-3 border-b border-dashed border-ink/20 last:border-0">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-display text-xl font-semibold">{d.label}</h3>
                <span className="font-mono text-lg font-semibold tabular-nums">
                  {eur(d.totals.total)}
                </span>
              </div>
              {d.falegnameria && <FalegnameriaDetail d={d.falegnameria} />}
              <div className={`grid grid-cols-3 gap-2 text-xs font-mono text-muted-foreground ${d.falegnameria ? "hidden" : ""}`}>
                {[
                  { label: "Materiali", value: d.totals.materials + (d.totals.pieceMaterials ?? 0) },
                  { label: "Lavorazioni", value: d.totals.operations + (d.totals.perimeters ?? 0) + (d.totals.pieceWorks ?? 0) },
                  ...(d.totals.pieceMaterials !== undefined && d.totals.pieceWorks !== undefined ? [] : [{ label: "Pezzi (materiale e lavorazioni)", value: d.totals.pieces ?? 0 }]),
                  { label: "Trasporti", value: d.totals.transports ?? 0 },
                ].filter(r => Math.abs(r.value) >= 0.005).map(r => <div key={r.label} className="flex justify-between gap-2"><span>{r.label}</span><span className="tabular-nums">{eur(r.value)}</span></div>)}
              </div>
              {d.state && <ul className="mt-3 space-y-2 text-sm">
                {(["pieces", "materials", "operations", "perimeters", "transports"] as QuoteCollection[]).flatMap(collection => (d.state![collection] ?? []).map((row, index) => {
                  const item = row as any;
                  const name = collection === "pieces" ? pieceTitle(item) : item.name || item.description || (collection === "materials" ? d.catalog?.materials.find(m => m.id === item.catalogId)?.name || "Materiale" : "Lavorazione");
                  const misure = collection === "pieces" ? (item.width > 0 && item.height > 0
                    ? misureScheda({ forma: item.shape ?? "rect", larghezza: Number(item.width), altezza: Number(item.height), unita: item.dimUnit ?? "cm", baseMinore: item.widthBottom ? Number(item.widthBottom) : null })
                    : "Misure non indicate") : null;
                  const prezzo = collection === "pieces" ? costiPezzi[index]
                    : collection === "operations" ? item.quantity * item.rate
                    : collection === "perimeters" ? perimeterCost(item)
                    : item.quantity * item.unitCost;
                  return <li key={`${collection}:${item.id}`} className="border-t border-dashed border-ink/20 pt-2">
                    <div className="flex items-center justify-between gap-3"><span className="min-w-0">{name}{misure && <span className="text-muted-foreground font-mono text-xs"> · {misure}</span>}</span><span className="ml-auto shrink-0 whitespace-nowrap font-mono tabular-nums">{eur(Number.isFinite(prezzo) ? prezzo : 0)}</span>{onRemoveItem && canRemoveDepartment?.(d.key) && !item.ghostFromPieceId && <button type="button" aria-label={`Togli ${name} dal preventivo`} title={`Togli ${name} dal preventivo`} onClick={() => onRemoveItem(d.key, collection, item.id)} className="text-destructive shrink-0 inline-flex items-center justify-center rounded-sm p-2 hover:bg-destructive/10"><Trash2 className="h-4 w-4" aria-hidden="true" /></button>}</div>
                  </li>;
                }))}
              </ul>}
              {d.vendite && d.vendite.length > 0 && (
                <ul className="mt-3 space-y-2 text-sm">
                  {d.vendite.map((v, i) => (
                    <li key={`${v.categoria}:${v.indice ?? i}`} className="flex items-center justify-between gap-3 border-t border-dashed border-ink/20 pt-2">
                      <span>{v.nome}{v.variante ? ` · ${v.variante}` : ""} · {num(v.quantita, 2)} {v.um} · {eur(v.quantita * v.prezzo)}</span>
                      {onRemoveSale && v.categoria !== undefined && v.indice !== undefined && (
                        <button type="button" aria-label={`Togli ${v.nome} dal preventivo`} title={`Togli ${v.nome} dal preventivo`} onClick={() => onRemoveSale(v.categoria!, v.indice!)} className="text-destructive shrink-0 inline-flex items-center justify-center rounded-sm p-2 hover:bg-destructive/10"><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {d.details && !d.vendite?.length && (
                <div className="mt-3 grid gap-2 text-xs text-muted-foreground md:grid-cols-2">
                  <DetailList title="Materiali" items={d.details.materials} />
                  <DetailList title="Accessori" items={d.details.accessories} />
                  <div className="font-mono">Lavoratori: {d.details.workerCount ?? 0} · Ore: {num(d.details.laborHours ?? 0, 1)}</div>
                  <DetailList title="Trasporti" items={d.details.transports} />
                </div>
              )}
            </div>
          ); })}

          <WorkshopSummaryItems department="falegnameria" writable={!!canRemoveDepartment?.("falegnameria")} />
          <WorkshopSummaryItems department="montaggi" writable={!!canRemoveDepartment?.("montaggi")} />

          {productWorkRows.length > 0 && (
            <div className="py-3 border-b border-dashed border-ink/20 last:border-0 bg-amber-50/40 -mx-6 px-6">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-display text-xl font-semibold inline-flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-amber-700" />
                  Lavorazioni prodotto
                </h3>
                <span className="font-mono text-lg font-semibold tabular-nums">{eur(productWorksTotal)}</span>
              </div>
              <div className="space-y-1 text-xs font-mono text-muted-foreground">
                {productWorkRows.map((r) => (
                  <div key={r.id} className="flex items-center justify-between">
                    <span>· {r.subName} — {r.name} <span className="opacity-60">({DEPT_LABEL[r.dept as keyof typeof DEPT_LABEL] ?? r.dept})</span> · {num(r.hours, 1)}h × {eur(r.rate)}/h</span>
                    <span className="tabular-nums">{eur(r.cost)}</span>
                    {onRemoveProductWork && <button type="button" aria-label={`Togli ${r.name} da ${r.subName}`} title={`Togli ${r.name} da ${r.subName}`} className="text-destructive shrink-0 inline-flex items-center justify-center rounded-sm p-2 hover:bg-destructive/10" onClick={() => onRemoveProductWork(r.subId, r.workId)}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>}
                  </div>
                ))}
                <div className="text-[10px] italic mt-1">
                  Un task per riga viene lanciato nel reparto scelto, bloccato dalle lavorazioni base del sub.
                </div>
              </div>
            </div>
          )}

          <div className="mt-5 pt-4 border-t-2 border-ink flex items-center justify-between">
            <span className="font-display text-xl font-semibold">Totale costi diretti</span>
            <span className="font-mono text-2xl font-semibold tabular-nums">{eur(cost)}</span>
          </div>
        </section>

        <section className="panel p-6">
          <div className="grid grid-cols-2 gap-6">
            <div>
              <label className="label-cap block mb-2">Materiali totali</label>
              <div className="font-mono text-xl font-semibold tabular-nums">{eur(allMaterials)}</div>
              <div className="text-xs text-muted-foreground mt-1 font-mono">
                {cost > 0 ? `${num((allMaterials / cost) * 100, 1)}%` : "-"} sul costo
              </div>
            </div>
            <div>
              <label className="label-cap block mb-2">Pezzi e lavorazioni totali</label>
              <div className="font-mono text-xl font-semibold tabular-nums">{eur(allWorks)}</div>
              <div className="text-xs text-muted-foreground mt-1 font-mono">
                {cost > 0 ? `${num((allWorks / cost) * 100, 1)}%` : "-"} sul costo
              </div>
            </div>
            <div>
              <label className="label-cap block mb-2">Trasporti totali</label>
              <div className="font-mono text-xl font-semibold tabular-nums">{eur(allTransports)}</div>
              <div className="text-xs text-muted-foreground mt-1 font-mono">
                {cost > 0 ? `${num((allTransports / cost) * 100, 1)}%` : "-"} sul costo
              </div>
            </div>
          </div>
        </section>
        </>)}
      </div>

      {/* Pannello finale prezzo */}
      <aside className="panel p-6 md:p-8 sticky top-6 bg-ink text-paper border-ink h-fit">
        <div className="flex items-center justify-between mb-6">
          <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper/60">
            Prezzo finale · Live
          </span>
          <span className="font-mono text-[10px] text-primary">●</span>
        </div>

        <input
          type="text"
          value={jobName || schedinaTitle}
          onChange={(e) => setJobName(e.target.value)}
          placeholder={schedinaTitle || "Nome lavorazione"}
          className="w-full bg-transparent border-0 border-b border-paper/30 text-paper font-display text-2xl pb-2 mb-6 focus:outline-none focus:border-primary placeholder:text-paper/30"
        />

        <dl className="space-y-3 font-mono text-sm">
          {departments.map((d) => (
              <div key={d.key} className="text-paper/80">
                <div className="flex justify-between items-center">
                  <dt className="text-xs uppercase tracking-wider">{d.label}</dt>
                  <dd className="tabular-nums">{eur(d.totals.total)}</dd>
                </div>
                <div className="flex justify-between items-center text-paper/60 mt-1">
                  <label className="text-[11px] inline-flex items-center gap-1">
                    Sconto
                    <input
                      type="number" min={0} max={100} step={0.5} inputMode="decimal"
                      aria-label={`Sconto ${d.label} in percentuale`}
                      value={scontoDi(d.key)?.scontoPct || ""}
                      placeholder="0"
                      onChange={(e) => cambiaSconto(d.key, e.target.value)}
                      className="w-14 bg-transparent border-b border-paper/30 text-center font-mono focus:outline-none focus:border-primary text-paper"
                    />
                    %
                  </label>
                  {(scontoDi(d.key)?.scontoPct ?? 0) > 0 && (
                    <span className="tabular-nums text-[11px]">− {eur(d.totals.total - scontoDi(d.key)!.scontato)} → {eur(scontoDi(d.key)!.scontato)}</span>
                  )}
                </div>

              </div>
          ))}
          <div className="h-px bg-paper/20 my-3" />
          <div className="flex justify-between items-center">
            <dt className="text-xs uppercase tracking-wider text-paper/60">Subtotale costi</dt>
            <dd className="tabular-nums text-paper/70">{eur(cost)}</dd>
          </div>
          {scontati.scontoReparti > 0.004 && (
            <div className="flex justify-between items-center text-paper/70">
              <dt className="text-xs uppercase tracking-wider text-paper/60">Sconti dei reparti</dt>
              <dd className="tabular-nums">− {eur(scontati.scontoReparti)}</dd>
            </div>
          )}
          <div className="flex justify-between items-center">
            <dt className="text-xs uppercase tracking-wider text-paper/60">
              <label className="inline-flex items-center gap-1">
                Sconto finale
                <input
                  type="number" min={0} max={100} step={0.5} inputMode="decimal"
                  aria-label="Sconto finale in percentuale"
                  value={scontati.finalePct || ""}
                  placeholder="0"
                  onChange={(e) => cambiaSconto(null, e.target.value)}
                  className="w-14 ml-1 bg-transparent border-b border-paper/30 text-center font-mono focus:outline-none focus:border-primary text-paper"
                />
                %
              </label>
            </dt>
            <dd className="tabular-nums text-paper/70">{scontati.scontoFinale > 0.004 ? `− ${eur(scontati.scontoFinale)}` : eur(0)}</dd>
          </div>
          {scontati.pieno - scontati.netto > 0.004 && (
            <div className="flex justify-between items-center">
              <dt className="text-xs uppercase tracking-wider text-paper/60">Imponibile scontato</dt>
              <dd className="tabular-nums text-paper">{eur(net)}</dd>
            </div>
          )}
          <div className="flex justify-between items-center">
            <dt className="text-xs uppercase tracking-wider text-paper/60">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyVat}
                  onChange={(e) => setApplyVat(e.target.checked)}
                  className="accent-primary"
                />
                IVA
              </label>
              <input
                type="number"
                step={0.5}
                value={vat}
                onChange={(e) => setVat(parseFloat(e.target.value) || 0)}
                disabled={!applyVat}
                className="w-12 ml-2 bg-transparent border-b border-paper/30 text-center font-mono focus:outline-none focus:border-primary text-paper disabled:opacity-40"
              />
              <span className="ml-1">%</span>
            </dt>
            <dd className="tabular-nums text-paper/70">{eur(vatAmount)}</dd>
          </div>
        </dl>

        <div className="rule-line my-6 opacity-40" />

        <motion.div
          key={total}
          initial={{ scale: 0.98, opacity: 0.7 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.2 }}
        >
          <div className="text-paper/60 text-[10px] uppercase tracking-[0.2em] mb-2">
            Totale
          </div>
          <div className="font-display text-5xl md:text-6xl font-semibold text-primary tabular-nums leading-none break-all">
            {eur(total)}
          </div>
        </motion.div>

        {/* Stampa preventivo */}
        <div className="mt-6 pt-6 border-t border-paper/20 space-y-2">
          <div className="text-paper/60 text-[10px] uppercase tracking-[0.2em] mb-2">Preventivo</div>
          <p className="text-paper/50 text-[11px] leading-snug mb-2">Il preventivo da mandare al cliente si fa dal Gestionale: prende il numero in ordine con gli altri e da lì si trasforma in conferma d'ordine. L'anteprima serve solo a vedere il documento prima di scegliere il cliente.</p>
          {confezioniMancanti.length > 0 && <p role="alert" className="text-sm text-paper">Scegli il tipo di confezione sui pezzi prima di creare il preventivo: {confezioniMancanti.join(", ")}.</p>}
          <button
            type="button"
            onClick={() => { void generateQuotePdf(riepilogoProgetto(), "cliente"); }}
            disabled={total === 0 || confezioniMancanti.length > 0}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 border border-paper/40 rounded-sm text-xs font-bold uppercase tracking-wider hover:bg-paper/10 disabled:opacity-40"
          >
            <Printer className="w-3.5 h-3.5" /> Anteprima cliente (senza numero)
          </button>
          <button
            type="button"
            onClick={() => { void generateQuotePdf(riepilogoProgetto(), "interno"); }}
            disabled={total === 0 || confezioniMancanti.length > 0}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 border border-paper/40 rounded-sm text-xs font-bold uppercase tracking-wider hover:bg-paper/10 disabled:opacity-40"
          >
            <FileText className="w-3.5 h-3.5" /> Stampa interna (con costi)
          </button>
          <CreaPreventivoGestionaleButton
            disabled={total === 0 || confezioniMancanti.length > 0}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 border border-paper/40 rounded-sm text-xs font-bold uppercase tracking-wider hover:bg-paper/10 disabled:opacity-40"
            riepilogo={riepilogoProgetto}
          />
        </div>

        {/* Crea commessa nel Flow */}
        <div className="mt-6 pt-6 border-t border-paper/20">
          <CreateCommessaButton
            label="Trasforma in commessa nel Flow"
            richiedeOrdine
            defaultTitle={schedinaTitle || jobName || ""}
            defaultAmount={total}
            defaultReparto="generale"
            snapshot={{
              source: "summary",
              jobName,
              quantity,
              margin: 0,
              vat,
              applyVat,
              sconti,
              cost,
              marginAmount,
              net,
              vatAmount,
              total,
              departments,
              subProjects,
              assemblyLabTotal,
            }}
            variant="primary"
            disabled={total === 0}
          />
        </div>
      </aside>
    </div>
  );
};

const FalegnameriaDetail = ({ d }: { d: DettaglioFalegnameria }) => {
  const riga = (nome: string, valore: number, forte = false) => (
    <div className={`flex justify-between gap-3 font-mono text-xs ${forte ? "font-semibold text-ink" : "text-muted-foreground"}`}>
      <span>{nome}</span><span className="tabular-nums">{eur(valore)}</span>
    </div>
  );
  return (
    <div className="space-y-3">
      {d.settori.map((s) => (
        <div key={s.key} role="group" aria-label={`Materiali · ${s.label}`}>
          <div className="flex justify-between gap-3 border-b border-ink/20 pb-1 font-mono text-xs font-semibold text-ink">
            <span>{s.label}</span><span className="tabular-nums">{eur(s.subtotale)}</span>
          </div>
          {s.righe.length === 0 ? (
            <div className="pt-1 font-mono text-xs text-muted-foreground">Nessuna voce</div>
          ) : (
            <table className="mt-1 w-full font-mono text-xs text-muted-foreground">
              <tbody>
                {s.righe.map((r, i) => (
                  <tr key={i}>
                    <td className="py-0.5 pr-2">{r.nome || "Materiale"}{r.nascosta && <span className="ml-2 rounded-sm border border-ink/20 px-1 text-[10px] uppercase tracking-wide">non in preventivo</span>}</td>
                    <td className="whitespace-nowrap px-2 text-right tabular-nums">{num(r.quantita, 2)} {r.unita}</td>
                    <td className="whitespace-nowrap px-2 text-right tabular-nums">× {eur(r.prezzo)}</td>
                    <td className="whitespace-nowrap pl-2 text-right tabular-nums">{eur(r.totale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ))}
      <div className="space-y-1 border-t border-ink/20 pt-2">
        {riga("Totale materiali", d.materiali)}
        {riga(`Manodopera${d.ore > 0 ? ` · ${num(d.ore, 1)} h` : ""}${d.manodoperaNascosta ? " · non in preventivo" : ""}`, d.manodopera)}
        {d.montaggio > 0 && riga("Montaggio in cantiere", d.montaggio)}
        {riga("Costo costruzione", d.prezzoCostruzione, true)}
        {riga("Trasporto (a parte)", d.prezzoTrasporto, true)}
        <div className="pt-1 text-[11px] text-muted-foreground">
          Nel preventivo: {d.modo === "insieme" ? "una riga «Costo costruzione»" : "le voci una per una (quelle segnate «non in preventivo» stanno insieme in «Costo costruzione»)"}, più il trasporto a parte. Si cambia in Costruzione, nel riquadro «Riepilogo preventivo».
        </div>
      </div>
    </div>
  );
};

const DetailList = ({ title, items }: { title: string; items?: string[] }) => {
  if (!items?.length) return <div className="font-mono">{title}: -</div>;
  return (
    <div>
      <div className="font-mono font-semibold text-ink">{title}</div>
      <ul className="mt-1 space-y-0.5">
        {items.slice(0, 4).map((item, index) => <li key={`${item}-${index}`} className="truncate">{item}</li>)}
        {items.length > 4 && <li>+{items.length - 4} altre voci</li>}
      </ul>
    </div>
  );
};