import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Mail, RefreshCw, Send, ShieldOff, ShieldCheck, Eye } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { eur } from "@/lib/format";
import { leggiAzienda, logoAzienda } from "@/lib/gestionale/azienda";
import { leggiDocumento, percorsoDocumento, type AliquotaIva, type Anagrafica } from "@/lib/gestionale/documenti";
import type { CondizionePagamento } from "@/lib/gestionale/scadenzario";
import { elencoScadenze, type Scadenza } from "@/lib/gestionale/scadenzario";
import { creaPdfEstrattoConto, estrattoConto, nomeFileEstratto } from "@/lib/gestionale/estratto-conto";
import { creaPdfDocumento, nomeFilePdf } from "@/lib/gestionale/stampa-pdf";
import { casellaProposta, casellePerContesto, leggiCaselle, ricordaCasella, type CasellaInvio } from "@/lib/gestionale/invio-email";
import {
  clientiDaSollecitare, emailSollecito, giorniTra, htmlSollecito, numeroRomano, GIORNI_PRIMO_AVVISO, GIORNI_TRA_AVVISI,
  type ClienteDaSollecitare, type SollecitoPassato, type StatoSollecito,
} from "@/lib/gestionale/recupero-crediti";
import { elencoSolleciti, impostaEsonero, inviaSollecito, registraSollecito } from "@/lib/gestionale/recupero-crediti-dati";
import { testataDa } from "./DocumentiTab";

const messaggio = (e: unknown) => (e instanceof Error ? e.message : String(e));
const errore = (e: unknown) => toast({ title: "Errore", description: messaggio(e), variant: "destructive" });
const dataIt = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");
const oggi = () => new Date().toLocaleDateString("sv-SE");
/** Oltre queste, le copie non si allegano: l'email diventerebbe troppo pesante. Restano nell'estratto conto. */
const COPIE_MASSIME = 10;

const STATO: Record<StatoSollecito, string> = { da_inviare: "da inviare", in_attesa: "in attesa", senza_email: "senza email", esonerato: "esonerato" };
const FILTRI: { codice: StatoSollecito | "tutti"; nome: string }[] = [
  { codice: "da_inviare", nome: "Da inviare" }, { codice: "in_attesa", nome: "In attesa" }, { codice: "senza_email", nome: "Senza email" },
  { codice: "esonerato", nome: "Esonerati" }, { codice: "tutti", nome: "Tutti" },
];

type Pronto = { cliente: ClienteDaSollecitare; oggetto: string; testo: string; copie: number };

/**
 * Recupero crediti: ogni giorno l'elenco dei clienti con fatture scadute (anche quelle arrivate da Mexal) e l'avviso che tocca loro.
 * Non parte niente da solo: si guarda l'anteprima e si preme «Invia», cliente per cliente o tutti insieme.
 */
export const RecuperoCreditiTab = ({ anagrafiche, aliquote, condizioni, puoScrivere, onAnagraficheChanged }: {
  anagrafiche: Anagrafica[]; aliquote: AliquotaIva[]; condizioni: CondizionePagamento[]; puoScrivere: boolean; onAnagraficheChanged: () => void;
}) => {
  const [scadenze, setScadenze] = useState<Scadenza[]>([]);
  const [passati, setPassati] = useState<SollecitoPassato[]>([]);
  const [disponibile, setDisponibile] = useState(true);
  const [loading, setLoading] = useState(true);
  const [caselle, setCaselle] = useState<CasellaInvio[]>([]);
  const [da, setDa] = useState("");
  const [filtro, setFiltro] = useState<StatoSollecito | "tutti">("da_inviare");
  const [anteprima, setAnteprima] = useState<Pronto | null>(null);
  const [logo, setLogo] = useState<string | null>(null);
  const [chiedeTutti, setChiedeTutti] = useState(false);
  const [lavoro, setLavoro] = useState<{ fatti: number; totale: number; adesso: string } | null>(null);
  const [esiti, setEsiti] = useState<{ cliente: string; errore: string }[]>([]);

  const carica = useCallback(async () => {
    setLoading(true);
    try {
      const [s, p] = await Promise.all([elencoScadenze(), elencoSolleciti()]);
      setScadenze(s); setPassati(p.solleciti); setDisponibile(p.disponibile);
    } catch (e) { errore(e); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void carica(); }, [carica]);
  useEffect(() => {
    leggiCaselle().then((c) => {
      const adatte = casellePerContesto("estratto_conto", c);
      setCaselle(adatte);
      setDa(casellaProposta("estratto_conto", adatte.map((x) => x.indirizzo)));
    }).catch(() => undefined);
    logoAzienda().then(setLogo).catch(() => undefined);
  }, []);

  const giorno = oggi();
  const clienti = useMemo(() => clientiDaSollecitare(scadenze, anagrafiche, passati, giorno), [scadenze, anagrafiche, passati, giorno]);
  const conta = useMemo(() => {
    const c: Record<string, number> = { tutti: clienti.length };
    for (const x of clienti) c[x.stato] = (c[x.stato] ?? 0) + 1;
    return c;
  }, [clienti]);
  const visibili = filtro === "tutti" ? clienti : clienti.filter((c) => c.stato === filtro);
  const daInviare = clienti.filter((c) => c.stato === "da_inviare");
  const totaleDaInviare = daInviare.reduce((t, c) => t + c.totale, 0);

  /** Il testo dell'avviso di un cliente, com'è adesso. Le copie allegate sono solo quelle delle fatture nate nel Gestionale. */
  const prepara = async (c: ClienteDaSollecitare): Promise<Pronto> => {
    const azienda = await leggiAzienda();
    const copie = Math.min(COPIE_MASSIME, new Set(c.fatture.filter((f) => !f.daMexal && f.documento_id).map((f) => f.documento_id)).size);
    return { cliente: c, copie, ...emailSollecito({ numeroAvviso: c.numeroAvviso, alGiorno: giorno, cliente: c.cliente, fatture: c.fatture, copieAllegate: copie === 0 ? 0 : copie >= c.fatture.length ? c.fatture.length : copie }, azienda) };
  };

  const apriAnteprima = async (c: ClienteDaSollecitare) => { try { setAnteprima(await prepara(c)); } catch (e) { errore(e); } };

  /** Costruisce gli allegati, spedisce e segna l'avviso nel registro. */
  const spedisci = async (c: ClienteDaSollecitare) => {
    if (!da) throw new Error("Nessuna casella abilitata a spedire gli estratti conto: si imposta in Impostazioni › Mail.");
    const [azienda, logoPdf] = await Promise.all([leggiAzienda(), logoAzienda()]);
    const pronto = await prepara(c);
    const scheda = anagrafiche.find((a) => a.id === c.anagrafica_id);
    const filtroEstratto = { verso: "incasso" as const, soloAperte: true, dal: null, al: null };
    const estratto = estrattoConto(scadenze, c.anagrafica_id, filtroEstratto);
    const allegati: { nome: string; byte: Uint8Array }[] = [];
    const idDocumenti = [...new Set(c.fatture.filter((f) => !f.daMexal && f.documento_id).map((f) => f.documento_id as string))].slice(0, COPIE_MASSIME);
    for (const id of idDocumenti) {
      const [{ documento, righe }, percorso] = await Promise.all([leggiDocumento(id), percorsoDocumento(id)]);
      const dati = {
        ...testataDa(documento), tipo: documento.tipo, numero: documento.numero, anno: documento.anno, serie: documento.serie,
        cliente: documento.intestatario ?? scheda ?? {}, aliquote, percorso,
        righe: righe.map(({ documento_id: _d, posizione: _p, importo: _i, ...resto }) => resto),
        condizione: condizioni.find((x) => x.id === documento.condizione_pagamento_id) ?? null,
      };
      allegati.push({ nome: nomeFilePdf(dati), byte: new Uint8Array((await creaPdfDocumento(azienda, dati, logoPdf)).output("arraybuffer")) });
    }
    const pdfEstratto = await creaPdfEstrattoConto(azienda, scheda ?? { ragione_sociale: c.cliente }, estratto, { ...filtroEstratto, alGiorno: giorno }, logoPdf);
    allegati.push({ nome: nomeFileEstratto(c.cliente, giorno), byte: new Uint8Array(pdfEstratto.output("arraybuffer")) });
    await inviaSollecito({ anagrafica_id: c.anagrafica_id, da, a: [c.email], oggetto: pronto.oggetto, testo: pronto.testo, allegati });
    ricordaCasella("estratto_conto", da);
    try {
      await registraSollecito({ anagrafica_id: c.anagrafica_id, scadenze: c.fatture.map((f) => f.scadenza_id), totale: c.totale, alGiorno: giorno, destinatari: [c.email], mittente: da });
    } catch (e) {
      throw new Error(`L'email è PARTITA ma non sono riuscito a segnarla nel registro (${messaggio(e)}): non rimandarla, avvisa chi segue il programma.`);
    }
  };

  const inviaUno = async (c: ClienteDaSollecitare) => {
    setLavoro({ fatti: 0, totale: 1, adesso: c.cliente });
    try { await spedisci(c); toast({ title: `${numeroRomano(c.numeroAvviso)} avviso inviato`, description: `${c.cliente} · ${c.email}` }); setAnteprima(null); await carica(); }
    catch (e) { errore(e); } finally { setLavoro(null); }
  };
  const inviaTutti = async () => {
    setChiedeTutti(false);
    const elenco = [...daInviare];
    const falliti: { cliente: string; errore: string }[] = [];
    for (let i = 0; i < elenco.length; i++) {
      setLavoro({ fatti: i, totale: elenco.length, adesso: elenco[i].cliente });
      try { await spedisci(elenco[i]); } catch (e) { falliti.push({ cliente: elenco[i].cliente, errore: messaggio(e) }); }
    }
    setLavoro(null); setEsiti(falliti);
    toast({ title: `${elenco.length - falliti.length} avvisi inviati`, description: falliti.length ? `${falliti.length} non riusciti: l'elenco è qui sotto.` : "Tutti partiti.", variant: falliti.length ? "destructive" : undefined });
    await carica();
  };
  const cambiaEsonero = async (c: ClienteDaSollecitare) => {
    try { await impostaEsonero(c.anagrafica_id, !c.esonerato); onAnagraficheChanged(); toast({ title: c.esonerato ? "Cliente rimesso nel recupero crediti" : "Cliente esonerato dal recupero crediti", description: c.cliente }); }
    catch (e) { errore(e); }
  };

  if (loading) return <div className="grid place-items-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="text-sm text-muted-foreground max-w-3xl">
          I clienti con fatture scadute, comprese quelle arrivate da Mexal. Il primo avviso tocca {GIORNI_PRIMO_AVVISO} giorni dopo la scadenza, i successivi ogni {GIORNI_TRA_AVVISI} giorni:
          una sola email per cliente con tutte le sue fatture, l'estratto conto e le copie delle fatture. Non parte niente da solo: si invia da qui.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-sm">
            <span className="block text-xs text-muted-foreground">Spedisce la casella</span>
            <select className="h-9 rounded-md border border-input bg-background px-2 text-sm min-w-[14rem]" value={da} onChange={(e) => setDa(e.target.value)}>
              {caselle.length === 0 && <option value="">nessuna casella abilitata</option>}
              {caselle.map((c) => <option key={c.indirizzo} value={c.indirizzo}>{c.indirizzo}</option>)}
            </select>
          </label>
          <Button variant="outline" onClick={() => void carica()}><RefreshCw className="w-4 h-4 mr-1" /> Aggiorna</Button>
          {puoScrivere && (
            <Button data-f10 disabled={!disponibile || !da || daInviare.length === 0 || lavoro !== null} onClick={() => setChiedeTutti(true)}>
              <Send className="w-4 h-4 mr-1" /> Invia tutti gli avvisi di oggi ({daInviare.length})
            </Button>
          )}
        </div>
      </div>

      {!disponibile && <p className="border-2 border-amber-600 bg-amber-50 text-amber-900 rounded-sm px-3 py-2 text-sm">Il registro degli avvisi non è ancora nel database: l'elenco si vede, ma l'invio resta spento finché la modifica non viene applicata.</p>}
      {lavoro && <p className="border-2 border-dept bg-dept-soft rounded-sm px-3 py-2 text-sm flex items-center gap-2" aria-live="polite"><Loader2 className="w-4 h-4 animate-spin" /> Invio {lavoro.fatti + 1} di {lavoro.totale}: {lavoro.adesso}. Non chiudere la pagina.</p>}
      {esiti.length > 0 && (
        <div className="border-2 border-destructive rounded-sm px-3 py-2 text-sm">
          <p className="font-semibold mb-1">Avvisi non riusciti</p>
          <ul className="space-y-0.5">{esiti.map((x, i) => <li key={i}><strong>{x.cliente}</strong>: {x.errore}</li>)}</ul>
        </div>
      )}

      <div className="flex flex-wrap gap-1" role="group" aria-label="Quali clienti mostrare">
        {FILTRI.map((f) => (
          <Button key={f.codice} size="sm" variant={filtro === f.codice ? "default" : "outline"} aria-pressed={filtro === f.codice} onClick={() => setFiltro(f.codice)}>
            {f.nome} ({conta[f.codice] ?? 0})
          </Button>
        ))}
      </div>

      {visibili.length === 0 ? (
        <div className="text-center border-2 border-ink/20 bg-paper p-10 rounded-sm text-sm text-muted-foreground">
          {clienti.length === 0 ? "Nessun cliente ha fatture scadute." : "Nessun cliente in questo elenco."}
        </div>
      ) : (
        <div className="border-2 border-ink/20 bg-paper rounded-sm overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Cliente</TableHead><TableHead className="text-right">Fatture</TableHead><TableHead>Scaduto dal</TableHead>
                <TableHead className="text-right">Totale scaduto</TableHead><TableHead>Avviso</TableHead><TableHead>Ultimo avviso</TableHead><TableHead>Stato</TableHead><TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibili.map((c) => (
                <TableRow key={c.anagrafica_id} data-elenco tabIndex={0} className="focus:outline-none focus:bg-muted focus:shadow-[inset_3px_0_0_0_hsl(var(--foreground))]"
                  onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) void apriAnteprima(c); }}>
                  <TableCell>
                    <div className="font-medium">{c.cliente}</div>
                    <div className="text-xs text-muted-foreground">{c.email || "nessun indirizzo email in anagrafica"}</div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{c.fatture.length}{c.fatture.some((f) => f.daMexal) && <span className="text-xs text-muted-foreground"> · {c.fatture.filter((f) => f.daMexal).length} da Mexal</span>}</TableCell>
                  <TableCell className="whitespace-nowrap">{dataIt(c.piuVecchia)} <span className="text-xs text-muted-foreground">({giorniTra(c.piuVecchia, giorno)} gg)</span></TableCell>
                  <TableCell className="text-right tabular-nums font-semibold">{eur(c.totale)}</TableCell>
                  <TableCell className="font-mono">{numeroRomano(c.numeroAvviso)}</TableCell>
                  <TableCell className="whitespace-nowrap">{c.ultimoAvviso ? dataIt(c.ultimoAvviso) : "—"}</TableCell>
                  <TableCell>
                    <Badge variant={c.stato === "da_inviare" ? "default" : "outline"}>{STATO[c.stato]}</Badge>
                    {c.stato === "in_attesa" && <span className="ml-1 text-xs text-muted-foreground">tra {c.tra} gg</span>}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <Button size="sm" variant="outline" onClick={() => void apriAnteprima(c)}><Eye className="w-4 h-4 mr-1" /> Anteprima</Button>
                    {puoScrivere && (
                      <Button size="sm" variant="ghost" className="ml-1" onClick={() => void cambiaEsonero(c)} title={c.esonerato ? "Rimette il cliente nel recupero crediti" : "Non mandare solleciti a questo cliente"}>
                        {c.esonerato ? <><ShieldCheck className="w-4 h-4 mr-1" /> Riattiva</> : <><ShieldOff className="w-4 h-4 mr-1" /> Esonera</>}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* L'email com'è: stesso testo e stessa impaginazione di quella che parte */}
      <Dialog open={anteprima !== null} onOpenChange={(o) => { if (!o && !lavoro) setAnteprima(null); }}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          {anteprima && (
            <>
              <DialogHeader><DialogTitle>{numeroRomano(anteprima.cliente.numeroAvviso)} avviso — {anteprima.cliente.cliente}</DialogTitle></DialogHeader>
              <div className="text-sm space-y-1 border border-ink/20 rounded-sm bg-muted/40 px-3 py-2">
                <div><strong>Da:</strong> {da || "—"}</div>
                <div><strong>A:</strong> {anteprima.cliente.email || "nessun indirizzo: aggiungilo in Anagrafica"}</div>
                <div><strong>Oggetto:</strong> {anteprima.oggetto}</div>
                <div><strong>Allegati:</strong> estratto conto{anteprima.copie > 0 ? ` + ${anteprima.copie} ${anteprima.copie === 1 ? "copia di fattura" : "copie di fatture"}` : ""}
                  {anteprima.cliente.fatture.some((f) => f.daMexal) && <span className="text-muted-foreground"> (delle fatture nate in Mexal non c'è il PDF: sono nell'estratto conto)</span>}
                </div>
              </div>
              <div className="border border-ink/20 rounded-sm bg-white text-black px-4 py-3" dangerouslySetInnerHTML={{ __html: htmlSollecito(anteprima.testo, logo) }} />
              <DialogFooter>
                <Button variant="outline" data-esc onClick={() => setAnteprima(null)}>Chiudi</Button>
                {puoScrivere && (
                  <Button data-f10 disabled={!disponibile || !da || lavoro !== null || anteprima.cliente.stato === "esonerato" || !anteprima.cliente.email} onClick={() => void inviaUno(anteprima.cliente)}
                    title={anteprima.cliente.stato === "in_attesa" ? "Non è ancora passata la settimana dall'ultimo avviso: si può inviare lo stesso" : undefined}>
                    {lavoro ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Mail className="w-4 h-4 mr-1" />} Invia questo avviso
                  </Button>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={chiedeTutti} onOpenChange={setChiedeTutti}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Inviare {daInviare.length} avvisi?</DialogTitle></DialogHeader>
          <div className="text-sm space-y-2">
            <p>Parte una email a ciascuno di questi {daInviare.length} clienti, per {eur(totaleDaInviare)} di scaduto in tutto, dalla casella <strong>{da}</strong>. Una copia arriva anche alla casella che spedisce.</p>
            <p className="text-muted-foreground">Le email partite non si richiamano. Se un cliente ha pagato e l'incasso non è ancora registrato, registralo prima oppure esoneralo.</p>
            <ul className="max-h-48 overflow-y-auto border border-ink/15 rounded-sm px-2 py-1 space-y-0.5">
              {daInviare.map((c) => <li key={c.anagrafica_id} className="flex justify-between gap-2"><span className="truncate">{numeroRomano(c.numeroAvviso)} · {c.cliente}</span><span className="tabular-nums">{eur(c.totale)}</span></li>)}
            </ul>
          </div>
          <DialogFooter>
            <Button variant="outline" data-esc onClick={() => setChiedeTutti(false)}>Annulla</Button>
            <Button data-f10 onClick={() => void inviaTutti()}><Send className="w-4 h-4 mr-1" /> Invia {daInviare.length} avvisi</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default RecuperoCreditiTab;
