import { useEffect, useState } from "react";
import { Archive, ArrowDown, ArrowDownAZ, ArrowUp, Loader2, Pencil, Plus, TriangleAlert, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { aggiornaAttributo, archiviaAttributo, archiviaValoreAttributo, creaAttributo, ordinaAttributo, ordinaValoreAttributo } from "@/lib/gestionale/api";
import {
  controllaAttributo, dipendeDa, pulisciUnita, RUOLO_LABEL, RUOLO_TIPO, TIPO_ATTRIBUTO_LABEL, valoriInOrdine,
  type Attributo, type AttributoBozza, type RuoloAttributo, type TipoAttributo, type ValoreAttributo,
} from "@/lib/gestionale/attributi";
import { CATEGORIA_LABEL, type Categoria } from "@/lib/gestionale/types";
import { NuovoValoreAttributo } from "./NuovoValoreAttributo";

const errore = (e: unknown) => toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
const CATEGORIE = Object.keys(CATEGORIA_LABEL) as Categoria[];
const perChi = (c: Categoria[]) => (c.length === 0 ? "tutti i prodotti" : c.map((x) => CATEGORIA_LABEL[x]).join(", "));
const VUOTO: AttributoBozza = { nome: "", tipo: "testo", unita_ammesse: [], categorie: [], dipende_da: null, dipende_valori: [], ruolo: null };
const selectCls = "h-10 w-full rounded-sm border border-input bg-background px-3 text-sm disabled:opacity-60";

/**
 * Magazzino › Attributi: tutto quello che distingue le varianti di un prodotto lo decide l'operatore.
 * A sinistra gli attributi; aprendone uno, a destra la sua scheda (nome, unità, da che cosa dipende) e i suoi valori registrati.
 * Niente si cancella: attributi e valori si archiviano.
 */
export const AttributiTab = ({ attributi, puoScrivere, onChanged }: { attributi: Attributo[] | null; puoScrivere: boolean; onChanged: () => void | Promise<void> }) => {
  const [apertoId, setApertoId] = useState<string | "nuovo" | null>(null);
  const [bozza, setBozza] = useState<AttributoBozza>(VUOTO);
  const [unitaTesto, setUnitaTesto] = useState("");
  const [occupato, setOccupato] = useState(false);
  const [ancheArchiviati, setAncheArchiviati] = useState(false);
  const [nuovoValore, setNuovoValore] = useState(false);
  const [valoreInModifica, setValoreInModifica] = useState<ValoreAttributo | null>(null);

  const aperto = attributi && apertoId && apertoId !== "nuovo" ? attributi.find((a) => a.id === apertoId) ?? null : null;
  useEffect(() => {
    if (apertoId === "nuovo") { setBozza(VUOTO); setUnitaTesto(""); }
    else if (aperto) { setBozza({ nome: aperto.nome, tipo: aperto.tipo, unita_ammesse: aperto.unita_ammesse, categorie: aperto.categorie, dipende_da: aperto.dipende_da, dipende_valori: aperto.dipende_valori, ruolo: aperto.ruolo }); setUnitaTesto(aperto.unita_ammesse.join(", ")); }
    setNuovoValore(false); setValoreInModifica(null);
    // si ricarica la scheda solo cambiando attributo, non a ogni salvataggio dei suoi valori
  }, [apertoId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (attributi === null) {
    return <p className="text-sm border-2 border-amber-600 bg-amber-50 text-amber-900 rounded-sm px-3 py-2 max-w-3xl"><TriangleAlert className="w-4 h-4 inline mr-1" /> Il modulo degli attributi non è ancora attivo sul server: serve applicare la modifica al database.</p>;
  }
  const completa = (): AttributoBozza => ({ ...bozza, unita_ammesse: pulisciUnita(unitaTesto.split(/[,;\n]/)) });
  const salva = async () => {
    const b = completa();
    const errori = controllaAttributo(b, attributi, aperto?.id);
    if (errori.length > 0) { toast({ title: "Attributo da correggere", description: errori.join(" "), variant: "destructive" }); return; }
    setOccupato(true);
    try {
      if (aperto) { await aggiornaAttributo(aperto.id, b); await onChanged(); toast({ title: "Attributo salvato" }); }
      else {
        const id = await creaAttributo(b, attributi.map((a) => a.codice), attributi.reduce((m, a) => Math.max(m, a.ordine), 0) + 1);
        await onChanged(); setApertoId(id); setNuovoValore(true);
        toast({ title: `Attributo «${b.nome.trim()}» creato`, description: "Ora registra i suoi valori qui sotto." });
      }
    } catch (e) { errore(e); } finally { setOccupato(false); }
  };
  const archivia = async (a: Attributo, si: boolean) => {
    try { await archiviaAttributo(a.id, si); await onChanged(); toast({ title: si ? `«${a.nome}» archiviato` : `«${a.nome}» ripristinato`, description: si ? "Non si propone più sui prodotti nuovi; i valori già scelti restano." : undefined }); } catch (e) { errore(e); }
  };
  const sposta = async (a: Attributo, passo: 1 | -1) => {
    const attivi = attributi.filter((x) => !x.archiviato_il);
    const i = attivi.indexOf(a); const altro = attivi[i + passo];
    if (!altro) return;
    try {
      // i numeri d'ordine si riscrivono in fila, così due attributi non restano mai con lo stesso
      const nuovi = [...attivi]; nuovi[i] = altro; nuovi[i + passo] = a;
      await Promise.all(nuovi.map((x, n) => (x.ordine === n + 1 ? null : ordinaAttributo(x.id, n + 1))));
      await onChanged();
    } catch (e) { errore(e); }
  };
  /** Tutti gli attributi in ordine alfabetico, in un colpo. */
  const ordinaAlfabetico = async () => {
    try {
      const attivi = attributi.filter((x) => !x.archiviato_il).sort((x, y) => x.nome.localeCompare(y.nome, "it"));
      await Promise.all(attivi.map((x, n) => (x.ordine === n + 1 ? null : ordinaAttributo(x.id, n + 1))));
      await onChanged(); toast({ title: "Attributi in ordine alfabetico" });
    } catch (e) { errore(e); }
  };
  /** Sposta un valore su o giù nell'elenco del suo attributo: da quel momento l'ordine è quello deciso a mano. */
  const spostaValore = async (a: Attributo, v: ValoreAttributo, passo: 1 | -1) => {
    const attivi = valoriInOrdine(a);
    const i = attivi.findIndex((x) => x.id === v.id); const altro = attivi[i + passo];
    if (i < 0 || !altro) return;
    try {
      const nuovi = [...attivi]; nuovi[i] = altro; nuovi[i + passo] = v;
      await Promise.all(nuovi.map((x, n) => (x.ordine === n + 1 ? null : ordinaValoreAttributo(x.id, n + 1))));
      await onChanged();
    } catch (e) { errore(e); }
  };
  /** Torna all'ordine naturale: alfabetico per i testi, dal più piccolo per i numeri. */
  const ordineNaturale = async (a: Attributo) => {
    try { await Promise.all(a.valori.map((x) => (x.ordine === 0 ? null : ordinaValoreAttributo(x.id, 0)))); await onChanged(); toast({ title: a.tipo === "testo" ? "Valori in ordine alfabetico" : "Valori dal più piccolo al più grande" }); } catch (e) { errore(e); }
  };
  const archiviaValore = async (v: ValoreAttributo, si: boolean) => {
    try { await archiviaValoreAttributo(v.id, si); await onChanged(); } catch (e) { errore(e); }
  };

  const mostrati = attributi.filter((a) => ancheArchiviati || !a.archiviato_il);
  const archiviati = attributi.filter((a) => a.archiviato_il).length;
  const padre = bozza.dipende_da ? attributi.find((a) => a.id === bozza.dipende_da) ?? null : null;
  const possibiliPadri = attributi.filter((a) => !a.archiviato_il && a.id !== aperto?.id && !(aperto && dipendeDa(attributi, a.id, aperto.id)));
  const ruoliAdatti = (Object.keys(RUOLO_LABEL) as RuoloAttributo[]).filter((r) => RUOLO_TIPO[r] === bozza.tipo);
  const nomeDi = (id: string | null) => attributi.find((a) => a.id === id)?.nome ?? "";

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground max-w-4xl">
        Gli attributi distinguono le varianti di un prodotto, e li decidi tu: nome, unità di misura, valori. Sul prodotto non si scrive a mano, si sceglie un valore registrato qui (o se ne registra uno al volo): così ogni valore ha sempre la stessa scritta.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {puoScrivere && <Button data-nuovo onClick={() => setApertoId("nuovo")}><Plus className="w-4 h-4 mr-1" /> Nuovo attributo</Button>}
        {puoScrivere && attributi.filter((x) => !x.archiviato_il).length > 1 && <Button variant="outline" onClick={ordinaAlfabetico}><ArrowDownAZ className="w-4 h-4 mr-1" /> Ordina dalla A alla Z</Button>}
        <span className="text-xs text-muted-foreground">L'ordine qui è quello in cui gli attributi compaiono sul prodotto: si cambia con le frecce.</span>
        {archiviati > 0 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={ancheArchiviati} onChange={(e) => setAncheArchiviati(e.target.checked)} /> Mostra anche i {archiviati} archiviati</label>}
      </div>

      <div className="grid xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-4 items-start">
        <div className="border-2 border-ink/20 rounded-sm bg-paper overflow-x-auto">
          <Table>
            <TableHeader><TableRow><TableHead>Attributo</TableHead><TableHead>Valori</TableHead><TableHead>Si apre</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {mostrati.map((a) => (
                <TableRow key={a.id} className={`${a.archiviato_il ? "opacity-60" : ""} ${a.id === apertoId ? "bg-dept-soft" : ""}`}>
                  <TableCell>
                    <button type="button" className="font-semibold text-left underline-offset-2 hover:underline" onClick={() => setApertoId(a.id)}>{a.nome}</button>
                    {a.archiviato_il && <Badge variant="outline" className="ml-2">archiviato</Badge>}
                    <div className="text-xs text-muted-foreground">{a.tipo === "testo" ? "testo" : `${a.tipo === "numero" ? "numero" : "due misure"} · ${a.unita_ammesse.join(", ")}`} · {perChi(a.categorie)}</div>
                  </TableCell>
                  <TableCell className="tabular-nums">{a.valori.filter((v) => !v.archiviato_il).length}</TableCell>
                  <TableCell className="text-xs">{a.dipende_da ? <>se <b>{nomeDi(a.dipende_da)}</b> è {a.dipende_valori.length === 0 ? "compilato" : a.dipende_valori.map((id) => attributi.find((x) => x.id === a.dipende_da)?.valori.find((v) => v.id === id)?.etichetta ?? "?").join(" o ")}</> : "sempre"}</TableCell>
                  <TableCell className="text-right whitespace-nowrap space-x-1 pl-0">
                    {puoScrivere && !a.archiviato_il && <Button size="icon" variant="outline" className="h-8 w-8" title="Più su nell'ordine" aria-label={`Sposta ${a.nome} più su`} onClick={() => sposta(a, -1)}><ArrowUp className="w-3.5 h-3.5" /></Button>}
                    {puoScrivere && !a.archiviato_il && <Button size="icon" variant="outline" className="h-8 w-8" title="Più giù nell'ordine" aria-label={`Sposta ${a.nome} più giù`} onClick={() => sposta(a, 1)}><ArrowDown className="w-3.5 h-3.5" /></Button>}
                    {!a.archiviato_il && <Button size="icon" variant="outline" className="h-8 w-8" title={`Apri ${a.nome}`} aria-label={`Apri ${a.nome}`} onClick={() => setApertoId(a.id)}><Pencil className="w-3.5 h-3.5" /></Button>}
                    {puoScrivere && (a.archiviato_il
                      ? <Button size="icon" variant="outline" className="h-8 w-8" title={`Ripristina ${a.nome}`} aria-label={`Ripristina ${a.nome}`} onClick={() => archivia(a, false)}><Undo2 className="w-3.5 h-3.5" /></Button>
                      : <Button size="icon" variant="outline" className="h-8 w-8" title={`Archivia ${a.nome}`} aria-label={`Archivia ${a.nome}`} onClick={() => archivia(a, true)}><Archive className="w-3.5 h-3.5" /></Button>)}
                  </TableCell>
                </TableRow>
              ))}
              {mostrati.length === 0 && <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground py-6">Nessun attributo. Comincia da «Nuovo attributo»: per esempio Colore, Formato, Altezza.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </div>

        {apertoId && (apertoId === "nuovo" || aperto) && (
          <div className="border-2 border-dept rounded-sm bg-paper p-4 space-y-4">
            <h2 className="font-display text-lg font-semibold text-dept">{aperto ? `Attributo «${aperto.nome}»` : "Nuovo attributo"}</h2>
            <fieldset disabled={!puoScrivere} className="space-y-3">
              <div className="grid md:grid-cols-2 gap-3">
                <div><Label htmlFor="att-nome">Nome</Label><Input id="att-nome" autoFocus={apertoId === "nuovo"} value={bozza.nome} onChange={(e) => setBozza((p) => ({ ...p, nome: e.target.value }))} placeholder="es. Colore, Formato, Altezza" /></div>
                <div>
                  <Label htmlFor="att-tipo">Che cosa contiene</Label>
                  <select id="att-tipo" className={selectCls} disabled={!!aperto} value={bozza.tipo} onChange={(e) => setBozza((p) => ({ ...p, tipo: e.target.value as TipoAttributo, ruolo: null }))}>
                    {(Object.keys(TIPO_ATTRIBUTO_LABEL) as TipoAttributo[]).map((t) => <option key={t} value={t}>{TIPO_ATTRIBUTO_LABEL[t]}</option>)}
                  </select>
                </div>
              </div>
              {bozza.tipo !== "testo" && (
                <div>
                  <Label htmlFor="att-unita">Unità di misura ammesse, separate da virgola (la prima è quella proposta)</Label>
                  <Input id="att-unita" value={unitaTesto} onChange={(e) => setUnitaTesto(e.target.value)} placeholder="Cm, Mt" />
                  <p className="text-xs text-muted-foreground mt-1">Si scrivono sempre come le scrivi qui, dopo il numero: «520 Cm». Cambiarle non tocca i valori già registrati.</p>
                </div>
              )}
              <div className="grid md:grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="att-padre">Si apre solo se un altro attributo…</Label>
                  <select id="att-padre" className={selectCls} value={bozza.dipende_da ?? ""} onChange={(e) => setBozza((p) => ({ ...p, dipende_da: e.target.value || null, dipende_valori: [] }))}>
                    <option value="">no: si mostra sempre</option>
                    {possibiliPadri.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
                  </select>
                </div>
                {padre && (
                  <fieldset>
                    <legend className="text-sm font-medium">…ha uno di questi valori</legend>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2">
                      {valoriInOrdine(padre).map((v) => (
                        <label key={v.id} className="flex items-center gap-1.5 text-sm">
                          <input type="checkbox" checked={bozza.dipende_valori.includes(v.id)} onChange={(e) => setBozza((p) => ({ ...p, dipende_valori: e.target.checked ? [...p.dipende_valori, v.id] : p.dipende_valori.filter((x) => x !== v.id) }))} /> {v.etichetta}
                        </label>
                      ))}
                      {valoriInOrdine(padre).length === 0 && <span className="text-xs text-amber-800">«{padre.nome}» non ha ancora valori: registrali prima.</span>}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">Nessuna spunta = con un valore qualsiasi.</p>
                  </fieldset>
                )}
              </div>
              <fieldset>
                <legend className="text-sm font-medium">Su quali prodotti si propone</legend>
                <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1">
                  {CATEGORIE.map((c) => (
                    <label key={c} className="flex items-center gap-1.5 text-sm">
                      <input type="checkbox" checked={bozza.categorie.includes(c)} onChange={(e) => setBozza((p) => ({ ...p, categorie: e.target.checked ? [...p.categorie, c] : p.categorie.filter((x) => x !== c) }))} /> {CATEGORIA_LABEL[c]}
                    </label>
                  ))}
                  <span className="text-xs text-muted-foreground self-center">nessuna spunta = su tutti</span>
                </div>
              </fieldset>
              <div className="max-w-md">
                <Label htmlFor="att-ruolo">Per il programma questo attributo è… (facoltativo)</Label>
                <select id="att-ruolo" className={selectCls} value={bozza.ruolo ?? ""} onChange={(e) => setBozza((p) => ({ ...p, ruolo: (e.target.value || null) as RuoloAttributo | null }))}>
                  <option value="">niente di particolare</option>
                  {ruoliAdatti.map((r) => <option key={r} value={r}>{RUOLO_LABEL[r]}</option>)}
                </select>
                <p className="text-xs text-muted-foreground mt-1">Serve ai calcoli che usano quella misura (teli, pavimentazioni, etichette). Se non lo indichi l'attributo funziona lo stesso, ma quei calcoli non lo leggono.</p>
              </div>
              {puoScrivere && (
                <div className="flex gap-2">
                  <Button data-f10 disabled={occupato} onClick={salva}>{occupato && <Loader2 className="w-4 h-4 mr-1 animate-spin" />} {aperto ? "Salva l'attributo" : "Crea l'attributo"}</Button>
                  <Button variant="outline" data-esc onClick={() => setApertoId(null)}>Chiudi</Button>
                </div>
              )}
            </fieldset>

            {aperto && (
              <div className="border-t-2 border-dept pt-3 space-y-2">
                <div className="flex flex-wrap items-center gap-3">
                  <h3 className="font-semibold">Valori registrati di «{aperto.nome}»</h3>
                  {puoScrivere && !nuovoValore && <Button size="sm" onClick={() => { setValoreInModifica(null); setNuovoValore(true); }}><Plus className="w-4 h-4 mr-1" /> Nuovo valore</Button>}
                  {puoScrivere && aperto.valori.length > 1 && <Button size="sm" variant="outline" onClick={() => ordineNaturale(aperto)}><ArrowDownAZ className="w-4 h-4 mr-1" /> {aperto.tipo === "testo" ? "Ordina dalla A alla Z" : "Ordina dal più piccolo"}</Button>}
                </div>
                {nuovoValore && <NuovoValoreAttributo key={`n-${aperto.valori.length}`} attributo={aperto} onAnnulla={() => setNuovoValore(false)} onFatto={async (v) => { await onChanged(); toast({ title: `Registrato «${v.etichetta}»` }); }} />}
                {valoreInModifica && <NuovoValoreAttributo key={valoreInModifica.id} attributo={aperto} esistente={valoreInModifica} onAnnulla={() => setValoreInModifica(null)} onFatto={async () => { await onChanged(); setValoreInModifica(null); toast({ title: "Valore corretto", description: "Le varianti che lo usano mostrano già la scritta nuova." }); }} />}
                <div className="border border-ink/20 rounded-sm overflow-x-auto max-h-[26rem] overflow-y-auto">
                  <Table>
                    <TableBody>
                      {valoriInOrdine(aperto, true).map((v) => (
                        <TableRow key={v.id} className={v.archiviato_il ? "opacity-60" : ""}>
                          <TableCell className="font-mono font-semibold">{v.etichetta}{v.archiviato_il && <Badge variant="outline" className="ml-2 font-sans font-normal">archiviato</Badge>}</TableCell>
                          <TableCell className="text-right whitespace-nowrap space-x-1">
                            {puoScrivere && !v.archiviato_il && <Button size="icon" variant="outline" className="h-8 w-8" title="Più su nell'elenco" aria-label={`Sposta ${v.etichetta} più su`} onClick={() => spostaValore(aperto, v, -1)}><ArrowUp className="w-3.5 h-3.5" /></Button>}
                            {puoScrivere && !v.archiviato_il && <Button size="icon" variant="outline" className="h-8 w-8" title="Più giù nell'elenco" aria-label={`Sposta ${v.etichetta} più giù`} onClick={() => spostaValore(aperto, v, 1)}><ArrowDown className="w-3.5 h-3.5" /></Button>}
                            {puoScrivere && !v.archiviato_il && <Button size="sm" variant="outline" onClick={() => { setNuovoValore(false); setValoreInModifica(v); }}><Pencil className="w-3.5 h-3.5 mr-1" /> Correggi</Button>}
                            {puoScrivere && (v.archiviato_il
                              ? <Button size="sm" variant="outline" onClick={() => archiviaValore(v, false)}><Undo2 className="w-3.5 h-3.5 mr-1" /> Ripristina</Button>
                              : <Button size="sm" variant="outline" onClick={() => archiviaValore(v, true)}><Archive className="w-3.5 h-3.5 mr-1" /> Archivia</Button>)}
                          </TableCell>
                        </TableRow>
                      ))}
                      {aperto.valori.length === 0 && <TableRow><TableCell className="text-center text-muted-foreground py-4">Ancora nessun valore: registra il primo.</TableCell></TableRow>}
                    </TableBody>
                  </Table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
