import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { Archive, ArrowLeft, ChevronRight, Flame, Link2, Loader2, Pencil, Plus, Save, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/hooks/use-toast";
import { eur } from "@/lib/format";
import { aggiornaAltezzaPezzo, aggiornaFiglioMaggiore, aggiornaNoteArticolo, aggiornaPesoArticolo, aggiornaVariante, rinominaArticolo } from "@/lib/gestionale/api";
import { compagneAssolute, elencoCollegamenti, type Collegamento } from "@/lib/gestionale/collegamenti";
import { FIGLI_FISSI, FIGLIO_PREDEFINITO, gruppiVarianti, intervalloPrezzi, riepilogoProdotto, variantiInOrdine, type Giacenze } from "@/lib/gestionale/prodotti-elenco";
import { ALTEZZA_PEZZO_LABEL, attributiNoti, CATEGORIA_LABEL, descriviCaratteristiche, descriviVariante, etichettaAttributo, REPARTO_LABEL, type AltezzaPezzo, type Articolo, type Variante } from "@/lib/gestionale/types";

const errore = (e: unknown) => toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
const fmtQta = (n: number) => new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 }).format(n);
const numeroOppureNull = (s: string): number | null => { const t = s.trim().replace(",", "."); if (!t) return null; const n = Number(t); return Number.isFinite(n) && n >= 0 ? n : null; };
const prezzo = (n: number | null | undefined, um: string) => (n == null ? "—" : `${eur(n)} / ${um}`);
/** Il prezzo di vendita in elenco: uno solo, oppure «pezza · taglio» quando la variante li ha tutti e due. */
const vendita = (v: Variante) => (v.prezzo_um == null && v.prezzo_taglio_um == null ? "—" : v.prezzo_taglio_um == null ? eur(v.prezzo_um as number) : `${v.prezzo_um == null ? "—" : eur(v.prezzo_um)} · taglio ${eur(v.prezzo_taglio_um)}`);
const virgola = (n: number | null | undefined) => (n == null ? "" : String(n).replace(".", ","));

/** Sposta il fuoco sulla riga vicina dell'elenco, saltando quelle nascoste. */
/** Porta il fuoco sulla riga «madre» più vicina sopra questa (il colore sopra l'altezza, il prodotto sopra il colore). */
const sali = (da: HTMLElement, attributo: string) => {
  let e = da.previousElementSibling as HTMLElement | null;
  while (e && !e.hasAttribute(attributo)) e = e.previousElementSibling as HTMLElement | null;
  e?.focus();
};
/** Come si chiama il figlio maggiore di un prodotto. */
const nomeFiglio = (chiave: string) => FIGLI_FISSI.find((f) => f.chiave === chiave)?.nome ?? attributiNoti().find((a) => a.codice === chiave)?.nome ?? chiave;

const vai = (da: HTMLElement, passo: 1 | -1) => {
  const righe = Array.from(da.closest("[data-elenco-prodotti]")?.querySelectorAll<HTMLElement>("[data-riga]") ?? []);
  righe[righe.indexOf(da) + passo]?.focus();
};

type Azioni = {
  onFornitore: (a: Articolo) => void;
  onStoria: (a: Articolo) => void;
  onReparti: (a: Articolo) => void;
  onCollegati: (a: Articolo) => void;
  onTutteLeVarianti: (a: Articolo) => void;
  onNuovaVariante: (a: Articolo) => void;
  onArchivia: (tipo: "articolo" | "variante", id: string, nome: string) => void;
};

/**
 * Elenco dei prodotti del magazzino: una riga per prodotto con giacenza, impegnato, disponibile e prezzo.
 * La freccia fa scendere le varianti; un clic sul nome apre la scheda. Qui non si modifica niente.
 */
export const ElencoProdotti = ({ articoli, varianti, giacenze, puoScrivere, scelti, onScelti, onApri }: {
  articoli: Articolo[];
  varianti: Variante[];
  giacenze: Giacenze;
  puoScrivere: boolean;
  scelti: Set<string>;
  onScelti: (s: Set<string>) => void;
  onApri: (articoloId: string, varianteId?: string) => void;
}) => {
  const [aperti, setAperti] = useState<Set<string>>(new Set());
  /** i figli aperti dentro un prodotto: «id prodotto|nome del figlio» */
  const [figliAperti, setFigliAperti] = useState<Set<string>>(new Set());
  const cambiaFiglio = (k: string, apri?: boolean) => setFigliAperti((p) => { const n = new Set(p); if (apri ?? !n.has(k)) n.add(k); else n.delete(k); return n; });
  const perArticolo = useMemo(() => {
    const m = new Map<string, Variante[]>();
    for (const v of varianti) { const l = m.get(v.articolo_id); if (l) l.push(v); else m.set(v.articolo_id, [v]); }
    return m;
  }, [varianti]);
  const cambia = (id: string, apri?: boolean) => setAperti((p) => { const n = new Set(p); if (apri ?? !n.has(id)) n.add(id); else n.delete(id); return n; });

  return (
    <div className="border-2 border-ink/20 bg-paper rounded-sm overflow-x-auto" data-elenco-prodotti>
      <table className="w-full text-sm">
        <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
          <tr>
            <th className="w-16 px-2 py-2" />
            <th className="px-2">Codice</th>
            <th className="px-2">Prodotto</th>
            <th className="px-2 text-right">Giacenza</th>
            <th className="px-2 text-right">Impegnato</th>
            <th className="px-2 text-right">Disponibile</th>
            <th className="px-3 text-right">Prezzo</th>
          </tr>
        </thead>
        <tbody>
          {articoli.map((a) => {
            const vs = perArticolo.get(a.id) ?? [];
            const r = riepilogoProdotto(vs, giacenze);
            const aperto = aperti.has(a.id);
            const conVarianti = vs.length > 1;
            return (
              <Fragment key={a.id}>
                <tr data-riga data-prodotto tabIndex={0} className="border-t border-ink/10 cursor-pointer hover:bg-dept-soft/40 focus:bg-dept-soft/70 focus:outline-none"
                  title={conVarianti ? "Clic: mostra o chiude le varianti · clic sul nome o Invio: apre la scheda · → e ← da tastiera" : "Clic o Invio: apre la scheda"}
                  onClick={() => (conVarianti ? cambia(a.id) : onApri(a.id))}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === "Enter") { e.preventDefault(); onApri(a.id); }
                    else if (e.key === "ArrowRight" && conVarianti) { e.preventDefault(); cambia(a.id, true); }
                    else if (e.key === "ArrowLeft" && conVarianti) { e.preventDefault(); cambia(a.id, false); }
                    else if (e.key === "ArrowDown") { e.preventDefault(); vai(e.currentTarget, 1); }
                    else if (e.key === "ArrowUp") { e.preventDefault(); vai(e.currentTarget, -1); }
                  }}>
                  <td className="px-2 py-1.5 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    {puoScrivere && <input type="checkbox" className="mr-1 align-middle" aria-label={`Spunta ${a.nome}`} checked={scelti.has(a.id)} onChange={(e) => { const n = new Set(scelti); if (e.target.checked) n.add(a.id); else n.delete(a.id); onScelti(n); }} />}
                    {conVarianti && (
                      <button type="button" tabIndex={-1} aria-expanded={aperto} aria-label={aperto ? "Chiudi le varianti" : "Mostra le varianti"} title={`${vs.length} varianti`}
                        className="inline-grid h-6 w-6 place-items-center rounded-sm align-middle hover:bg-dept-soft" onClick={(e) => { e.stopPropagation(); cambia(a.id); }}>
                        <ChevronRight className={`h-4 w-4 transition-transform ${aperto ? "rotate-90" : ""}`} />
                      </button>
                    )}
                  </td>
                  <td className="px-2 font-mono text-xs whitespace-nowrap">{a.codice}</td>
                  <td className="px-2">
                    {conVarianti
                      ? <button type="button" tabIndex={-1} className="font-semibold text-left underline-offset-2 hover:underline" title="Apri la scheda del prodotto" onClick={(e) => { e.stopPropagation(); onApri(a.id); }}>{a.nome}</button>
                      : <span className="font-semibold">{a.nome}</span>}
                    <span className="ml-2 text-xs text-muted-foreground">{conVarianti ? `${vs.length} varianti` : vs.length === 1 ? descriviVariante(vs[0], { senzaIgnifugo: true }) : "senza varianti"}</span>
                  </td>
                  <td className="px-2 text-right tabular-nums whitespace-nowrap">{fmtQta(r.giacenza)} {a.um}</td>
                  <td className="px-2 text-right tabular-nums whitespace-nowrap text-muted-foreground">{r.impegnato > 0 ? `${fmtQta(r.impegnato)} ${a.um}` : "—"}</td>
                  <td className={`px-2 text-right tabular-nums whitespace-nowrap font-medium ${r.disponibile < 0 ? "text-destructive" : ""}`}>{fmtQta(r.disponibile)} {a.um}</td>
                  <td className="px-3 text-right tabular-nums whitespace-nowrap">{intervalloPrezzi(r.prezzoMin, r.prezzoMax, eur)}</td>
                </tr>
                {aperto && (() => {
                  const chiave = a.figlio_maggiore || FIGLIO_PREDEFINITO;
                  const gruppi = gruppiVarianti(vs, chiave, etichettaAttributo);
                  const rigaVariante = (v: Variante, sotto: boolean) => (
                    <tr key={v.id} data-riga tabIndex={0} className="border-t border-ink/5 bg-muted/30 cursor-pointer hover:bg-dept-soft/40 focus:bg-dept-soft/70 focus:outline-none" title="Clic o Invio: apre la scheda della variante"
                      onClick={() => onApri(a.id, v.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") { e.preventDefault(); onApri(a.id, v.id); }
                        else if (e.key === "ArrowDown") { e.preventDefault(); vai(e.currentTarget, 1); }
                        else if (e.key === "ArrowUp") { e.preventDefault(); vai(e.currentTarget, -1); }
                        else if (e.key === "ArrowLeft") { e.preventDefault(); sali(e.currentTarget, sotto ? "data-figlio" : "data-prodotto"); }
                      }}>
                      <td />
                      <td className={`px-2 py-1 font-mono text-xs whitespace-nowrap ${sotto ? "pl-9" : "pl-5"}`}>{v.codice}</td>
                      <td className={sotto ? "px-2 pl-9" : "px-2 pl-5"}><span className="inline-flex items-center gap-1.5">{v.ignifugo && <Flame className="h-3.5 w-3.5 text-dept" aria-label="Ignifugo" />}{descriviVariante(v, { senzaIgnifugo: true, senza: sotto ? chiave : null }) || "—"}</span></td>
                      <td className="px-2 text-right tabular-nums whitespace-nowrap">{fmtQta(giacenze[v.id]?.giacenza ?? 0)} {a.um}</td>
                      <td className="px-2 text-right tabular-nums whitespace-nowrap text-muted-foreground">{(giacenze[v.id]?.impegnato ?? 0) > 0 ? `${fmtQta(giacenze[v.id].impegnato)} ${a.um}` : "—"}</td>
                      <td className={`px-2 text-right tabular-nums whitespace-nowrap font-medium ${(giacenze[v.id]?.disponibile ?? 0) < 0 ? "text-destructive" : ""}`}>{fmtQta(giacenze[v.id]?.disponibile ?? 0)} {a.um}</td>
                      <td className="px-3 text-right tabular-nums whitespace-nowrap">{vendita(v)}</td>
                    </tr>
                  );
                  if (gruppi.length === 0) return variantiInOrdine(vs).map((v) => rigaVariante(v, false));
                  return gruppi.map((g) => {
                    const k = `${a.id}|${g.nome}`; const su = figliAperti.has(k); const rg = riepilogoProdotto(g.varianti, giacenze);
                    return (
                      <Fragment key={k}>
                        <tr data-riga data-figlio tabIndex={0} aria-expanded={su} className="border-t border-ink/5 bg-muted/50 cursor-pointer hover:bg-dept-soft/40 focus:bg-dept-soft/70 focus:outline-none"
                          title={`${nomeFiglio(chiave)}: ${g.nome} · clic, Invio o →: mostra o chiude le sue varianti`}
                          onClick={() => cambiaFiglio(k)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") { e.preventDefault(); cambiaFiglio(k); }
                            else if (e.key === "ArrowRight") { e.preventDefault(); cambiaFiglio(k, true); }
                            else if (e.key === "ArrowLeft") { e.preventDefault(); if (su) cambiaFiglio(k, false); else sali(e.currentTarget, "data-prodotto"); }
                            else if (e.key === "ArrowDown") { e.preventDefault(); vai(e.currentTarget, 1); }
                            else if (e.key === "ArrowUp") { e.preventDefault(); vai(e.currentTarget, -1); }
                          }}>
                          <td className="px-2 text-right"><ChevronRight className={`inline h-4 w-4 transition-transform ${su ? "rotate-90" : ""}`} /></td>
                          <td />
                          <td className="px-2 py-1 pl-5"><span className="font-medium">{g.nome}</span><span className="ml-2 text-xs text-muted-foreground">{g.varianti.length} {g.varianti.length === 1 ? "variante" : "varianti"}</span></td>
                          <td className="px-2 text-right tabular-nums whitespace-nowrap">{fmtQta(rg.giacenza)} {a.um}</td>
                          <td className="px-2 text-right tabular-nums whitespace-nowrap text-muted-foreground">{rg.impegnato > 0 ? `${fmtQta(rg.impegnato)} ${a.um}` : "—"}</td>
                          <td className={`px-2 text-right tabular-nums whitespace-nowrap font-medium ${rg.disponibile < 0 ? "text-destructive" : ""}`}>{fmtQta(rg.disponibile)} {a.um}</td>
                          <td className="px-3 text-right tabular-nums whitespace-nowrap">{intervalloPrezzi(rg.prezzoMin, rg.prezzoMax, eur)}</td>
                        </tr>
                        {su && g.varianti.map((v) => rigaVariante(v, true))}
                      </Fragment>
                    );
                  });
                })()}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

const Dato = ({ nome, children }: { nome: string; children: ReactNode }) => (
  <div className="border-b border-ink/10 py-1.5"><div className="text-xs uppercase tracking-wide text-muted-foreground">{nome}</div><div className="text-sm break-words">{children || "—"}</div></div>
);
const Numero = ({ nome, valore, forte }: { nome: string; valore: string; forte?: boolean }) => (
  <div className="border-2 border-ink/15 bg-paper px-3 py-2 rounded-sm"><div className="text-xs uppercase tracking-wide text-muted-foreground">{nome}</div><div className={`tabular-nums ${forte ? "text-lg font-semibold" : "text-base"}`}>{valore}</div></div>
);

/**
 * Scheda del prodotto: una pagina con tutte le informazioni e l'elenco delle varianti, ognuna con la sua scheda.
 * Si legge soltanto: per cambiare qualcosa bisogna premere «Modifica».
 */
export const SchedaProdotto = ({ articolo, varianti, giacenze, fornitori, puoScrivere, varianteIniziale, pannelloVariante, onVariante, onChiudi, onSalvato, azioni }: {
  articolo: Articolo;
  varianti: Variante[];
  giacenze: Giacenze;
  /** i nomi dei fornitori: quello della scheda e quelli da cui è stato comprato */
  fornitori: string[];
  puoScrivere: boolean;
  varianteIniziale?: string | null;
  /** per i tessuti: bagni, pezze e tagli della variante aperta */
  pannelloVariante?: ReactNode;
  /** avvisa quale variante è aperta (vuoto = nessuna) */
  onVariante: (varianteId: string) => void;
  onChiudi: () => void;
  onSalvato: () => void;
  azioni: Azioni;
}) => {
  const [varianteId, setVarianteId] = useState<string | null>(varianteIniziale ?? null);
  const [modifica, setModifica] = useState(false);
  const [lavoro, setLavoro] = useState(false);
  const [nome, setNome] = useState(articolo.nome);
  const [note, setNote] = useState(articolo.note ?? "");
  const [peso, setPeso] = useState(virgola(articolo.peso_gm2));
  const [bozza, setBozza] = useState({ prezzo: "", taglio: "", costo: "", codiceFornitore: "", note: "" });
  const tessuto = articolo.categoria === "tessuto";
  const [verso, setVerso] = useState<AltezzaPezzo>(articolo.altezza_pezzo ?? "orizzontale");
  const [collegamenti, setCollegamenti] = useState<Collegamento[]>([]);
  const [figlio, setFiglio] = useState(articolo.figlio_maggiore || FIGLIO_PREDEFINITO);
  const [figliAperti, setFigliAperti] = useState<Set<string>>(new Set());
  const chiaveFiglio = articolo.figlio_maggiore || FIGLIO_PREDEFINITO;
  const gruppi = useMemo(() => gruppiVarianti(varianti, chiaveFiglio, etichettaAttributo), [varianti, chiaveFiglio]);
  const caratteristiche = descriviCaratteristiche(articolo.caratteristiche);

  const variante = varianteId ? varianti.find((v) => v.id === varianteId) ?? null : null;
  const r = useMemo(() => riepilogoProdotto(varianti, giacenze), [varianti, giacenze]);
  const tuttiPerId = useMemo(() => new Map(varianti.map((v) => [v.id, v])), [varianti]);

  useEffect(() => { let vivo = true; elencoCollegamenti().then((c) => { if (vivo) setCollegamenti(c.collegamenti); }); return () => { vivo = false; }; }, [articolo.id]);
  useEffect(() => { setNome(articolo.nome); setNote(articolo.note ?? ""); setPeso(virgola(articolo.peso_gm2)); setVerso(articolo.altezza_pezzo ?? "orizzontale"); setFiglio(articolo.figlio_maggiore || FIGLIO_PREDEFINITO); }, [articolo.id, articolo.nome, articolo.note, articolo.peso_gm2, articolo.altezza_pezzo, articolo.figlio_maggiore]);
  useEffect(() => {
    onVariante(variante?.id ?? "");
    setModifica(false);
    if (variante) setBozza({ prezzo: virgola(variante.prezzo_um), taglio: virgola(variante.prezzo_taglio_um), costo: variante.costo_um == null ? "" : String(variante.costo_um).replace(".", ","), codiceFornitore: variante.codice_fornitore ?? "", note: variante.note ?? "" });
  }, [variante?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onVariante(""), []); // eslint-disable-line react-hooks/exhaustive-deps

  const salvaProdotto = async () => {
    if (!nome.trim()) { toast({ title: "Il nome non può restare vuoto", variant: "destructive" }); return; }
    const pg = numeroOppureNull(peso);
    if (peso.trim() && (pg == null || pg <= 0)) { toast({ title: "Controlla il peso", description: "Grammi al metro quadro, un numero maggiore di zero.", variant: "destructive" }); return; }
    setLavoro(true);
    try {
      if ((pg ?? null) !== (articolo.peso_gm2 ?? null)) await aggiornaPesoArticolo(articolo.id, pg);
      if (tessuto && verso !== (articolo.altezza_pezzo ?? "orizzontale")) await aggiornaAltezzaPezzo(articolo.id, verso);
      if (figlio !== chiaveFiglio) await aggiornaFiglioMaggiore(articolo.id, figlio === FIGLIO_PREDEFINITO ? null : figlio);
      if (nome.trim() !== articolo.nome) await rinominaArticolo(articolo.id, nome.trim());
      if ((note.trim() || null) !== (articolo.note ?? null)) await aggiornaNoteArticolo(articolo.id, note.trim() || null);
      toast({ title: "Prodotto aggiornato" }); setModifica(false); onSalvato();
    } catch (e) { errore(e); } finally { setLavoro(false); }
  };
  const salvaVariante = async () => {
    if (!variante) return;
    const p = numeroOppureNull(bozza.prezzo); const c = numeroOppureNull(bozza.costo); const t = numeroOppureNull(bozza.taglio);
    if ((bozza.prezzo.trim() && p == null) || (bozza.taglio.trim() && t == null) || (bozza.costo.trim() && c == null)) { toast({ title: "Controlla i prezzi", description: "Devono essere numeri, zero o più.", variant: "destructive" }); return; }
    setLavoro(true);
    try {
      await aggiornaVariante(variante.id, { prezzo_um: p, ...(tessuto || variante.prezzo_taglio_um != null ? { prezzo_taglio_um: t } : {}), costo_um: c, codice_fornitore: bozza.codiceFornitore.trim() || null, note: bozza.note.trim() || null });
      toast({ title: "Variante aggiornata", description: variante.codice }); setModifica(false); onSalvato();
    } catch (e) { errore(e); } finally { setLavoro(false); }
  };

  const giac = (v: Variante) => giacenze[v.id] ?? { giacenza: 0, impegnato: 0, disponibile: 0 };
  const collegate = variante ? collegamenti.filter((c) => c.variante_id === variante.id || (c.tipo === "assoluto" && c.collegata_id === variante.id)) : [];
  const insieme = variante ? compagneAssolute(variante.id, collegamenti) : new Map<string, number>();

  return (
    <div className="space-y-4" data-scheda-prodotto>
      <div className="flex flex-wrap items-center gap-2">
        {variante
          ? <Button size="sm" variant="outline" data-esc onClick={() => setVarianteId(null)} title="Torna al prodotto (Esc)"><ArrowLeft className="mr-1 h-4 w-4" /> {articolo.nome}</Button>
          : <Button size="sm" variant="outline" data-esc onClick={onChiudi} title="Torna all'elenco (Esc)"><ArrowLeft className="mr-1 h-4 w-4" /> Elenco</Button>}
        <span className="font-mono text-xs text-muted-foreground">{variante ? variante.codice : articolo.codice}</span>
        <h2 className="font-display text-xl font-semibold">{articolo.nome}{variante && <span className="font-normal text-muted-foreground"> · {variante.ignifugo && <Flame className="mr-1 inline h-4 w-4 text-dept" aria-label="Ignifugo" />}{descriviVariante(variante, { senzaIgnifugo: true }) || "variante"}</span>}</h2>
        <span className="ml-auto flex items-center gap-2">
          {!variante && <Button size="sm" variant="outline" onClick={() => azioni.onStoria(articolo)} title="Da chi è stato comprato, a chi è stato venduto e quando">Storia</Button>}
          {puoScrivere && (modifica
            ? <>
                <Button size="sm" variant="ghost" disabled={lavoro} onClick={() => setModifica(false)}><X className="mr-1 h-4 w-4" /> Annulla</Button>
                <Button size="sm" data-f10 disabled={lavoro} onClick={variante ? salvaVariante : salvaProdotto}>{lavoro ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />} Salva</Button>
              </>
            : <Button size="sm" onClick={() => setModifica(true)}><Pencil className="mr-1 h-4 w-4" /> Modifica</Button>)}
        </span>
      </div>

      {!variante ? (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            <Numero nome="Giacenza" valore={`${fmtQta(r.giacenza)} ${articolo.um}`} forte />
            <Numero nome="Impegnato" valore={`${fmtQta(r.impegnato)} ${articolo.um}`} />
            <Numero nome="Disponibile" valore={`${fmtQta(r.disponibile)} ${articolo.um}`} forte />
            <Numero nome="Prezzo di acquisto" valore={intervalloPrezzi(r.costoMin, r.costoMax, eur)} />
            <Numero nome="Prezzo di vendita" valore={intervalloPrezzi(r.prezzoMin, r.prezzoMax, eur)} forte />
          </div>
          <div className="grid gap-x-6 border-2 border-ink/15 bg-paper px-4 py-2 rounded-sm md:grid-cols-2">
            <Dato nome="Nome">{modifica ? <Input value={nome} onChange={(e) => setNome(e.target.value)} autoFocus /> : articolo.nome}</Dato>
            <Dato nome="Categoria e unità">{CATEGORIA_LABEL[articolo.categoria]} · si vende a {articolo.um}</Dato>
            {(tessuto || articolo.peso_gm2 != null) && <Dato nome="Peso (g/m²)">{modifica ? <Input className="max-w-[160px] text-right" inputMode="decimal" value={peso} onChange={(e) => setPeso(e.target.value)} placeholder="es. 200" /> : articolo.peso_gm2 != null ? `${virgola(articolo.peso_gm2)} g/m²` : "non indicato"}</Dato>}
            {tessuto && <Dato nome="Altezza pezzo">{modifica ? (
              <span className="inline-flex gap-1" role="radiogroup" aria-label="Altezza pezzo"
                onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); const n: AltezzaPezzo = verso === "orizzontale" ? "verticale" : "orizzontale"; setVerso(n); (e.currentTarget.querySelector(`[data-verso="${n}"]`) as HTMLElement | null)?.focus(); } }}>
                {(["orizzontale", "verticale"] as const).map((x) => (
                  <button key={x} type="button" role="radio" aria-checked={verso === x} data-verso={x} tabIndex={verso === x ? 0 : -1} onClick={() => setVerso(x)}
                    className={`rounded-sm border-2 px-3 py-1 text-sm font-semibold ${verso === x ? "border-dept bg-dept text-white" : "border-ink/20 bg-muted text-muted-foreground"}`}>{ALTEZZA_PEZZO_LABEL[x]}</button>
                ))}
              </span>
            ) : ALTEZZA_PEZZO_LABEL[articolo.altezza_pezzo ?? "orizzontale"]}</Dato>}
            {(varianti.length > 1 || modifica) && <Dato nome="Figlio maggiore (raggruppa le varianti)">{modifica ? (
              <select className="h-10 w-full max-w-xs rounded-sm border border-input bg-background px-3 text-sm" aria-label="Figlio maggiore" value={figlio} onChange={(e) => setFiglio(e.target.value)}>
                {FIGLI_FISSI.map((f) => <option key={f.chiave} value={f.chiave}>{f.nome}</option>)}
                {attributiNoti().filter((x) => !x.conRuolo).map((x) => <option key={x.codice} value={x.codice}>{x.nome}</option>)}
              </select>
            ) : nomeFiglio(chiaveFiglio)}</Dato>}
            {caratteristiche.length > 0 && <Dato nome="Caratteristiche (non creano varianti)">{caratteristiche.join(" · ")}</Dato>}
            <Dato nome="Reparti">{articolo.reparti.length > 0 ? <span className="flex flex-wrap gap-1">{articolo.reparti.map((x) => <Badge key={x} variant="secondary">{REPARTO_LABEL[x] ?? x}</Badge>)}</span> : "nessun reparto"}</Dato>
            <Dato nome={fornitori.length > 1 ? `Fornitori (${fornitori.length})` : "Fornitore"}>{fornitori.length > 0 ? fornitori.join(", ") : "non indicato"}{articolo.usa_codice_fornitore && <span className="text-xs text-muted-foreground"> · sui documenti esce col codice del fornitore</span>}</Dato>
            <div className="md:col-span-2"><Dato nome="Note (consumo e classe per le vernici)">{modifica ? <Textarea rows={5} value={note} onChange={(e) => setNote(e.target.value)} /> : <span className="whitespace-pre-wrap">{articolo.note}</span>}</Dato></div>
          </div>
          {modifica && (
            <div className="flex flex-wrap items-center gap-2 border-2 border-dept bg-dept-soft/40 px-3 py-2 rounded-sm">
              <span className="text-sm font-semibold">Altre modifiche:</span>
              <Button size="sm" variant="outline" onClick={() => azioni.onFornitore(articolo)}>Fornitore</Button>
              <Button size="sm" variant="outline" onClick={() => azioni.onReparti(articolo)}>Reparti</Button>
              <Button size="sm" variant="outline" onClick={() => azioni.onCollegati(articolo)}><Link2 className="mr-1 h-4 w-4" /> Collegati</Button>
              <Button size="sm" variant="outline" onClick={() => azioni.onTutteLeVarianti(articolo)} title="Altezza, spessore, prezzo e costo su tutte le varianti insieme">Tutte le varianti</Button>
              <Button size="sm" variant="outline" onClick={() => azioni.onNuovaVariante(articolo)}><Plus className="mr-1 h-4 w-4" /> Variante</Button>
              <Button size="sm" variant="ghost" className="ml-auto" onClick={() => azioni.onArchivia("articolo", articolo.id, articolo.nome)}><Archive className="mr-1 h-4 w-4" /> Archivia il prodotto</Button>
            </div>
          )}
          <div className="border-2 border-ink/20 bg-paper rounded-sm overflow-x-auto" data-elenco-prodotti>
            <div className="border-b border-ink/10 px-4 py-2 font-display font-semibold">Varianti ({varianti.length})</div>
            {varianti.length === 0 ? <p className="px-4 py-3 text-sm text-muted-foreground">Nessuna variante.</p> : (
              <table className="w-full text-sm">
                <thead className="bg-muted text-left text-xs uppercase text-muted-foreground"><tr><th className="px-3 py-2">Codice</th><th className="px-2">Caratteristiche</th><th className="px-2">Cod. fornitore</th><th className="px-2 text-right">Acquisto</th><th className="px-2 text-right">Vendita</th><th className="px-2 text-right">Giacenza</th><th className="px-2 text-right">Impegnato</th><th className="px-3 text-right">Disponibile</th></tr></thead>
                <tbody>
                  {(() => {
                    const rigaVariante = (v: Variante, sotto: boolean) => (
                      <tr key={v.id} data-riga tabIndex={0} className="border-t border-ink/10 cursor-pointer hover:bg-dept-soft/40 focus:bg-dept-soft/70 focus:outline-none" title="Invio apre la scheda della variante"
                        onClick={() => setVarianteId(v.id)}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); setVarianteId(v.id); } else if (e.key === "ArrowDown") { e.preventDefault(); vai(e.currentTarget, 1); } else if (e.key === "ArrowUp") { e.preventDefault(); vai(e.currentTarget, -1); } else if (e.key === "ArrowLeft" && sotto) { e.preventDefault(); sali(e.currentTarget, "data-figlio"); } }}>
                        <td className={`px-3 py-1.5 font-mono text-xs whitespace-nowrap ${sotto ? "pl-8" : ""}`}>{v.codice}</td>
                        <td className="px-2"><span className="inline-flex items-center gap-1.5">{v.ignifugo && <Flame className="h-3.5 w-3.5 text-dept" aria-label="Ignifugo" />}{descriviVariante(v, { senzaIgnifugo: true, senza: sotto ? chiaveFiglio : null }) || "—"}</span></td>
                        <td className="px-2 font-mono text-xs">{v.codice_fornitore ?? "—"}</td>
                        <td className="px-2 text-right tabular-nums whitespace-nowrap">{v.costo_um == null ? "—" : eur(v.costo_um)}</td>
                        <td className="px-2 text-right tabular-nums whitespace-nowrap">{vendita(v)}</td>
                        <td className="px-2 text-right tabular-nums whitespace-nowrap">{fmtQta(giac(v).giacenza)} {articolo.um}</td>
                        <td className="px-2 text-right tabular-nums whitespace-nowrap text-muted-foreground">{giac(v).impegnato > 0 ? `${fmtQta(giac(v).impegnato)} ${articolo.um}` : "—"}</td>
                        <td className={`px-3 text-right tabular-nums whitespace-nowrap font-medium ${giac(v).disponibile < 0 ? "text-destructive" : ""}`}>{fmtQta(giac(v).disponibile)} {articolo.um}</td>
                      </tr>
                    );
                    if (gruppi.length === 0) return variantiInOrdine(varianti).map((v) => rigaVariante(v, false));
                    return gruppi.map((g) => {
                      const su = figliAperti.has(g.nome); const rg = riepilogoProdotto(g.varianti, giacenze);
                      const cambia = (apri?: boolean) => setFigliAperti((p) => { const n = new Set(p); if (apri ?? !n.has(g.nome)) n.add(g.nome); else n.delete(g.nome); return n; });
                      return (
                        <Fragment key={g.nome}>
                          <tr data-riga data-figlio tabIndex={0} aria-expanded={su} className="border-t border-ink/10 bg-muted/50 cursor-pointer hover:bg-dept-soft/40 focus:bg-dept-soft/70 focus:outline-none" title="Clic, Invio o →: mostra o chiude le sue varianti"
                            onClick={() => cambia()}
                            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); cambia(); } else if (e.key === "ArrowRight") { e.preventDefault(); cambia(true); } else if (e.key === "ArrowLeft") { e.preventDefault(); cambia(false); } else if (e.key === "ArrowDown") { e.preventDefault(); vai(e.currentTarget, 1); } else if (e.key === "ArrowUp") { e.preventDefault(); vai(e.currentTarget, -1); } }}>
                            <td className="px-3 py-1.5" colSpan={3}><ChevronRight className={`mr-1 inline h-4 w-4 transition-transform ${su ? "rotate-90" : ""}`} /><span className="font-semibold">{g.nome}</span><span className="ml-2 text-xs text-muted-foreground">{g.varianti.length} {g.varianti.length === 1 ? "variante" : "varianti"}</span></td>
                            <td className="px-2 text-right tabular-nums whitespace-nowrap">{intervalloPrezzi(rg.costoMin, rg.costoMax, eur)}</td>
                            <td className="px-2 text-right tabular-nums whitespace-nowrap">{intervalloPrezzi(rg.prezzoMin, rg.prezzoMax, eur)}</td>
                            <td className="px-2 text-right tabular-nums whitespace-nowrap">{fmtQta(rg.giacenza)} {articolo.um}</td>
                            <td className="px-2 text-right tabular-nums whitespace-nowrap text-muted-foreground">{rg.impegnato > 0 ? `${fmtQta(rg.impegnato)} ${articolo.um}` : "—"}</td>
                            <td className={`px-3 text-right tabular-nums whitespace-nowrap font-medium ${rg.disponibile < 0 ? "text-destructive" : ""}`}>{fmtQta(rg.disponibile)} {articolo.um}</td>
                          </tr>
                          {su && g.varianti.map((v) => rigaVariante(v, true))}
                        </Fragment>
                      );
                    });
                  })()}
                </tbody>
              </table>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            <Numero nome="Giacenza" valore={`${fmtQta(giac(variante).giacenza)} ${articolo.um}`} forte />
            <Numero nome="Impegnato" valore={`${fmtQta(giac(variante).impegnato)} ${articolo.um}`} />
            <Numero nome="Disponibile" valore={`${fmtQta(giac(variante).disponibile)} ${articolo.um}`} forte />
            <Numero nome="Prezzo di acquisto" valore={prezzo(variante.costo_um, articolo.um)} />
            <Numero nome={tessuto ? "Vendita a pezza · al taglio" : "Prezzo di vendita"} valore={variante.prezzo_taglio_um != null ? `${variante.prezzo_um == null ? "—" : eur(variante.prezzo_um)} · ${eur(variante.prezzo_taglio_um)}` : prezzo(variante.prezzo_um, articolo.um)} forte />
          </div>
          <div className="grid gap-x-6 border-2 border-ink/15 bg-paper px-4 py-2 rounded-sm md:grid-cols-2">
            <Dato nome="Codice">{<span className="font-mono">{variante.codice}</span>}</Dato>
            <Dato nome="Caratteristiche">{descriviVariante(variante, { senzaIgnifugo: true })}</Dato>
            <Dato nome="Prezzo di acquisto">{modifica ? <Input className="max-w-[160px] text-right" inputMode="decimal" value={bozza.costo} onChange={(e) => setBozza({ ...bozza, costo: e.target.value })} autoFocus /> : prezzo(variante.costo_um, articolo.um)}</Dato>
            <Dato nome={tessuto ? "Prezzo a pezza" : "Prezzo di vendita"}>{modifica ? <Input className="max-w-[160px] text-right" inputMode="decimal" value={bozza.prezzo} onChange={(e) => setBozza({ ...bozza, prezzo: e.target.value })} /> : prezzo(variante.prezzo_um, articolo.um)}</Dato>
            {(tessuto || variante.prezzo_taglio_um != null) && <Dato nome="Prezzo al taglio">{modifica ? <Input className="max-w-[160px] text-right" inputMode="decimal" value={bozza.taglio} onChange={(e) => setBozza({ ...bozza, taglio: e.target.value })} /> : prezzo(variante.prezzo_taglio_um, articolo.um)}</Dato>}
            <Dato nome="Codice del fornitore">{modifica ? <Input className="max-w-xs font-mono" value={bozza.codiceFornitore} onChange={(e) => setBozza({ ...bozza, codiceFornitore: e.target.value })} placeholder="quello scritto sui suoi DDT e fatture" /> : variante.codice_fornitore ? <span className="font-mono">{variante.codice_fornitore}</span> : "non indicato"}</Dato>
            <Dato nome="Fornitore">{fornitori.length > 0 ? fornitori.join(", ") : "non indicato"}</Dato>
            {variante.ignifugo && <Dato nome="Ignifugo">{variante.classe_reazione ? `Sì, ${variante.classe_reazione}` : "Sì"}{variante.certificato_rif ? ` · certificato ${variante.certificato_rif}` : ""}</Dato>}
            <div className="md:col-span-2"><Dato nome="Note">{modifica ? <Textarea rows={3} value={bozza.note} onChange={(e) => setBozza({ ...bozza, note: e.target.value })} /> : <span className="whitespace-pre-wrap">{variante.note}</span>}</Dato></div>
            <div className="md:col-span-2">
              <Dato nome="Prodotti collegati">
                {collegate.length === 0 && insieme.size === 0 ? "nessuno" : (
                  <ul className="space-y-0.5">
                    {[...insieme].map(([id, q]) => <li key={`a-${id}`}><b>Assoluto</b> · {tuttiPerId.get(id)?.codice ?? "altro prodotto"} {tuttiPerId.get(id) ? `· ${descriviVariante(tuttiPerId.get(id)!)}` : ""} · quantità {fmtQta(q)} <span className="text-xs text-muted-foreground">(stanno sempre insieme)</span></li>)}
                    {collegate.filter((c) => c.tipo === "relativo").map((c) => <li key={c.id}><b>Relativo</b> · {tuttiPerId.get(c.collegata_id)?.codice ?? "altro prodotto"} {tuttiPerId.get(c.collegata_id) ? `· ${descriviVariante(tuttiPerId.get(c.collegata_id)!)}` : ""} · quantità {fmtQta(c.quantita)} <span className="text-xs text-muted-foreground">(entra da solo, si può togliere)</span></li>)}
                  </ul>
                )}
              </Dato>
            </div>
          </div>
          {modifica && (
            <div className="flex flex-wrap items-center gap-2 border-2 border-dept bg-dept-soft/40 px-3 py-2 rounded-sm">
              <span className="text-sm font-semibold">Altre modifiche:</span>
              <Button size="sm" variant="outline" onClick={() => azioni.onCollegati(articolo)}><Link2 className="mr-1 h-4 w-4" /> Collegati</Button>
              <Button size="sm" variant="ghost" className="ml-auto" onClick={() => azioni.onArchivia("variante", variante.id, variante.codice)}><Archive className="mr-1 h-4 w-4" /> Archivia la variante</Button>
            </div>
          )}
          {pannelloVariante}
        </>
      )}
    </div>
  );
};
