import { archiviaInArrivo, chiudiRicevuta, registraFatturaRicevuta, ricevuteDaControllare, scaricaRicevuteSdi, type RicevutaDaControllare } from "@/lib/gestionale/sdi";
import { Wand2 } from "lucide-react";
import { abbinaRighe, codiciPerLinea, righeDdtDaFattura } from "@/lib/gestionale/abbina-fornitore";
import { elencoArticoli, elencoVarianti } from "@/lib/gestionale/api";
import { creaDocumento, elencoAliquote, salvaBozza } from "@/lib/gestionale/documenti";
import { esitoFatturaRicevuta } from "@/lib/gestionale/sdi";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, FileUp, Loader2, Search, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { eur } from "@/lib/format";
import { leggiAzienda } from "@/lib/gestionale/azienda";
import type { Anagrafica } from "@/lib/gestionale/documenti";
import { PartiteMexal } from "./PartiteMexal";
import { PrimaNotaMexal } from "./PrimaNotaMexal";
import {
  conteggiArchivio, elencoArchivio, importaFatture, mappaAnagrafiche, leggiFatturaStorica, leggiFile, MODALITA_PAGAMENTO_FE, riepilogoLettura, spacchetta, TIPO_DOCUMENTO_FE,
  type FiltroArchivio, type Lettura, type VoceArchivio,
} from "@/lib/gestionale/archivio-fatture";

const errore = (e: unknown) => toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
const dataIt = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");
const n = (v: number | null | undefined, decimali = 2) => (v == null ? "" : v.toLocaleString("it-IT", { minimumFractionDigits: decimali, maximumFractionDigits: Math.max(decimali, 4) }));
const TUTTI = "tutti";

/** Contabilità > Archivio fatture: le fatture degli anni precedenti, importate dai file XML. */
export const ArchivioFattureTab = ({ anagrafiche, puoScrivere, onApriDocumento }: { anagrafiche: Anagrafica[]; puoScrivere: boolean; onApriDocumento?: (id: string) => void }) => {
  const [filtro, setFiltro] = useState<FiltroArchivio>({ direzione: "tutte", anno: null, cerca: "" });
  const [elenco, setElenco] = useState<{ disponibile: boolean; voci: VoceArchivio[]; totale: number } | null>(null);
  const [conteggi, setConteggi] = useState<Awaited<ReturnType<typeof conteggiArchivio>>>([]);
  const [lettura, setLettura] = useState<Lettura | null>(null);
  const [lavoro, setLavoro] = useState<string | null>(null);
  const [dalSdi, setDalSdi] = useState(() => { const d = new Date(Date.now() - 30 * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; });
  const [dettaglio, setDettaglio] = useState<Awaited<ReturnType<typeof leggiFatturaStorica>> | null>(null);
  const scegli = useRef<HTMLInputElement>(null);
  const [daControllare, setDaControllare] = useState<RicevutaDaControllare[] | null>(null);
  const [daSdi, setDaSdi] = useState(false);
  const caricaDaControllare = useCallback(() => ricevuteDaControllare().then(setDaControllare).catch(() => setDaControllare(null)), []);
  useEffect(() => { void caricaDaControllare(); }, [caricaDaControllare]);
  /** «Registra comunque»: per le fatture con ritenuta o con un totale che non torna, dopo averle guardate. */
  const registraComunque = async (r: RicevutaDaControllare) => {
    setLavoro("Registro la fattura…");
    try {
      const e = await registraFatturaRicevuta(r.storica_id, null, true);
      if (e.esito === "registrata") toast({ title: "Fattura fornitore registrata", description: e.avviso ?? "Con le scadenze nello Scadenzario e in Contabilità." });
      else toast({ title: "Non registrata", description: e.motivo ?? "Va registrata a mano.", variant: "destructive" });
      await caricaDaControllare();
    } catch (e) { errore(e); } finally { setLavoro(null); }
  };
  const segnaFatta = async (r: RicevutaDaControllare) => {
    try { await chiudiRicevuta(r.storica_id); await caricaDaControllare(); } catch (e) { errore(e); }
  };

  const carica = useCallback(async () => {
    try { setElenco(await elencoArchivio(filtro)); } catch (e) { errore(e); }
  }, [filtro]);
  useEffect(() => { const t = setTimeout(() => void carica(), 250); return () => clearTimeout(t); }, [carica]);
  const caricaConteggi = useCallback(() => conteggiArchivio().then(setConteggi).catch(errore), []);
  useEffect(() => { void caricaConteggi(); }, [caricaConteggi]);

  const anni = useMemo(() => [...new Set(conteggi.map((c) => c.anno))].sort((a, b) => b - a), [conteggi]);
  const perAnno = useMemo(() => anni.map((anno) => ({
    anno, emesse: conteggi.find((c) => c.anno === anno && c.direzione === "emessa"), ricevute: conteggi.find((c) => c.anno === anno && c.direzione === "ricevuta"),
  })), [anni, conteggi]);

  /** Legge i file scelti (zip, xml, p7m) e mostra cosa contengono prima di salvare. */
  const leggi = async (scelti: FileList | null) => {
    if (!scelti || scelti.length === 0) return;
    setLavoro("Leggo i file…");
    try {
      const azienda = await leggiAzienda();
      if (!azienda.partita_iva.trim()) throw new Error("Compila prima la partita IVA in Impostazioni › Dati azienda: serve a distinguere le fatture emesse da quelle ricevute.");
      const grezzi = await Promise.all(Array.from(scelti).map(async (f) => ({ nome: f.name, byte: new Uint8Array(await f.arrayBuffer()) })));
      const file = await spacchetta(grezzi);
      if (file.length === 0) throw new Error("Nei file scelti non ci sono fatture: servono file .xml, .p7m oppure gli zip che li contengono.");
      setDaSdi(false); setLettura(leggiFile(file, azienda));
    } catch (e) { errore(e); } finally { setLavoro(null); if (scegli.current) scegli.current.value = ""; }
  };

  /** Scarica dallo SDI le fatture dei fornitori arrivate dallo SDI dalla data scelta (solo quelle non ancora in archivio) e le mostra prima di salvare. */
  const scaricaDaSdi = async () => {
    setLavoro("Chiedo l'elenco allo SDI…");
    try {
      const azienda = await leggiAzienda();
      if (!azienda.partita_iva.trim()) throw new Error("Compila prima la partita IVA in Impostazioni › Dati azienda.");
      const r = await scaricaRicevuteSdi(azienda.partita_iva, dalSdi, setLavoro);
      const dove = r.ambiente === "prova" ? " (ambiente di prova)" : "";
      if (r.trovate === 0) { toast({ title: "Nessuna fattura ricevuta", description: `Dal ${dalSdi.split("-").reverse().join("/")} non risulta arrivato niente${dove}.` }); return; }
      if (r.file.length === 0 && r.falliti === 0) { toast({ title: "Archivio già aggiornato", description: `Le ${r.trovate} fatture arrivate sono già in archivio${dove}.` }); return; }
      if (r.falliti > 0) toast({ title: `${r.falliti} fatture non scaricate`, description: "Riprova tra qualche minuto.", variant: "destructive" });
      if (r.rimaste > 0) toast({ title: `Ne restano altre ${r.rimaste}`, description: "Salva queste e premi di nuovo «Scarica dallo SDI»." });
      const file = await spacchetta(r.file);
      if (file.length > 0) { setDaSdi(true); setLettura(leggiFile(file, azienda)); }
    } catch (e) { errore(e); } finally { setLavoro(null); }
  };

  const importa = async () => {
    if (!lettura) return;
    const mappa = mappaAnagrafiche(anagrafiche);
    setLavoro("Salvo le fatture…");
    try {
      const esito = await importaFatture(lettura.fatture, mappa, (fatte, totale) => setLavoro(`Salvo le fatture… ${fatte} di ${totale}`));
      toast({ title: `${esito.importate} fatture importate`, description: esito.giaPresenti > 0 ? `${esito.giaPresenti} erano già in archivio e non sono state toccate.` : "Controlla i totali per anno con quelli di Mexal." });
      setLettura(null);
      // quelle scaricate dallo SDI diventano fatture fornitori con le scadenze, come quelle che arrivano da sole
      if (daSdi) {
        setDaSdi(false);
        try {
          const r = await archiviaInArrivo(await leggiAzienda(), anagrafiche);
          if (r && r.registrate > 0) toast({ title: `${r.registrate} ${r.registrate === 1 ? "fattura fornitore registrata" : "fatture fornitori registrate"}`, description: "Con le scadenze nello Scadenzario e in Contabilità." });
          if (r && r.daControllare > 0) toast({ title: `${r.daControllare} da controllare`, description: "Sono nel riquadro «Da controllare» qui sopra.", variant: "destructive" });
        } catch { /* restano in arrivo: si riprova alla prossima apertura */ }
      }
      await Promise.all([carica(), caricaConteggi(), caricaDaControllare()]);
    } catch (e) { errore(e); } finally { setLavoro(null); }
  };

  /**
   * Dalla fattura ricevuta al DDT in entrata, in bozza: le righe si abbinano ai nostri articoli dal codice del fornitore
   * (o dal nostro, se il fornitore lo scrive); quelle non abbinate restano righe libere da completare. Non conferma niente.
   */
  const creaDdt = async () => {
    const d = dettaglio;
    if (!d || !onApriDocumento) return;
    const soloCifre = (t: string | null | undefined) => (t ?? "").toUpperCase().replace(/^IT/, "").replace(/[^0-9A-Z]/g, "");
    const fornitore = anagrafiche.find((a) => a.id === d.anagrafica_id)
      ?? anagrafiche.find((a) => !a.archiviato_il && soloCifre(d.controparte_piva) !== "" && soloCifre(a.partita_iva) === soloCifre(d.controparte_piva));
    if (!fornitore) { toast({ title: "Manca la scheda del fornitore", description: `Crea prima «${d.controparte}» in Documenti › Clienti e fornitori, poi riprova.`, variant: "destructive" }); return; }
    setLavoro("Preparo il DDT in entrata…");
    try {
      const stato = await esitoFatturaRicevuta(d.id);
      if (stato?.esito === "registrata") { toast({ title: "Questa fattura è già registrata", description: "Un DDT creato adesso resterebbe senza fattura. Se la merce va caricata a magazzino, annulla prima la fattura fornitore e poi associala al DDT.", variant: "destructive", duration: 15000 }); return; }
      const [articoli, varianti, aliquote] = await Promise.all([elencoArticoli(), elencoVarianti(), elencoAliquote()]);
      const abbinate = abbinaRighe(d.dati.righe, codiciPerLinea(d.xml ?? ""), varianti, articoli, fornitore.id);
      if (abbinate.length === 0) { toast({ title: "La fattura non ha righe", variant: "destructive" }); return; }
      const id = await creaDocumento("bolla_carico", { oggetto: `Da fattura n. ${d.numero} del ${dataIt(d.data)}`.slice(0, 200) });
      await salvaBozza(id, { anagrafica_id: fornitore.id }, righeDdtDaFattura(abbinate, articoli, aliquote), []);
      const ok = abbinate.filter((x) => x.variante).length; const dubbie = abbinate.filter((x) => x.dubbio).length;
      toast({ title: `DDT in entrata preparato: ${ok} ${ok === 1 ? "riga abbinata" : "righe abbinate"} su ${abbinate.length}`, description: `${ok < abbinate.length ? "Le altre sono righe libere col codice del fornitore: scegli l'articolo a mano. " : ""}${dubbie > 0 ? `${dubbie} hanno un codice usato da più articoli. ` : ""}È una bozza: scrivi il numero del DDT del fornitore, controlla e conferma.`, duration: 15000 });
      setDettaglio(null); onApriDocumento(id);
    } catch (e) { errore(e); } finally { setLavoro(null); }
  };
  const apri = async (id: string) => { try { setDettaglio(await leggiFatturaStorica(id)); } catch (e) { errore(e); } };
  const scaricaXml = () => {
    if (!dettaglio?.xml) return;
    const url = URL.createObjectURL(new Blob([dettaglio.xml], { type: "application/xml" }));
    const a = document.createElement("a"); a.href = url; a.download = (dettaglio.nome_file ?? "fattura.xml").replace(/\.p7m$/i, ""); a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  if (!elenco) return <div className="grid place-items-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;
  const riepilogo = lettura ? riepilogoLettura(lettura.fatture) : [];

  return (
    <div className="space-y-4">
      {!elenco.disponibile && (
        <p className="text-sm border-2 border-amber-600 bg-amber-50 text-amber-900 rounded-sm px-3 py-2"><TriangleAlert className="w-4 h-4 inline mr-1" /> L'archivio delle fatture non è ancora attivo sul server: puoi già leggere i file per vedere cosa contengono, ma non salvarli.</p>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-sm text-muted-foreground max-w-3xl">
          Le fatture emesse e ricevute degli anni passati, lette dai file XML delle fatture elettroniche (anche firmati .p7m, anche dentro uno zip).
          Sono storico: restano com'erano nel file, non prendono numeri nuovi, non muovono il magazzino e non creano scadenze. La stessa fattura non entra due volte.
        </p>
        {puoScrivere && (
          <>
            <input ref={scegli} type="file" multiple accept=".zip,.xml,.p7m" className="hidden" onChange={(e) => leggi(e.target.files)} />
            <Button data-nuovo disabled={lavoro !== null} onClick={() => scegli.current?.click()}>{lavoro ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <FileUp className="w-4 h-4 mr-1" />} {lavoro ?? "Importa file delle fatture"}</Button>
            <span className="inline-flex items-end gap-2">
              <span><Label>Ricevute dallo SDI dal</Label><Input type="date" className="w-40" value={dalSdi} onChange={(e) => setDalSdi(e.target.value)} /></span>
              <Button variant="outline" disabled={lavoro !== null || !dalSdi} onClick={scaricaDaSdi}><Download className="w-4 h-4 mr-1" /> Scarica dallo SDI</Button>
            </span>
          </>
        )}
      </div>

      {daControllare && daControllare.length > 0 && (
        <section aria-label="Fatture dei fornitori da controllare" className="border-2 border-amber-600 bg-amber-50/60 rounded-sm p-3 space-y-2 max-w-5xl">
          <p className="text-sm font-semibold text-amber-900"><TriangleAlert className="w-4 h-4 inline mr-1" /> Fatture dei fornitori da controllare ({daControllare.length})</p>
          <p className="text-xs text-muted-foreground">Quelle con «Da registrare» non sono diventate fatture fornitori da sole: non hanno scadenze. Quelle con «Registrata» ci sono, ma c'è qualcosa da guardare nello Scadenzario.</p>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>Data</TableHead><TableHead>Numero</TableHead><TableHead>Fornitore</TableHead><TableHead className="text-right">Totale</TableHead><TableHead>Stato</TableHead><TableHead>Perché</TableHead><TableHead /></TableRow></TableHeader>
              <TableBody>
                {daControllare.map((r) => (
                  <TableRow key={r.storica_id}>
                    <TableCell className="tabular-nums whitespace-nowrap">{dataIt(r.data)}</TableCell>
                    <TableCell className="font-semibold">{r.numero}</TableCell>
                    <TableCell>{r.controparte}</TableCell>
                    <TableCell className="text-right tabular-nums whitespace-nowrap">{eur(r.totale)}</TableCell>
                    <TableCell><Badge variant="outline" className={r.esito === "registrata" ? "border-emerald-700 text-emerald-800" : "border-amber-700 text-amber-900"}>{r.esito === "registrata" ? "Registrata" : "Da registrare"}</Badge></TableCell>
                    <TableCell className="text-xs max-w-md">{r.esito === "registrata" ? r.avviso : r.motivo}</TableCell>
                    <TableCell className="whitespace-nowrap text-right space-x-1">
                      <Button size="sm" variant="outline" onClick={() => apri(r.storica_id)}>Apri</Button>
                      {puoScrivere && r.esito === "da_controllare" && <Button size="sm" variant="outline" disabled={lavoro !== null} onClick={() => registraComunque(r)} title="Registra la fattura col totale ricalcolato dal riepilogo IVA, dopo averla controllata">Registra comunque</Button>}
                      {puoScrivere && r.esito === "da_controllare" && <Button size="sm" variant="outline" onClick={() => segnaFatta(r)} title="L'ho registrata a mano: toglila da questo elenco">Fatta a mano</Button>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
      )}
      {perAnno.length > 0 && (
        <div className="border-2 border-ink/20 rounded-sm bg-paper overflow-x-auto max-w-3xl">
          <Table>
            <TableHeader><TableRow><TableHead>Anno</TableHead><TableHead className="text-right">Emesse</TableHead><TableHead className="text-right">Totale emesse</TableHead><TableHead className="text-right">Ricevute</TableHead><TableHead className="text-right">Totale ricevute</TableHead></TableRow></TableHeader>
            <TableBody>
              {perAnno.map((a) => (
                <TableRow key={a.anno}>
                  <TableCell className="font-semibold tabular-nums">{a.anno}</TableCell>
                  <TableCell className="text-right tabular-nums">{a.emesse?.numero ?? 0}</TableCell><TableCell className="text-right tabular-nums">{eur(a.emesse?.totale ?? 0)}</TableCell>
                  <TableCell className="text-right tabular-nums">{a.ricevute?.numero ?? 0}</TableCell><TableCell className="text-right tabular-nums">{eur(a.ricevute?.totale ?? 0)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="text-xs text-muted-foreground px-3 py-2">Totali IVA compresa, con le note di credito in diminuzione: sono i numeri da confrontare con i registri di Mexal, anno per anno.</p>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <Select value={filtro.direzione} onValueChange={(v) => setFiltro({ ...filtro, direzione: v as FiltroArchivio["direzione"] })}>
          <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="tutte">Emesse e ricevute</SelectItem><SelectItem value="emessa">Solo emesse</SelectItem><SelectItem value="ricevuta">Solo ricevute</SelectItem></SelectContent>
        </Select>
        <Select value={filtro.anno ? String(filtro.anno) : TUTTI} onValueChange={(v) => setFiltro({ ...filtro, anno: v === TUTTI ? null : Number(v) })}>
          <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={TUTTI}>Tutti gli anni</SelectItem>{anni.map((a) => <SelectItem key={a} value={String(a)}>{a}</SelectItem>)}</SelectContent>
        </Select>
        <div className="relative grow max-w-md">
          <Search className="w-4 h-4 absolute left-2 top-2.5 text-muted-foreground" />
          <Input data-cerca className="pl-8" placeholder="Cerca per cliente, fornitore, numero o partita IVA" value={filtro.cerca} onChange={(e) => setFiltro({ ...filtro, cerca: e.target.value })} />
        </div>
        <span className="text-sm text-muted-foreground">{elenco.totale} fatture{elenco.totale > elenco.voci.length ? `, mostro le ${elenco.voci.length} più recenti` : ""}</span>
      </div>

      <div className="border-2 border-ink/20 rounded-sm bg-paper overflow-x-auto">
        <Table>
          <TableHeader><TableRow><TableHead>Data</TableHead><TableHead /><TableHead>Numero</TableHead><TableHead>Cliente / fornitore</TableHead><TableHead className="text-right">Imponibile</TableHead><TableHead className="text-right">IVA</TableHead><TableHead className="text-right">Totale</TableHead></TableRow></TableHeader>
          <TableBody>
            {elenco.voci.length === 0 && <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-8">{elenco.totale === 0 && !filtro.cerca && !filtro.anno && filtro.direzione === "tutte" ? "L'archivio è vuoto: importa i file delle fatture." : "Nessuna fattura con questi filtri."}</TableCell></TableRow>}
            {elenco.voci.map((v) => (
              <TableRow key={v.id} data-riga tabIndex={0} className="cursor-pointer" onClick={() => apri(v.id)} onKeyDown={(e) => { if (e.key === "Enter") void apri(v.id); }}>
                <TableCell className="tabular-nums whitespace-nowrap">{dataIt(v.data)}</TableCell>
                <TableCell className="whitespace-nowrap">
                  <Badge variant="outline" className={v.direzione === "emessa" ? "border-emerald-700 text-emerald-800" : "border-sky-700 text-sky-800"}>{v.direzione === "emessa" ? "Emessa" : "Ricevuta"}</Badge>
                  {v.tipo_documento !== "TD01" && <span className="ml-1 text-xs text-muted-foreground">{TIPO_DOCUMENTO_FE[v.tipo_documento] ?? v.tipo_documento}</span>}
                </TableCell>
                <TableCell className="font-mono">{v.numero}</TableCell>
                <TableCell>{v.controparte}{!v.anagrafica_id && <span className="ml-1 text-xs text-muted-foreground" title="Non c'è una scheda con questa partita IVA tra clienti e fornitori">(senza scheda)</span>}</TableCell>
                <TableCell className="text-right tabular-nums">{eur((v.nota_credito ? -1 : 1) * v.imponibile)}</TableCell>
                <TableCell className="text-right tabular-nums">{eur((v.nota_credito ? -1 : 1) * v.imposta)}</TableCell>
                <TableCell className="text-right tabular-nums font-semibold">{eur((v.nota_credito ? -1 : 1) * v.totale)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <PartiteMexal anagrafiche={anagrafiche} puoScrivere={puoScrivere} />
      <PrimaNotaMexal puoScrivere={puoScrivere} />

      {/* Cosa c'è nei file scelti, prima di salvare */}
      <Dialog open={lettura !== null} onOpenChange={(o) => { if (!o && !lavoro) setLettura(null); }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Fatture trovate nei file</DialogTitle></DialogHeader>
          {lettura && (
            <div className="space-y-3 text-sm">
              {lettura.fatture.length === 0 ? <p>Nessuna fattura da importare nei file scelti.</p> : (
                <Table>
                  <TableHeader><TableRow><TableHead>Anno</TableHead><TableHead className="text-right">Emesse</TableHead><TableHead className="text-right">Totale</TableHead><TableHead className="text-right">Ricevute</TableHead><TableHead className="text-right">Totale</TableHead></TableRow></TableHeader>
                  <TableBody>{riepilogo.map((r) => (
                    <TableRow key={r.anno}><TableCell className="font-semibold">{r.anno}</TableCell><TableCell className="text-right tabular-nums">{r.emesse}</TableCell><TableCell className="text-right tabular-nums">{eur(r.totaleEmesse)}</TableCell><TableCell className="text-right tabular-nums">{r.ricevute}</TableCell><TableCell className="text-right tabular-nums">{eur(r.totaleRicevute)}</TableCell></TableRow>
                  ))}</TableBody>
                </Table>
              )}
              <p className="text-muted-foreground">
                {lettura.fatture.length} fatture pronte. Quelle già in archivio non vengono duplicate.
                {lettura.metadati > 0 && ` Saltati ${lettura.metadati} file di metadati dell'Agenzia (non sono fatture).`}
              </p>
              {lettura.scartati.length > 0 && (
                <div className="border border-amber-600/50 bg-amber-50 text-amber-900 rounded-sm px-3 py-2">
                  <p className="font-semibold">{lettura.scartati.length} file non importabili</p>
                  <ul className="mt-1 max-h-40 overflow-y-auto text-xs space-y-0.5">{lettura.scartati.map((s, i) => <li key={i}><span className="font-mono">{s.nome}</span>: {s.motivo}</li>)}</ul>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={lavoro !== null} onClick={() => setLettura(null)}>Annulla</Button>
            <Button data-f10 disabled={lavoro !== null || !lettura || lettura.fatture.length === 0 || !elenco.disponibile} onClick={importa}>
              {lavoro ? <><Loader2 className="w-4 h-4 mr-1 animate-spin" /> {lavoro}</> : `Importa ${lettura?.fatture.length ?? 0} fatture`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* La fattura com'è nel file */}
      <Dialog open={dettaglio !== null} onOpenChange={(o) => { if (!o) setDettaglio(null); }}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          {dettaglio && (
            <>
              <DialogHeader><DialogTitle>{TIPO_DOCUMENTO_FE[dettaglio.tipo_documento] ?? dettaglio.tipo_documento} n. {dettaglio.numero} del {dataIt(dettaglio.data)} — {dettaglio.direzione === "emessa" ? "emessa a" : "ricevuta da"} {dettaglio.controparte}</DialogTitle></DialogHeader>
              <div className="space-y-3 text-sm">
                <p className="text-muted-foreground">
                  {[dettaglio.controparte_piva ? `P.IVA ${dettaglio.controparte_piva}` : "", dettaglio.controparte_cf && dettaglio.controparte_cf !== dettaglio.controparte_piva ? `C.F. ${dettaglio.controparte_cf}` : "", dettaglio.dati.controparte_sede ?? ""].filter(Boolean).join(" · ")}
                </p>
                {dettaglio.causale && <p><span className="text-muted-foreground">Causale:</span> {dettaglio.causale}</p>}
                {dettaglio.dati.riferimenti.length > 0 && <p className="text-muted-foreground">{dettaglio.dati.riferimenti.map((r) => [r.tipo, r.numero, r.data ? `del ${dataIt(r.data)}` : "", r.cig ? `CIG ${r.cig}` : "", r.cup ? `CUP ${r.cup}` : ""].filter(Boolean).join(" ")).join(" · ")}</p>}
                <div className="border border-ink/20 rounded-sm overflow-x-auto">
                  <Table>
                    <TableHeader><TableRow><TableHead>Descrizione</TableHead><TableHead className="text-center">UM</TableHead><TableHead className="text-right">Q.tà</TableHead><TableHead className="text-right">Prezzo</TableHead><TableHead className="text-right">Importo</TableHead><TableHead className="text-center">IVA</TableHead></TableRow></TableHeader>
                    <TableBody>{dettaglio.dati.righe.map((r, i) => (
                      <TableRow key={i}><TableCell className="whitespace-pre-wrap">{r.descrizione}</TableCell><TableCell className="text-center">{r.um ?? ""}</TableCell><TableCell className="text-right tabular-nums">{n(r.quantita)}</TableCell><TableCell className="text-right tabular-nums">{n(r.prezzo_unitario)}</TableCell><TableCell className="text-right tabular-nums">{n(r.importo)}</TableCell><TableCell className="text-center">{r.natura ?? (r.aliquota != null ? `${n(r.aliquota, 0)}%` : "")}</TableCell></TableRow>
                    ))}</TableBody>
                  </Table>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <p className="font-semibold mb-1">Pagamento</p>
                    {dettaglio.dati.pagamento.rate.length === 0 ? <p className="text-muted-foreground">Non indicato nel file.</p> : (
                      <ul className="space-y-0.5">{dettaglio.dati.pagamento.rate.map((r, i) => <li key={i}>{[r.scadenza ? dataIt(r.scadenza) : "senza scadenza", r.importo != null ? eur(r.importo) : "", r.modalita ? MODALITA_PAGAMENTO_FE[r.modalita] ?? r.modalita : ""].filter(Boolean).join(" · ")}</li>)}</ul>
                    )}
                    <p className="text-xs text-muted-foreground mt-1">Il file non dice se la fattura è stata pagata: quello arriverà dai dati di Mexal.</p>
                  </div>
                  <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 self-start">
                    {dettaglio.dati.riepilogo.map((r, i) => (
                      <div key={i} className="contents"><dt className="text-muted-foreground">{r.natura ? `${r.natura}${r.riferimento ? ` — ${r.riferimento}` : ""}` : `IVA ${n(r.aliquota, 0)}%`} su {eur(r.imponibile)}</dt><dd className="text-right tabular-nums">{eur(r.imposta)}</dd></div>
                    ))}
                    <dt>Imponibile</dt><dd className="text-right tabular-nums">{eur(dettaglio.imponibile)}</dd>
                    <dt>IVA</dt><dd className="text-right tabular-nums">{eur(dettaglio.imposta)}</dd>
                    {dettaglio.dati.bollo != null && <><dt>Bollo</dt><dd className="text-right tabular-nums">{eur(dettaglio.dati.bollo)}</dd></>}
                    {dettaglio.dati.ritenuta != null && <><dt>Ritenuta</dt><dd className="text-right tabular-nums">− {eur(dettaglio.dati.ritenuta)}</dd></>}
                    <dt className="font-semibold">Totale documento</dt><dd className="text-right tabular-nums font-semibold">{eur(dettaglio.totale)}</dd>
                  </dl>
                </div>
              </div>
              <DialogFooter>
                <span className="mr-auto text-xs text-muted-foreground self-center">{dettaglio.nome_file}{dettaglio.dati.allegati.length > 0 ? ` · allegati non conservati: ${dettaglio.dati.allegati.join(", ")}` : ""}</span>
                {puoScrivere && dettaglio.direzione === "ricevuta" && !dettaglio.nota_credito && onApriDocumento && (
                  <Button variant="outline" disabled={lavoro !== null} onClick={creaDdt} title="Prepara il DDT in entrata con le righe della fattura: gli articoli si abbinano da soli dal codice del fornitore">
                    <Wand2 className="w-4 h-4 mr-1" /> Crea DDT in entrata da questa fattura
                  </Button>
                )}
                {dettaglio.xml && <Button variant="outline" onClick={scaricaXml}><Download className="w-4 h-4 mr-1" /> Scarica il file XML</Button>}
                <Button data-esc onClick={() => setDettaglio(null)}>Chiudi</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};
