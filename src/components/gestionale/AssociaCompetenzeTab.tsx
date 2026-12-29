import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link2, Loader2, RefreshCw, Undo2, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/hooks/use-toast";
import { eur } from "@/lib/format";
import { collegaScadenza, elencoScadenze, type Scadenza } from "@/lib/gestionale/scadenzario";
import {
  associaScadenza, candidati, cercaVoci, scollegaScadenza, vociGiaCollegate, vociInCompetenza,
  type ScadenzaDaAssociare, type VoceCompetenza,
} from "@/lib/gestionale/associa-competenze";

const messaggio = (e: unknown) => (e instanceof Error ? e.message : String(e));
const errore = (e: unknown) => toast({ title: "Errore", description: messaggio(e), variant: "destructive" });
const dataIt = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");
const numeroDi = (s: Scadenza): string =>
  s.documento_numero != null ? `${s.documento_numero}${s.documento_serie ? `/${s.documento_serie}` : ""}/${s.documento_anno ?? ""}`.replace(/\/$/, "")
    : (s.riferimento_esterno ?? "").replace(/^\S+\s/, "").trim() || "—";

/**
 * SEZIONE TEMPORANEA (passaggio da Mexal): le scadenze non pagate che non hanno ancora la loro voce in Contabilità si collegano,
 * una per una, alla voce in competenza che c'è già. Il programma propone, decide la persona. Finito il lavoro la scheda si toglie.
 */
export const AssociaCompetenzeTab = ({ puoScrivere }: { puoScrivere: boolean }) => {
  const [scadenze, setScadenze] = useState<Scadenza[]>([]);
  const [voci, setVoci] = useState<VoceCompetenza[]>([]);
  const [collegate, setCollegate] = useState<Set<string>>(new Set());
  const [disponibile, setDisponibile] = useState(true);
  const [loading, setLoading] = useState(true);
  const [verso, setVerso] = useState<"incasso" | "pagamento">("incasso");
  const [cerca, setCerca] = useState("");
  const [scelta, setScelta] = useState<string | null>(null);
  const [cercaVoce, setCercaVoce] = useState("");
  const [occupato, setOccupato] = useState(false);
  const [fatte, setFatte] = useState<{ scadenzaId: string; cosa: string }[]>([]);
  const radice = useRef<HTMLDivElement>(null);

  const carica = useCallback(async () => {
    setLoading(true);
    try {
      const anno = new Date().getFullYear();
      const [s, v, c] = await Promise.all([elencoScadenze(), vociInCompetenza([anno - 1, anno, anno + 1]), vociGiaCollegate()]);
      setScadenze(s); setVoci(v); setCollegate(c.id); setDisponibile(c.disponibile);
    } catch (e) { errore(e); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void carica(); }, [carica]);

  const daFare = useMemo(() => scadenze.filter((s) => !s.in_contabilita && s.stato !== "saldata" && s.residuo > 0.004), [scadenze]);
  const quante = useMemo(() => ({ incasso: daFare.filter((s) => s.verso === "incasso").length, pagamento: daFare.filter((s) => s.verso === "pagamento").length }), [daFare]);
  const elenco = useMemo(() => {
    const parole = cerca.toLowerCase().split(/\s+/).filter(Boolean);
    return daFare.filter((s) => s.verso === verso && parole.every((p) => `${s.ragione_sociale ?? ""} ${numeroDi(s)} ${s.importo.toFixed(2).replace(".", ",")}`.toLowerCase().includes(p)))
      .sort((a, b) => (a.ragione_sociale ?? "").localeCompare(b.ragione_sociale ?? "", "it") || a.data_scadenza.localeCompare(b.data_scadenza));
  }, [daFare, verso, cerca]);
  const corrente = elenco.find((s) => s.id === scelta) ?? null;
  const perRegole = (s: Scadenza): ScadenzaDaAssociare => ({ id: s.id, verso: s.verso, ragione_sociale: s.ragione_sociale, data_scadenza: s.data_scadenza, importo: s.importo, residuo: s.residuo, numero: numeroDi(s) });
  const proposte = useMemo(() => (corrente ? candidati(perRegole(corrente), voci, collegate).slice(0, 8) : []), [corrente, voci, collegate]);
  const trovate = useMemo(() => (corrente ? cercaVoci(cercaVoce, corrente.verso, voci, collegate) : []), [corrente, cercaVoce, voci, collegate]);

  // scelta una scadenza, il cursore resta sulla riga: Invio porta alla prima proposta
  const allaPrimaProposta = () => radice.current?.querySelector<HTMLElement>("[data-proposta]")?.focus();
  const allaRiga = (id: string | null) => requestAnimationFrame(() => (id ? radice.current?.querySelector<HTMLElement>(`[data-scadenza="${id}"]`) : radice.current?.querySelector<HTMLElement>("[data-scadenza]"))?.focus());

  /** Dopo un'associazione si passa alla scadenza dopo, senza ricaricare tutto. */
  const fatto = (s: Scadenza, cosa: string, voceId?: string) => {
    const i = elenco.findIndex((x) => x.id === s.id);
    const dopo = elenco[i + 1]?.id ?? elenco[i - 1]?.id ?? null;
    setScadenze((l) => l.map((x) => (x.id === s.id ? { ...x, in_contabilita: true } : x)));
    if (voceId) setCollegate((c) => new Set(c).add(voceId));
    setFatte((f) => [{ scadenzaId: s.id, cosa }, ...f].slice(0, 30));
    setCercaVoce(""); setScelta(dopo); allaRiga(dopo);
  };
  const associa = async (voce: VoceCompetenza) => {
    if (!corrente || occupato) return;
    setOccupato(true);
    try {
      await associaScadenza(corrente.id, voce);
      fatto(corrente, `${corrente.ragione_sociale ?? "—"} n. ${numeroDi(corrente)} → ${voce.description} (${eur(voce.amount)})`, voce.id);
    } catch (e) { errore(e); } finally { setOccupato(false); }
  };
  const creaVoce = async () => {
    if (!corrente || occupato) return;
    setOccupato(true);
    try {
      if (await collegaScadenza(corrente.id)) fatto(corrente, `${corrente.ragione_sociale ?? "—"} n. ${numeroDi(corrente)} → voce nuova in competenza`);
      else toast({ title: "Non si può ancora", description: `In Contabilità l'anno ${corrente.data_scadenza.slice(0, 4)} non è aperto: aprilo e riprova.`, variant: "destructive" });
    } catch (e) { errore(e); } finally { setOccupato(false); }
  };
  const annullaUltima = async () => {
    const ultima = fatte[0];
    if (!ultima || occupato) return;
    setOccupato(true);
    try { await scollegaScadenza(ultima.scadenzaId); setFatte((f) => f.slice(1)); toast({ title: "Associazione tolta", description: ultima.cosa }); await carica(); setScelta(ultima.scadenzaId); allaRiga(ultima.scadenzaId); }
    catch (e) { errore(e); } finally { setOccupato(false); }
  };

  if (loading) return <div className="grid place-items-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;

  const rigaVoce = (v: VoceCompetenza, motivi: string[] | null, residuoVoce: number) => {
    const diverso = corrente ? Math.abs(residuoVoce - corrente.residuo) >= 0.011 && Math.abs(v.amount - corrente.residuo) >= 0.011 : false;
    return (
      <button key={`${v.chiave}:${v.id}`} type="button" data-proposta disabled={!puoScrivere || !disponibile || occupato} onClick={() => void associa(v)}
        className="w-full text-left rounded-sm border-2 border-ink/20 bg-paper px-3 py-2 hover:border-dept focus:outline-none focus:border-dept focus:bg-dept-soft disabled:opacity-60">
        <span className="flex items-baseline justify-between gap-3">
          <span className="font-medium min-w-0 truncate">{v.description || "—"}</span>
          <span className="tabular-nums font-semibold whitespace-nowrap">{eur(residuoVoce)}{v.acconto > 0 && <span className="text-xs font-normal text-muted-foreground"> su {eur(v.amount)}</span>}</span>
        </span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          <span>{dataIt(v.date)} · {v.anno}{v.category ? ` · ${v.category}` : ""}{v.invoiceNumber ? ` · fatt. ${v.invoiceNumber}` : ""}</span>
          {motivi?.map((m) => <Badge key={m} variant="outline" className="font-normal">{m}</Badge>)}
          {diverso && <Badge variant="outline" className="font-normal border-amber-600 text-amber-800">importo diverso: {eur(Math.abs(residuoVoce - (corrente?.residuo ?? 0)))}</Badge>}
        </span>
      </button>
    );
  };

  return (
    <div ref={radice} className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="text-sm text-muted-foreground max-w-3xl">
          Sezione temporanea per il passaggio da Mexal. A sinistra le scadenze non pagate che non hanno ancora la loro voce in Contabilità; scegline una e a destra
          compaiono le voci in competenza che possono essere la sua. Un clic (o Invio) sulla voce giusta le collega: da quel momento, associando il movimento in banca,
          la scadenza risulta pagata. La voce prende il nome e il numero di fattura dello scadenzario. Niente viene creato o cancellato, a meno che tu scelga «Crea la voce».
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={occupato || fatte.length === 0} onClick={() => void annullaUltima()} title={fatte[0]?.cosa}><Undo2 className="w-4 h-4 mr-1" /> Annulla l'ultima</Button>
          <Button variant="outline" onClick={() => void carica()}><RefreshCw className="w-4 h-4 mr-1" /> Aggiorna</Button>
        </div>
      </div>
      {!disponibile && <p className="border-2 border-amber-600 bg-amber-50 text-amber-900 rounded-sm px-3 py-2 text-sm">Le funzioni per associare non sono ancora nel database: l'elenco si vede, ma i pulsanti restano spenti finché la modifica non viene applicata.</p>}

      <div className="flex flex-wrap items-center gap-2">
        {(["incasso", "pagamento"] as const).map((v) => (
          <Button key={v} size="sm" variant={verso === v ? "default" : "outline"} aria-pressed={verso === v} onClick={() => { setVerso(v); setScelta(null); }}>
            {v === "incasso" ? "Da incassare" : "Da pagare"} ({quante[v]})
          </Button>
        ))}
        <Input data-cerca className="max-w-xs" placeholder="Cerca cliente, numero o importo" value={cerca} onChange={(e) => setCerca(e.target.value)} />
        <span className="text-sm text-muted-foreground">Restano {quante.incasso + quante.pagamento} scadenze · fatte in questa seduta {fatte.length}</span>
      </div>

      {daFare.length === 0 ? (
        <div className="text-center border-2 border-ink/20 bg-paper p-10 rounded-sm text-sm">Tutte le scadenze non pagate hanno la loro voce in Contabilità. Questa sezione ha finito il suo lavoro: si può togliere.</div>
      ) : (
        <div className="grid lg:grid-cols-2 gap-4 items-start">
          <div className="border-2 border-ink/20 bg-paper rounded-sm max-h-[65vh] overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-muted text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr><th className="px-3 py-2 font-medium">{verso === "incasso" ? "Cliente" : "Fornitore"}</th><th className="px-3 py-2 font-medium">Documento</th><th className="px-3 py-2 font-medium">Scadenza</th><th className="px-3 py-2 font-medium text-right">Da saldare</th></tr>
              </thead>
              <tbody>
                {elenco.length === 0 && <tr><td colSpan={4} className="px-3 py-8 text-center text-muted-foreground">Nessuna scadenza in questo elenco.</td></tr>}
                {elenco.map((s) => (
                  <tr key={s.id} data-elenco data-scadenza={s.id} tabIndex={0} aria-selected={scelta === s.id}
                    className={`cursor-pointer border-t border-ink/10 focus:outline-none focus:shadow-[inset_3px_0_0_0_hsl(var(--foreground))] ${scelta === s.id ? "bg-dept-soft" : "hover:bg-muted/60"}`}
                    onFocus={() => { if (scelta !== s.id) { setScelta(s.id); setCercaVoce(""); } }} onClick={(e) => { setScelta(s.id); if (e.detail === 0) allaPrimaProposta(); /* clic da tastiera (Invio): si passa alle proposte */ }}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); allaPrimaProposta(); } }}>
                    <td className="px-3 py-1.5 font-medium">{s.ragione_sociale ?? "—"}</td>
                    <td className="px-3 py-1.5 whitespace-nowrap">n. {numeroDi(s)}{s.documento_data ? ` del ${dataIt(s.documento_data)}` : ""}{s.origine === "mexal" && <span className="text-xs text-muted-foreground"> · Mexal</span>}</td>
                    <td className="px-3 py-1.5 whitespace-nowrap">{dataIt(s.data_scadenza)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{eur(s.residuo)}{Math.abs(s.residuo - s.importo) > 0.004 && <span className="text-xs text-muted-foreground"> su {eur(s.importo)}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-2 lg:sticky lg:top-2">
            {!corrente ? (
              <div className="border-2 border-dashed border-ink/25 rounded-sm p-8 text-center text-sm text-muted-foreground">Scegli una scadenza a sinistra (frecce ↑ ↓), poi Invio per passare alle voci proposte.</div>
            ) : (
              <>
                <div className="rounded-sm bg-dept text-dept-foreground px-3 py-2">
                  <div className="font-semibold">{corrente.ragione_sociale ?? "—"} · n. {numeroDi(corrente)}</div>
                  <div className="text-sm opacity-90">scadenza {dataIt(corrente.data_scadenza)} · da saldare {eur(corrente.residuo)}</div>
                </div>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Voci in competenza proposte</p>
                {proposte.length === 0 && <p className="text-sm text-muted-foreground border border-ink/15 rounded-sm px-3 py-2">Nessuna voce somiglia a questa scadenza. Cercala qui sotto, oppure crea la voce.</p>}
                {proposte.map((c) => rigaVoce(c.voce, c.motivi, c.residuoVoce))}
                <Input placeholder="Cerca un'altra voce in competenza (nome, numero, importo)" value={cercaVoce} onChange={(e) => setCercaVoce(e.target.value)} />
                {trovate.filter((v) => !proposte.some((p) => p.voce.id === v.id)).map((v) => rigaVoce(v, null, Math.round((v.amount - v.acconto) * 100) / 100))}
                {puoScrivere && (
                  <Button variant="outline" disabled={occupato} onClick={() => void creaVoce()} title="Se in Contabilità questa fattura non c'è: nasce una voce nuova in competenza alla data della scadenza">
                    {occupato ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Plus className="w-4 h-4 mr-1" />} Non c'è: crea la voce in competenza
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {fatte.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground"><Link2 className="inline w-4 h-4 mr-1" />Associazioni fatte in questa seduta ({fatte.length})</summary>
          <ul className="mt-1 space-y-0.5">{fatte.map((f, i) => <li key={i}>{f.cosa}</li>)}</ul>
        </details>
      )}
    </div>
  );
};

export default AssociaCompetenzeTab;
