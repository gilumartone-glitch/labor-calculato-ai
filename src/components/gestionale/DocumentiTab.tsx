import { askText } from "@/lib/ask-text";
import { FattureDaAssociare } from "./FattureDaAssociare";
import { fattureDaAssociare } from "@/lib/gestionale/sdi";
import { SceltaVariante } from "./SceltaVariante";
import { AutofatturaDialog } from "./AutofatturaDialog";
import { FatturaMexalDialog, RigaFatturaMexal, SceltaPeriodo } from "./FattureMexal";
import { prenotaLancioFlow } from "@/lib/apri-documento-cliente";
import { FatturaArchivioDialog, RigaFatturaArchivio } from "./FattureArchivio";
import { fattureArchivioDelTipo, senzaQuelleInArchivio, type VoceArchivio } from "@/lib/gestionale/archivio-fatture";
import { fattureDaMexal, nelPeriodo, type FatturaDaMexal, type Periodo } from "@/lib/gestionale/prima-nota-storica";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Workflow, MessageCircle, ArrowLeft, ArrowDownToLine, ArrowUpFromLine, Plus, Loader2, Trash2, Check, Ban, ArrowRight, ChevronDown, ChevronsUpDown, Save, ArrowUp, ArrowDown, UserPlus, FileCode2, Printer, Search, Mail, MailCheck, PencilRuler, Hammer , Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { toast } from "@/hooks/use-toast";
import { eur } from "@/lib/format";
import { codiceInDocumento, descriviVariante, type Articolo, type Variante } from "@/lib/gestionale/types";
import { assolutiMancanti, daAggiungereCon, elencoCollegamenti, quantitaAllineate, righeDaTogliereCon, type Collegamento } from "@/lib/gestionale/collegamenti";
import {
  TIPI_DOCUMENTO, TIPO_LABEL, TIPO_LABEL_PLURALE, TIPO_RIGA_LABEL, TRASFORMAZIONI, isPassivo,
  annullaDocumento, calcolaTotali, confermaDocumento, creaDocumento, documentiCollegati, elencoDocumenti,
  chiudiImpegno, famigliaDocumenti, filtraDocumenti, generaScadenze, importoRiga, leggiDocumento, muoveMagazzino, percorsoDocumento, rigaVuota, salvaBozza, modificaConfermato, sommaPezze, testoPercorso, titoloDocumento, trasformaDocumento,
  type AliquotaIva, type Anagrafica, type Documento, type NodoPercorso, type PassoPercorso, type PezzaRiga, type RiepilogoIva, type RigaBozza, type Testata,
  type TipoDocumento, type TipoRiga, TIPO_BREVE, numeroDocumento,
} from "@/lib/gestionale/documenti";
import { elencoPezze } from "@/lib/gestionale/api";
import { anteprimaScadenze, type CondizionePagamento } from "@/lib/gestionale/scadenzario";
import type { PezzaGiacenza } from "@/lib/gestionale/types";
import { AnagraficaDialog } from "./AnagraficheTab";
import { FatturaElettronicaDialog } from "./FatturaElettronica";
import { PercorsoDocumenti } from "./PercorsoDocumenti";
import { InviaWhatsAppDialog, type DaInviareWhatsApp } from "./InviaWhatsAppDialog";
import { InviaEmailDialog, type EmailDaInviare } from "./InviaEmailDialog";
import { SchedeTecnicheRiga } from "./SchedeTecnicheRiga";
import { contenutoScheda, creaPdfSchedaLavorazione, nomeFileSchedaLavorazione } from "@/lib/gestionale/scheda-lavorazione-pdf";
import { schedaProgettazione } from "@/lib/gestionale/da-progettazione";
import { useNavigate } from "react-router-dom";
import { conDisegno, leggiSchede } from "@/lib/gestionale/scheda-tecnica";
import { statoInvio, storicoEmail, type ContestoEmail, type EmailInviata } from "@/lib/gestionale/invio-email";
import { invDelDocumentoWhatsApp, numeroLeggibile, type InvioWhatsApp } from "@/lib/gestionale/whatsapp";
import { emailCliente, oggettoEmail, testoEmail } from "@/lib/gestionale/email-documento";
import { creaPdfDocumento, daPagareDi, nomeFilePdf } from "@/lib/gestionale/stampa-pdf";
import { fraseCollegamento, preparaPagamento } from "@/lib/gestionale/pagamento-online";
import { PagamentoOnlineDocumento } from "./PagamentoOnlineDocumento";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { leggiAzienda, logoAzienda } from "@/lib/gestionale/azienda";
import { EVENTO_TASTIERA, campoDopo, type AzioneTastiera } from "@/lib/gestionale/tastiera";
import { Switch } from "@/components/ui/switch";

const messaggio = (e: unknown) => (e instanceof Error ? e.message : String(e));
const errore = (e: unknown) => toast({ title: "Errore", description: messaggio(e), variant: "destructive" });
const fmtData = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString("it-IT") : "—");
const numero = (v: string): number => { const n = Number(v.replace(",", ".")); return Number.isFinite(n) ? n : 0; };
const interoOppureNull = (v: string): number | null => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : null; };
const testoOppureNull = (v: string): string | null => (v.trim() === "" ? null : v);

/** Colonne della griglia delle righe: n., tipo, da magazzino, descrizione, UM, q.tà, prezzo, sconto, IVA, importo, azioni. */
const COLONNE_RIGHE = "20px 104px 150px minmax(160px, 1fr) 52px 78px 92px 64px 100px 92px 90px";

const STATO_VARIANT: Record<Documento["stato"], "default" | "outline" | "destructive"> = {
  bozza: "outline", confermato: "default", annullato: "destructive",
};

export const testataDa = (d: Documento): Testata => ({
  data: d.data, anagrafica_id: d.anagrafica_id, oggetto: d.oggetto, riferimento_esterno: d.riferimento_esterno,
  data_esterna: d.data_esterna, pagamento: d.pagamento, condizione_pagamento_id: d.condizione_pagamento_id, validita_giorni: d.validita_giorni,
  consegna_prevista: d.consegna_prevista, destinazione: d.destinazione, causale_trasporto: d.causale_trasporto,
  aspetto_beni: d.aspetto_beni, colli: d.colli, peso_kg: d.peso_kg, vettore: d.vettore, porto: d.porto,
  note: d.note, note_interne: d.note_interne,
  cig: d.cig ?? null, cup: d.cup ?? null, esigibilita_iva: d.esigibilita_iva ?? "I", bollo_virtuale: d.bollo_virtuale ?? false,
  produzione: d.produzione ?? null, accompagnatoria: d.accompagnatoria ?? false, ordine_cliente_tipo: d.ordine_cliente_tipo ?? null,
});

/* ------------------------------------------------------------------ */
/* Scelta del cliente / fornitore                                      */
/* ------------------------------------------------------------------ */
/** Come mandare il documento appena aperto: scelto in Progettazione, arriva nell'indirizzo. */
export type ModoInvio = "email" | "whatsapp" | "entrambi";

const AnagraficaPicker = ({ anagrafiche, valore, disabled, onSelect }: {
  anagrafiche: Anagrafica[]; valore: string | null; disabled?: boolean; onSelect: (id: string) => void;
}) => {
  const [open, setOpen] = useState(false);
  const pulsante = useRef<HTMLButtonElement>(null);
  const scelta = anagrafiche.find((a) => a.id === valore);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button ref={pulsante} data-invio data-cliente variant="outline" role="combobox" disabled={disabled} className="w-full justify-between font-normal">
          <span className="truncate">{scelta ? scelta.ragione_sociale : "Scegli…"}</span>
          <ChevronsUpDown className="w-4 h-4 opacity-50 shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="p-0 w-[360px]" align="start">
        <Command>
          <CommandInput placeholder="Cerca per nome o partita IVA…" />
          <CommandList>
            <CommandEmpty>Nessuna anagrafica trovata.</CommandEmpty>
            <CommandGroup>
              {anagrafiche.map((a) => (
                <CommandItem
                  key={a.id}
                  value={`${a.ragione_sociale} ${a.partita_iva ?? ""} ${a.codice}`}
                  onSelect={() => {
                    onSelect(a.id);
                    setOpen(false);
                    // scelto il cliente si prosegue da tastiera sul campo successivo
                    setTimeout(() => { if (pulsante.current) campoDopo(pulsante.current); }, 80);
                  }}
                >
                  <span className="truncate">{a.ragione_sociale}</span>
                  <span className="ml-auto pl-2 font-mono text-xs text-muted-foreground">{a.partita_iva ?? a.codice}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
};

/* ------------------------------------------------------------------ */
/* Dettaglio pezze di una riga di tessuto (bolla di carico e DDT)      */
/* ------------------------------------------------------------------ */
const fmtMetri = (n: number) => new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 }).format(n);

const PezzeRiga = ({ carico, pezze, disponibili, modificabile, onChange }: {
  /** true = bolla di carico (pezze in arrivo); false = DDT (pezze da cui tagliare). */
  carico: boolean;
  pezze: PezzaRiga[];
  /** Pezze a magazzino della variante: servono al DDT per scegliere da dove tagliare. */
  disponibili: PezzaGiacenza[] | undefined;
  modificabile: boolean;
  onChange: (pezze: PezzaRiga[]) => void;
}) => {
  const set = (i: number, patch: Partial<PezzaRiga>) => onChange(pezze.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const aggiungi = () => onChange([...pezze, { pezza_id: null, codice_bagno: pezze[pezze.length - 1]?.codice_bagno ?? null, posizione: pezze[pezze.length - 1]?.posizione ?? null, metri: 0 }]);
  const togli = (i: number) => onChange(pezze.filter((_, j) => j !== i));
  const usabili = (disponibili ?? []).filter((p) => p.stato === "disponibile" && p.residuo_m > 0);

  return (
    <div className="border border-ink/15 rounded-sm bg-background/60 p-2 grid gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
          {carico ? "Pezze in arrivo" : "Pezze da cui tagliare"} · totale {fmtMetri(sommaPezze(pezze))} m
        </span>
        {modificabile && <Button size="sm" variant="outline" className="h-7" onClick={aggiungi}><Plus className="w-3.5 h-3.5 mr-1" /> Pezza</Button>}
      </div>
      {pezze.length === 0 && (
        <p className="text-xs text-muted-foreground">
          {carico ? "Indica ogni pezza arrivata con il suo bagno e i metri." : "Scegli da quali pezze si taglia e quanti metri."}
        </p>
      )}
      {!carico && modificabile && disponibili !== undefined && usabili.length === 0 && (
        <p className="text-xs text-destructive">Nessuna pezza disponibile a magazzino per questo articolo.</p>
      )}
      {pezze.map((p, i) => {
        const scelta = usabili.find((x) => x.id === p.pezza_id);
        return (
          <div key={i} className="flex flex-wrap items-center gap-1.5">
            {carico ? (
              <>
                <Input className="w-40 h-8" value={p.codice_bagno ?? ""} disabled={!modificabile} placeholder="Bagno" aria-label="Bagno" onChange={(e) => set(i, { codice_bagno: testoOppureNull(e.target.value) })} />
                <Input className="w-24 h-8 text-right" type="number" step="any" min={0} value={p.metri || ""} disabled={!modificabile} placeholder="Metri" aria-label="Metri" onChange={(e) => set(i, { metri: numero(e.target.value) })} />
                <Input className="w-36 h-8" value={p.posizione ?? ""} disabled={!modificabile} placeholder="Posizione" aria-label="Posizione" onChange={(e) => set(i, { posizione: testoOppureNull(e.target.value) })} />
                {p.pezza_codice && <span className="font-mono text-xs text-muted-foreground">→ {p.pezza_codice}</span>}
              </>
            ) : modificabile ? (
              <>
                <div className="w-72">
                  <Select value={p.pezza_id ?? ""} onValueChange={(v) => set(i, { pezza_id: v })}>
                    <SelectTrigger className="h-8" aria-label="Pezza"><SelectValue placeholder={disponibili === undefined ? "Carico le pezze…" : "Scegli la pezza"} /></SelectTrigger>
                    <SelectContent>
                      {usabili.map((x) => (
                        <SelectItem key={x.id} value={x.id}>
                          {x.codice} · {x.codice_bagno ? `bagno ${x.codice_bagno}` : "senza bagno"} · {fmtMetri(x.residuo_m)} m{x.posizione ? ` · ${x.posizione}` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Input className="w-24 h-8 text-right" type="number" step="any" min={0} value={p.metri || ""} placeholder="Metri" aria-label="Metri" onChange={(e) => set(i, { metri: numero(e.target.value) })} />
                {scelta && p.metri > scelta.residuo_m && <span className="text-xs text-destructive">Residuo: {fmtMetri(scelta.residuo_m)} m</span>}
              </>
            ) : (
              <span className="text-sm"><span className="font-mono">{p.pezza_codice ?? "—"}</span> · {fmtMetri(p.metri)} m</span>
            )}
            {modificabile && <Button size="icon" variant="ghost" className="h-7 w-7" title="Togli pezza" onClick={() => togli(i)}><Trash2 className="w-3.5 h-3.5" /></Button>}
          </div>
        );
      })}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Scheda di un documento                                              */
/* ------------------------------------------------------------------ */
type EditorProps = {
  documentoId: string;
  anagrafiche: Anagrafica[];
  aliquote: AliquotaIva[];
  condizioni: CondizionePagamento[];
  articoli: Articolo[];
  varianti: Variante[];
  puoScrivere: boolean;
  onBack: () => void;
  onApri: (id: string, tipo: TipoDocumento) => void;
  onAnagraficheChanged: () => void;
  /** apre subito l'invio per email (preventivo appena numerato da Progettazione) */
  inviaSubito?: ModoInvio | null;
  /** l'invio automatico si è aperto: chi ha chiesto l'apertura la considera fatta */
  onInvioAperto?: () => void;
  /** la scheda di lavoro di questo documento è quella che si vede: le altre restano aperte ma ferme */
  attivo?: boolean;
  /** il nome da scrivere sulla linguetta della scheda di lavoro */
  onTitolo?: (titolo: string) => void;
};

const quandoInvio = (iso: string) => new Date(iso).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

const DocumentoEditor = ({ documentoId, anagrafiche, aliquote, condizioni, articoli, varianti, puoScrivere, onBack, onApri, onAnagraficheChanged, inviaSubito, onInvioAperto, attivo = true, onTitolo }: EditorProps) => {
  // più documenti possono essere aperti insieme: ognuno cerca i suoi campi solo dentro la sua scheda di lavoro
  const attivoRef = useRef(attivo); attivoRef.current = attivo;
  const qui = useCallback((): ParentNode => document.querySelector<HTMLElement>(`[data-scheda-doc="${documentoId}"]`) ?? document, [documentoId]);
  const [loading, setLoading] = useState(true);
  const [documento, setDocumento] = useState<Documento | null>(null);
  const [testata, setTestata] = useState<Testata | null>(null);
  const [righe, setRighe] = useState<RigaBozza[]>([]);
  const [collegamenti, setCollegamenti] = useState<Collegamento[]>([]);
  useEffect(() => { let vivo = true; elencoCollegamenti().then((c) => { if (vivo) setCollegamenti(c.collegamenti); }); return () => { vivo = false; }; }, []);
  const [idEsistenti, setIdEsistenti] = useState<string[]>([]);
  const [iva, setIva] = useState<RiepilogoIva[]>([]);
  const [collegati, setCollegati] = useState<Documento[]>([]);
  const navigate = useNavigate();
  const [percorso, setPercorso] = useState<PassoPercorso[]>([]);
  const [famiglia, setFamiglia] = useState<Map<string, NodoPercorso>>(new Map());
  const [modificato, setModificato] = useState(false);
  const [occupato, setOccupato] = useState(false);
  /** Si sta modificando un documento che ha già il numero. */
  const [inModifica, setInModifica] = useState(false);
  const [nuovaAnagrafica, setNuovaAnagrafica] = useState(false);
  const [fatturaElettronica, setFatturaElettronica] = useState(false);
  const [autofattura, setAutofattura] = useState(false);
  const [email, setEmail] = useState<EmailDaInviare | null>(null);
  const [whatsapp, setWhatsapp] = useState<DaInviareWhatsApp | null>(null);
  /** sale a ogni stampa o invio che prepara il collegamento di pagamento: fa rileggere il riquadro «Pagamento online» */
  const [giroPagamento, setGiroPagamento] = useState(0);
  /** conferma a tutto schermo dopo un invio riuscito: chi invia deve vedere che è partito, per non rimandarlo */
  const [inviato, setInviato] = useState<string[] | null>(null);
  /** con email e WhatsApp insieme la conferma esce una volta sola, alla fine */
  const emailPartita = useRef<string | null>(null);
  /** Che cosa è già partito per questo documento: email dal registro degli invii, collegamenti WhatsApp preparati. */
  const [inviate, setInviate] = useState<EmailInviata[]>([]);
  const [suWhatsApp, setSuWhatsApp] = useState<InvioWhatsApp[]>([]);
  const caricaInvii = useCallback(() => {
    void storicoEmail({ documento_id: documentoId }).then(setInviate);
    void invDelDocumentoWhatsApp(documentoId).then(setSuWhatsApp);
  }, [documentoId]);
  useEffect(() => { caricaInvii(); }, [caricaInvii]);
  /** Riga su cui portare il cursore dopo un'aggiunta o una cancellazione da tastiera. */
  const rigaDaFocalizzare = useRef<number | null>(null);
  const azioneTastiera = useRef<(a: AzioneTastiera) => void>(() => {});
  useEffect(() => {
    const ascolta = (e: Event) => { if (attivoRef.current) azioneTastiera.current((e as CustomEvent<AzioneTastiera>).detail); };
    window.addEventListener(EVENTO_TASTIERA, ascolta);
    return () => window.removeEventListener(EVENTO_TASTIERA, ascolta);
  }, []);
  useEffect(() => {
    const i = rigaDaFocalizzare.current;
    if (i == null) return;
    rigaDaFocalizzare.current = null;
    qui().querySelector<HTMLElement>(`[data-riga="${i}"] button[role="combobox"]:not(:disabled), [data-riga="${i}"] input:not(:disabled)`)?.focus();
  }, [righe.length]);
  // all'apertura il cursore è già al posto giusto: sul cliente se manca, altrimenti sulla prima riga
  useEffect(() => {
    if (loading || !attivoRef.current) return;
    const t = setTimeout(() => {
      const cliente = qui().querySelector<HTMLElement>("[data-cliente]:not(:disabled)");
      const primo = documento?.anagrafica_id
        ? qui().querySelector<HTMLElement>('[data-riga="0"] input:not(:disabled)') ?? cliente
        : cliente;
      (primo ?? qui().querySelector<HTMLElement>("[data-esc]"))?.focus();
    }, 50);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, documentoId]);

  const carica = useCallback(async () => {
    setLoading(true);
    try {
      const [{ documento: d, righe: r, iva: i }, c, p] = await Promise.all([leggiDocumento(documentoId), documentiCollegati(documentoId), percorsoDocumento(documentoId)]);
      setPercorso(p);
      famigliaDocumenti([documentoId]).then(setFamiglia).catch(errore);
      setDocumento(d);
      setTestata(testataDa(d));
      setRighe(r.map(({ documento_id: _d, posizione: _p, importo: _i, ...resto }) => (
        muoveMagazzino(d.tipo, d.accompagnatoria) && resto.tipo_riga === "articolo" && resto.variante_id ? { ...resto, pezze: resto.pezze ?? [] } : resto
      )));
      setIdEsistenti(r.map((x) => x.id));
      setIva(i);
      setCollegati(c);
      setModificato(false);
      setInModifica(false);
    } catch (e) { errore(e); } finally { setLoading(false); }
  }, [documentoId]);

  useEffect(() => { carica(); }, [carica]);

  const articoloById = useMemo(() => new Map(articoli.map((a) => [a.id, a])), [articoli]);
  const varianteById = useMemo(() => new Map(varianti.map((v) => [v.id, v])), [varianti]);
  /** Pezze a magazzino per variante, caricate quando servono (DDT). */
  const [pezzeMagazzino, setPezzeMagazzino] = useState<Record<string, PezzaGiacenza[]>>({});
  /** Documenti che scaricano il magazzino: DDT e fattura accompagnatoria. */
  const scarico = documento?.tipo === "ddt" || (documento?.tipo === "fattura" && Boolean(testata?.accompagnatoria));
  const variantiTessutoInRiga = useMemo(() => Array.from(new Set(
    righe.filter((r) => r.tipo_riga === "articolo" && r.variante_id).map((r) => r.variante_id as string)
      .filter((id) => { const v = varianteById.get(id); return v ? articoloById.get(v.articolo_id)?.categoria === "tessuto" : false; }),
  )), [righe, varianteById, articoloById]);
  const pezzeRichieste = useRef(new Set<string>());
  useEffect(() => {
    if (!scarico) return;
    for (const id of variantiTessutoInRiga) {
      if (pezzeRichieste.current.has(id)) continue;
      pezzeRichieste.current.add(id);
      elencoPezze(id)
        .then((p) => setPezzeMagazzino((prev) => ({ ...prev, [id]: p })))
        .catch((e) => { pezzeRichieste.current.delete(id); errore(e); });
    }
  }, [scarico, variantiTessutoInRiga]);
  const aliquotaPredefinita = useMemo(() => aliquote.find((a) => a.codice === "22")?.id ?? aliquote[0]?.id ?? null, [aliquote]);
  const totali = useMemo(() => calcolaTotali(righe, aliquote), [righe, aliquote]);

  // preventivo appena numerato da Progettazione: si apre da solo l'invio per email, una volta
  const invioAperto = useRef(false);
  const whatsappFatto = useRef(false);
  // la richiesta si legge una volta, all'apertura: poi chi l'ha fatta la ritira (anche dall'indirizzo della pagina)
  const onTitoloRef = useRef(onTitolo); onTitoloRef.current = onTitolo;
  useEffect(() => {
    if (!documento) return;
    const chi = documento.intestatario?.ragione_sociale ?? anagrafiche.find((a) => a.id === documento.anagrafica_id)?.ragione_sociale ?? "";
    onTitoloRef.current?.(`${documento.numero != null ? `${TIPO_BREVE[documento.tipo]} ${numeroDocumento(documento)}` : `${TIPO_BREVE[documento.tipo]} bozza`}${chi ? ` · ${chi}` : ""}`);
  }, [documento, anagrafiche]);
  const modoInvio = useRef<ModoInvio | null>(inviaSubito ?? null);
  // l'anteprima è appena stata guardata in Progettazione, prima di dare il numero: qui non si ripete
  const anteprimaGiaVista = useRef(false);
  useEffect(() => {
    const modo = modoInvio.current;
    if (!modo || invioAperto.current || loading || !documento || documento.stato !== "confermato") return;
    invioAperto.current = true;
    // con «entrambi» parte l'email; WhatsApp si apre quando si chiude il riquadro dell'email
    const quale = modo === "whatsapp" ? "[data-whatsapp]" : "[data-email]";
    const t = setTimeout(() => {
      anteprimaGiaVista.current = true;
      qui().querySelector<HTMLButtonElement>(quale)?.click();
      onInvioAperto?.();
    }, 150);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, documento]);

  if (loading || !documento || !testata) {
    return <div className="grid place-items-center py-20"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;
  }

  const passivo = isPassivo(documento.tipo);
  // Fornitore estero: la sua fattura non passa dallo SDI, serve l'autofattura
  const schedaFornitore = anagrafiche.find((a) => a.id === (testata?.anagrafica_id ?? documento.anagrafica_id)) ?? null;
  const nazioneFornitore = (documento.intestatario?.nazione ?? schedaFornitore?.nazione ?? "").trim().toUpperCase();
  const fornitoreEstero = nazioneFornitore !== "" && nazioneFornitore !== "IT" && nazioneFornitore !== "ITALIA";
  const conMagazzino = muoveMagazzino(documento.tipo, testata.accompagnatoria);
  const nasceDaDdt = percorso[percorso.length - 1]?.tipo === "ddt";
  const setAccompagnatoria = (v: boolean) => {
    setTestata((p) => (p ? { ...p, accompagnatoria: v } : p));
    // le righe di tessuto prendono (o perdono) il dettaglio delle pezze da cui si taglia
    setRighe((p) => p.map((r) => (r.tipo_riga === "articolo" && r.variante_id ? { ...r, pezze: v ? r.pezze ?? [] : [] } : r)));
    setModificato(true);
  };
  // si stampa (e si spedisce) quello che si vede a schermo, anche se la bozza non è ancora salvata
  const datiStampa = () => ({
    ...testata, tipo: documento.tipo, numero: documento.numero, anno: documento.anno, serie: documento.serie,
    cliente: intestatario ?? {}, righe, aliquote, percorso,
    condizione: condizioni.find((c) => c.id === testata.condizione_pagamento_id) ?? null,
  });
  /** Conferma d'ordine: il collegamento per pagare online, con l'importo di adesso (null se non si offre). Non fa mai fallire stampa o invio. */
  const pagamentoOnline = () => {
    const dati = datiStampa();
    return preparaPagamento({ id: documento.id, tipo: documento.tipo, numero: documento.numero }, daPagareDi(dati),
      `Conferma d'ordine n. ${documento.numero ?? ""}${documento.serie ? `/${documento.serie}` : ""} del ${documento.anno ?? ""} - Tecnofra`)
      .then((p) => { if (p) setGiroPagamento((g) => g + 1); return p; });   // il riquadro mostra subito il collegamento appena nato
  };
  const preparaEmail = async () => {
    const giaVisto = anteprimaGiaVista.current;
    anteprimaGiaVista.current = false;
    setOccupato(true);
    try {
      const [azienda, online] = await Promise.all([leggiAzienda(), pagamentoOnline()]);
      const dati = datiStampa();
      setEmail({ a: emailCliente(anagrafica), oggetto: oggettoEmail(dati, azienda), testo: testoEmail(dati, azienda, fraseCollegamento(online)), nomeFile: nomeFilePdf(dati),
        contesto: documento.tipo as ContestoEmail, documentoId: documento.id, anagraficaId: testata.anagrafica_id, giaVisto });
    } catch (e) { errore(e); } finally { setOccupato(false); }
  };
  const pdfPerEmail = async (): Promise<Uint8Array> => {
    const [azienda, logo, pagaOnline] = await Promise.all([leggiAzienda(), logoAzienda(), pagamentoOnline()]);
    return new Uint8Array((await creaPdfDocumento(azienda, { ...datiStampa(), pagaOnline }, logo)).output("arraybuffer"));
  };
  /** Manda il documento su WhatsApp: il PDF si carica e nel messaggio ci va il link. */
  const preparaWhatsApp = async (giaVisto = false) => {
    giaVisto = giaVisto || anteprimaGiaVista.current;
    anteprimaGiaVista.current = false;
    const dati = datiStampa();
    const online = await pagamentoOnline();
    setWhatsapp({
      documento: { tipo: documento.tipo, numero: documento.numero, anno: documento.anno, serie: documento.serie,
        data_documento: testata.data ?? null, oggetto: testata.oggetto ?? null, pagamento: fraseCollegamento(online) },
      telefono: anagrafica?.telefono ?? null,
      nomeFile: nomeFilePdf(dati),
      documentoId: documento.id,
      creaPdf: pdfPerEmail, giaVisto,
    });
  };

  /** Torna alla scheda di Progettazione da cui è nato il preventivo, per modificarla. */
  const apriProgettazione = async () => {
    if (!documento?.design_draft_id) return;
    if (modificato) { toast({ title: "Salva prima le modifiche", description: "Ci sono modifiche non salvate su questo documento.", variant: "destructive" }); return; }
    setOccupato(true);
    try {
      const scheda = await schedaProgettazione(documento.design_draft_id);
      if (!scheda) {
        toast({ title: "Scheda non più disponibile", description: "In Progettazione questa scheda non c'è più: è stata archiviata, inviata al Flow oppure è di un altro utente.", variant: "destructive" });
        return;
      }
      toast({
        title: `Apro «${scheda.nome}» in Progettazione`,
        description: documento.stato === "bozza"
          ? "Dopo le modifiche: Riepilogo generale › Preventivo al cliente › Aggiorna, e questa bozza prende i valori nuovi."
          : "Dopo le modifiche: Riepilogo generale › Preventivo al cliente › Aggiorna, e questo documento prende i valori nuovi tenendo il suo numero.",
      });
      navigate(`/preventivi?draft=${documento.design_draft_id}`);
    } catch (e) { errore(e); } finally { setOccupato(false); }
  };
  /** Dal preventivo o dalla conferma d'ordine al Flow: si passa dalla scheda di Progettazione, dove il lancio si apre da solo. */
  const alFlow = async () => {
    if (!documento?.design_draft_id) return;
    setOccupato(true);
    try {
      const scheda = await schedaProgettazione(documento.design_draft_id);
      if (!scheda) {
        toast({ title: "Scheda non più disponibile", description: "In Progettazione questa scheda non c'è più: può essere già stata inviata al Flow, archiviata o di un altro utente.", variant: "destructive" });
        return;
      }
      // in Progettazione il lancio parte da solo; dal preventivo nasce prima la conferma d'ordine, col numero automatico
      prenotaLancioFlow(documento.design_draft_id);
      toast({ title: `Apro «${scheda.nome}» in Progettazione`, description: documento.tipo === "preventivo" ? "Creo la conferma d'ordine col numero automatico e apro l'invio al Flow." : "Apro l'invio al Flow." });
      navigate(`/preventivi?draft=${documento.design_draft_id}`);
    } catch (e) { errore(e); } finally { setOccupato(false); }
  };

  /** La scheda per la produzione: stesso documento, senza prezzi, con i disegni grandi e le caselle da spuntare. */
  const stampaLavorazione = async () => {
    const dati = datiStampa();
    const conto = contenutoScheda(dati.righe);
    if (conto.pezzi + conto.altre === 0) { toast({ title: "Niente da lavorare", description: "Questo documento non ha righe.", variant: "destructive" }); return; }
    setOccupato(true);
    try {
      (await creaPdfSchedaLavorazione(await leggiAzienda(), dati)).save(nomeFileSchedaLavorazione(dati));
      toast({
        title: "Scheda di lavorazione scaricata",
        description: conto.pezzi === 0 ? "Questo documento non ha disegni (non nasce da Progettazione): la scheda elenca solo le voci." : `${conto.pezzi} ${conto.pezzi === 1 ? "pezzo" : "pezzi"} con disegno, ${conto.altre} altre voci. Senza prezzi.`,
      });
    } catch (e) { errore(e); } finally { setOccupato(false); }
  };
  const stampa = async () => {
    setOccupato(true);
    try {
      const [azienda, logo, pagaOnline] = await Promise.all([leggiAzienda(), logoAzienda(), pagamentoOnline()]);
      const dati = { ...datiStampa(), pagaOnline };
      (await creaPdfDocumento(azienda, dati, logo)).save(nomeFilePdf(dati));
      if (!azienda.denominazione.trim()) toast({ title: "Dati azienda mancanti", description: "Il PDF è senza intestazione: compila «Dati azienda» in alto a destra." });
    } catch (e) { errore(e); } finally { setOccupato(false); }
  };
  const liberaImpegno = async (chiudi: boolean) => {
    setOccupato(true);
    try { await chiudiImpegno(documento.id, chiudi); await carica(); } catch (e) { errore(e); } finally { setOccupato(false); }
  };
  /** Riga di tessuto su bolla di carico o DDT: la quantità è la somma delle sue pezze. */
  const rigaConPezze = (r: RigaBozza): boolean => {
    if (!conMagazzino || r.tipo_riga !== "articolo" || !r.variante_id) return false;
    const v = varianteById.get(r.variante_id);
    return v ? articoloById.get(v.articolo_id)?.categoria === "tessuto" : false;
  };
  const setPezze = (i: number, pezze: PezzaRiga[]) => {
    const somma = sommaPezze(pezze);
    setRiga(i, { pezze, ...(somma > 0 ? { quantita: somma } : {}) });
  };
  const bozza = documento.stato === "bozza";
  /** Preventivo o conferma d'ordine col numero: si può riaprire e modificare, restando lo stesso documento. */
  const correggibile = puoScrivere && documento.stato === "confermato" && (documento.tipo === "preventivo" || documento.tipo === "ordine");
  const modificabile = puoScrivere && (bozza || (correggibile && inModifica));
  const scelte = anagrafiche.filter((a) => (passivo ? a.is_fornitore : a.is_cliente) || a.id === testata.anagrafica_id);
  const anagrafica = anagrafiche.find((a) => a.id === testata.anagrafica_id) ?? null;
  const intestatario = documento.intestatario ?? anagrafica;
  const eFattura = documento.tipo === "fattura" || documento.tipo === "nota_credito";

  const setT = <K extends keyof Testata>(k: K, v: Testata[K]) => { setTestata((p) => (p ? { ...p, [k]: v } : p)); setModificato(true); };
  // Prodotti collegati: valgono sui documenti di vendita (su quelli di acquisto entra ciò che il fornitore ha spedito davvero).
  const setRiga = (i: number, patch: Partial<RigaBozza>) => {
    setRighe((p) => {
      // i componenti legati in modo assoluto seguono la quantità di quello che si cambia
      const seguono = !passivo && patch.quantita != null && patch.variante_id === undefined ? quantitaAllineate(p, i, patch.quantita, collegamenti) : null;
      return p.map((r, j) => (j === i ? { ...r, ...patch } : seguono?.has(j) && !rigaConPezze(r) ? { ...r, quantita: seguono.get(j)! } : r));
    });
    setModificato(true);
  };
  const aggiungiRiga = (tipo: TipoRiga) => { setRighe((p) => [...p, { ...rigaVuota(tipo === "nota" ? null : aliquotaPredefinita), tipo_riga: tipo }]); setModificato(true); };
  const togliRiga = (i: number) => {
    setRighe((p) => {
      // un bicomponente se ne va tutto insieme: non si toglie un componente solo
      const via = new Set(passivo ? [i] : righeDaTogliereCon(p, i, collegamenti));
      if (via.size > 1) toast({ title: `Tolte ${via.size} righe`, description: "Sono componenti dello stesso prodotto: stanno sempre insieme." });
      return p.filter((_, j) => !via.has(j));
    });
    setModificato(true);
  };
  const spostaRiga = (i: number, delta: number) => {
    setRighe((p) => {
      const j = i + delta;
      if (j < 0 || j >= p.length) return p;
      const copia = [...p];
      [copia[i], copia[j]] = [copia[j], copia[i]];
      return copia;
    });
    setModificato(true);
  };

  azioneTastiera.current = ({ azione, riga }) => {
    if (!modificabile) return;
    if (azione === "nuova-riga") {
      // la nuova riga è dello stesso tipo di quella da cui si arriva
      const tipo = (riga != null ? righe[riga]?.tipo_riga : righe[righe.length - 1]?.tipo_riga) ?? "articolo";
      rigaDaFocalizzare.current = righe.length;
      aggiungiRiga(tipo);
    } else if (azione === "togli-riga" && riga != null && righe[riga]) {
      rigaDaFocalizzare.current = Math.max(0, Math.min(riga, righe.length - 2));
      togliRiga(riga);
    }
  };

  const scegliAnagrafica = (id: string) => {
    const a = anagrafiche.find((x) => x.id === id);
    setTestata((p) => (p ? {
      ...p, anagrafica_id: id, pagamento: p.pagamento ?? a?.pagamento ?? null,
      // la scissione dei pagamenti segue il cliente
      esigibilita_iva: passivo ? p.esigibilita_iva : a?.esigibilita_iva ?? "I",
      // ogni cliente chiama il suo ordine a modo suo: si propone il nome abituale
      ordine_cliente_tipo: passivo ? p.ordine_cliente_tipo : p.ordine_cliente_tipo ?? a?.ordine_cliente_tipo ?? null,
    } : p));
    setModificato(true);
  };

  const scegliVariante = (i: number, varianteId: string) => {
    const v = varianti.find((x) => x.id === varianteId);
    if (!v) return;
    const campi = (x: Variante): Partial<RigaBozza> => {
      const ax = articoloById.get(x.articolo_id);
      const prezzo = passivo ? x.costo_um : x.prezzo_um;
      return {
        variante_id: x.id,
        ...(conMagazzino ? { pezze: [] } : {}),
        // il nostro codice, oppure quello del fornitore se l'articolo o il suo fornitore hanno «usa codice fornitore»
        codice: codiceInDocumento(x, ax, ax?.fornitore_id ? anagrafiche.find((y) => y.id === ax.fornitore_id) : null),
        descrizione: [ax?.nome, ax?.peso_gm2 != null ? `${String(ax.peso_gm2).replace(".", ",")} g/m²` : null, descriviVariante(x)].filter(Boolean).join(" — "),
        um: ax?.um ?? null,
        ...(prezzo != null ? { prezzo_unitario: prezzo } : {}),
      };
    };
    // insieme al prodotto entrano i suoi collegati: i componenti (assoluto) e, per una base, la finitura (relativo)
    const quantita = righe[i]?.quantita || 1;
    const altri = passivo ? [] : daAggiungereCon(v.id, quantita, collegamenti, righe.filter((_, j) => j !== i).map((r) => r.variante_id).filter(Boolean) as string[])
      .map((c) => ({ c, x: varianteById.get(c.variante_id) })).filter((y): y is { c: (typeof y)["c"]; x: Variante } => Boolean(y.x));
    if (altri.length === 0) { setRiga(i, campi(v)); return; }
    setRighe((p) => {
      const nuove = altri.map(({ c, x }) => ({ ...rigaVuota(p[i]?.aliquota_id ?? aliquotaPredefinita), tipo_riga: "articolo" as TipoRiga, sconto_pct: p[i]?.sconto_pct ?? 0, ...campi(x), quantita: c.quantita }));
      return [...p.slice(0, i), { ...p[i], ...campi(v) }, ...nuove, ...p.slice(i + 1)];
    });
    setModificato(true);
    const fissi = altri.filter((y) => y.c.tipo === "assoluto").length;
    toast({
      title: `Aggiunte ${altri.length} righe collegate`,
      description: [fissi > 0 ? `${fissi} ${fissi === 1 ? "componente che sta" : "componenti che stanno"} sempre insieme al prodotto` : null, altri.length > fissi ? `${altri.length - fissi} ${altri.length - fissi === 1 ? "riga che puoi" : "righe che puoi"} togliere` : null].filter(Boolean).join(" · "),
    });
  };

  const salva = async (): Promise<boolean> => {
    const senzaDescrizione = righe.findIndex((r) => !r.descrizione.trim());
    if (senzaDescrizione >= 0) {
      toast({ title: "Riga incompleta", description: `La riga ${senzaDescrizione + 1} non ha descrizione.`, variant: "destructive" });
      return false;
    }
    if (!passivo) {
      const manca = assolutiMancanti(righe, collegamenti)[0];
      if (manca) {
        const nome = (id: string) => { const x = varianteById.get(id); return x ? [articoloById.get(x.articolo_id)?.nome, descriviVariante(x)].filter(Boolean).join(" — ") : "un componente"; };
        toast({ title: "Manca un componente", description: `La riga ${manca.riga + 1} (${nome(manca.variante_id)}) va sempre insieme a «${nome(manca.manca)}»: aggiungilo o togli la riga.`, variant: "destructive" });
        return false;
      }
    }
    setOccupato(true);
    try {
      if (bozza) await salvaBozza(documento.id, testata, righe, idEsistenti);
      else {
        // ha già il numero: resta lo stesso documento, la data e il numero non si toccano da qui
        const { data: _data, ...campi } = testata;
        await modificaConfermato(documento.id, campi, righe);
        toast({ title: "Modifiche salvate", description: `${titoloDocumento(documento)}: è lo stesso documento, aggiornato.` });
      }
      await carica();
      return true;
    } catch (e) { errore(e); return false; } finally { setOccupato(false); }
  };

  const conferma = async () => {
    if (!(await salva())) return;
    if (!confirm(`Confermare il documento? Riceve il numero progressivo e non sarà più modificabile.`)) return;
    setOccupato(true);
    try {
      const d = await confermaDocumento(documento.id);
      toast({ title: "Documento confermato", description: titoloDocumento(d) });
      await carica();
    } catch (e) { errore(e); } finally { setOccupato(false); }
  };

  const annulla = async () => {
    let motivo: string | null = null;
    if (bozza) {
      if (!confirm("Scartare questa bozza? Esce dall'elenco ma resta nello storico.")) return;
    } else {
      motivo = await askText(`Annullare ${titoloDocumento(documento)}? Il documento resta in archivio come annullato.\n\nMotivo (facoltativo):`);
      if (motivo === null) return;
    }
    setOccupato(true);
    try {
      await annullaDocumento(documento.id, motivo?.trim() || null);
      toast({ title: bozza ? "Bozza scartata" : "Documento annullato" });
      if (bozza) onBack(); else await carica();
    } catch (e) { errore(e); } finally { setOccupato(false); }
  };

  const trasforma = async (tipo: TipoDocumento) => {
    setOccupato(true);
    try {
      const nuovoId = await trasformaDocumento(documento.id, tipo);
      toast({ title: `${TIPO_LABEL[tipo]} creato in bozza` });
      onApri(nuovoId, tipo);
    } catch (e) { errore(e); } finally { setOccupato(false); }
  };

  const indietro = () => {
    if (modificato && !confirm("Ci sono modifiche non salvate. Uscire senza salvare?")) return;
    onBack();
  };

  const campoTesto = (k: "oggetto" | "riferimento_esterno" | "produzione" | "ordine_cliente_tipo" | "pagamento" | "destinazione" | "causale_trasporto" | "aspetto_beni" | "vettore" | "porto", etichetta: string, placeholder?: string) => (
    <div>
      <Label>{etichetta}</Label>
      <Input value={testata[k] ?? ""} disabled={!modificabile} placeholder={placeholder} onChange={(e) => setT(k, testoOppureNull(e.target.value))} />
    </div>
  );
  const campoData = (k: "data_esterna" | "consegna_prevista", etichetta: string) => (
    <div>
      <Label>{etichetta}</Label>
      <Input type="date" value={testata[k] ?? ""} disabled={!modificabile} onChange={(e) => setT(k, e.target.value || null)} />
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Barra del documento */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Button size="sm" variant="ghost" data-esc onClick={indietro} title="Chiude questa scheda di lavoro e torna all'elenco (Esc)"><ArrowLeft className="w-4 h-4 mr-1" /> Chiudi</Button>
          <h2 className="font-display text-xl font-semibold truncate">{titoloDocumento(documento)}</h2>
          <Badge variant={STATO_VARIANT[documento.stato]}>{documento.stato}</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {modificabile && bozza && (
            <>
              <Button size="sm" variant="outline" data-f10 disabled={occupato || !modificato} onClick={() => salva()}>
                {occupato ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Save className="w-4 h-4 mr-1" />}Salva bozza
              </Button>
              <Button size="sm" data-f10 disabled={occupato} onClick={conferma}><Check className="w-4 h-4 mr-1" /> Conferma</Button>
            </>
          )}
          {correggibile && !inModifica && (
            <Button size="sm" disabled={occupato} onClick={() => setInModifica(true)} title="Modifica questo documento: note, righe, prezzi. Resta lo stesso, con lo stesso numero">
              <Pencil className="w-4 h-4 mr-1" /> Modifica
            </Button>
          )}
          {correggibile && inModifica && (
            <>
              <Button size="sm" data-f10 disabled={occupato || !modificato} onClick={() => salva()}>
                {occupato ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Save className="w-4 h-4 mr-1" />}Salva modifiche
              </Button>
              <Button size="sm" variant="outline" disabled={occupato} onClick={() => void carica()}>Annulla modifiche</Button>
            </>
          )}
          {documento.design_draft_id && (documento.tipo === "preventivo" || documento.tipo === "ordine") && (
            <Button size="sm" variant="outline" disabled={occupato} onClick={apriProgettazione} title="Apre la scheda di Progettazione da cui è nato questo preventivo">
              <PencilRuler className="w-4 h-4 mr-1" /> Modifica in Progettazione
            </Button>
          )}
          <Button size="sm" variant="outline" data-stampa disabled={occupato} onClick={stampa}><Printer className="w-4 h-4 mr-1" /> Stampa PDF</Button>
          {(documento.tipo === "ordine" || documento.tipo === "preventivo") && (
            <Button size="sm" variant="outline" disabled={occupato} onClick={stampaLavorazione} title="Per la produzione: disegni, lavorazioni e materiali, senza prezzi">
              <Hammer className="w-4 h-4 mr-1" /> Scheda di lavorazione
            </Button>
          )}
          {!passivo && <Button size="sm" variant="outline" data-email disabled={occupato} onClick={preparaEmail}><Mail className="w-4 h-4 mr-1" /> Invia per email</Button>}
          {!passivo && <Button size="sm" variant="outline" data-whatsapp disabled={occupato} onClick={() => preparaWhatsApp()} title="Carica il PDF e apre WhatsApp con il messaggio già scritto"><MessageCircle className="w-4 h-4 mr-1" /> WhatsApp</Button>}
          {eFattura && documento.stato !== "annullato" && (
            <Button size="sm" variant="outline" onClick={() => setFatturaElettronica(true)}><FileCode2 className="w-4 h-4 mr-1" /> Fattura elettronica</Button>
          )}
          {documento.tipo === "fattura_fornitore" && documento.stato === "confermato" && fornitoreEstero && (
            <Button size="sm" variant="outline" onClick={() => setAutofattura(true)} title="Acquisto dall'estero: crea l'autofattura elettronica (TD17, TD18, TD19) da inviare allo SDI">
              <FileCode2 className="w-4 h-4 mr-1" /> Autofattura
            </Button>
          )}
          {puoScrivere && (documento.tipo === "ordine" || documento.tipo === "preventivo") && documento.stato === "confermato" && documento.design_draft_id && (
            <Button size="sm" variant="outline" disabled={occupato} onClick={alFlow} title={documento.tipo === "preventivo" ? "Manda il lavoro al Flow: la conferma d'ordine nasce da sola, col numero automatico" : "Apre la scheda di Progettazione di questo ordine e l'invio al Flow"}>
              <Workflow className="w-4 h-4 mr-1" /> Manda al Flow
            </Button>
          )}
          {puoScrivere && documento.stato === "confermato" && TRASFORMAZIONI[documento.tipo].length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" data-trasforma disabled={occupato}>
                  <ArrowRight className="w-4 h-4 mr-1" /> Trasforma in
                  <ChevronDown className="w-4 h-4 ml-2" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-w-[calc(100vw-2rem)]">
                {TRASFORMAZIONI[documento.tipo].map((t) => (
                  <DropdownMenuItem key={t} disabled={occupato} onSelect={() => trasforma(t)}>
                    <ArrowRight className="w-4 h-4 mr-2 shrink-0" /> {TIPO_LABEL[t]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {puoScrivere && documento.stato !== "annullato" && (
            <Button size="sm" variant="ghost" disabled={occupato} onClick={annulla}><Ban className="w-4 h-4 mr-1" /> {bozza ? "Scarta bozza" : "Annulla"}</Button>
          )}
        </div>
      </div>

      {(() => {
        // Si capisce subito se il documento è già partito, e da qui si torna alla scheda di Progettazione
        if (passivo || documento.stato !== "confermato") return null;
        const invio = statoInvio(inviate);
        const daProgettazione = Boolean(documento.design_draft_id) && (documento.tipo === "preventivo" || documento.tipo === "ordine");
        if (invio.stato === "mai" && suWhatsApp.length === 0 && documento.tipo !== "preventivo" && !daProgettazione) return null;
        const partito = invio.stato === "inviato";
        return (
          <div role="status" data-testid="stato-invio"
            className={`flex flex-wrap items-center gap-x-4 gap-y-2 text-sm border-2 rounded-sm px-3 py-2 ${partito ? "border-primary/50 bg-primary/5" : "border-ink/20 bg-paper"}`}>
            <div className="min-w-0 flex-1 space-y-0.5">
              {invio.stato === "inviato" && (
                <p className="flex items-center gap-1.5 font-semibold">
                  <MailCheck className="w-4 h-4 shrink-0 text-primary" />
                  <span>Inviato per email il {quandoInvio(invio.quando)} a {invio.destinatari.join(", ")}{invio.volte > 1 ? ` (inviato ${invio.volte} volte)` : ""}</span>
                </p>
              )}
              {invio.stato === "non_riuscito" && (
                <p className="flex items-center gap-1.5 font-semibold text-destructive">
                  <Mail className="w-4 h-4 shrink-0" />
                  <span>Email non partita: l'ultimo tentativo del {quandoInvio(invio.quando)} non è riuscito{invio.errore ? ` (${invio.errore})` : ""}</span>
                </p>
              )}
              {suWhatsApp.length > 0 && (
                <p className="flex items-center gap-1.5">
                  <MessageCircle className="w-4 h-4 shrink-0" />
                  <span>{suWhatsApp[0].stato === "aperto"
                    ? `Inviato su WhatsApp il ${quandoInvio(suWhatsApp[0].quando)} a ${numeroLeggibile(suWhatsApp[0].numero!)}`
                    : `Messaggio WhatsApp preparato il ${quandoInvio(suWhatsApp[0].quando)}, chat non aperta`}</span>
                </p>
              )}
              {invio.stato === "mai" && suWhatsApp.length === 0 && (
                <p className="text-muted-foreground">Non ancora inviato al cliente.</p>
              )}
            </div>
            {daProgettazione && (
              <Button size="sm" variant={partito ? "default" : "outline"} disabled={occupato} onClick={apriProgettazione}>
                <PencilRuler className="w-4 h-4 mr-1" /> Torna a Progettazione
              </Button>
            )}
            {(inviate.length > 0 || suWhatsApp.length > 0) && (
              <div data-testid="cronologia-invii" className="basis-full grid gap-4 md:grid-cols-2 border-t border-ink/15 pt-2">
                <section aria-label="Cronologia email">
                  <h3 className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-muted-foreground mb-1"><Mail className="w-3.5 h-3.5" /> Email ({inviate.length})</h3>
                  {inviate.length === 0 ? <p className="text-xs text-muted-foreground">Nessun invio per email.</p> : (
                    <table className="w-full text-xs">
                      <thead className="sr-only"><tr><th>Data</th><th>Destinatario</th><th>Stato</th></tr></thead>
                      <tbody>
                        {inviate.map((e) => (
                          <tr key={e.id} className="border-t border-ink/10 align-top">
                            <td className="py-1 pr-2 whitespace-nowrap tabular-nums">{quandoInvio(e.creato_il)}</td>
                            <td className="py-1 pr-2 break-all">{[...e.destinatari, ...(e.copia ?? []).map((c) => `cc ${c}`)].join(", ")}</td>
                            <td className={`py-1 whitespace-nowrap font-semibold ${e.esito === "errore" ? "text-destructive" : "text-primary"}`} title={e.errore ?? undefined}>
                              {e.esito === "errore" ? "Non partita" : "Inviata"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </section>
                <section aria-label="Cronologia WhatsApp">
                  <h3 className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-muted-foreground mb-1"><MessageCircle className="w-3.5 h-3.5" /> WhatsApp ({suWhatsApp.length})</h3>
                  {suWhatsApp.length === 0 ? <p className="text-xs text-muted-foreground">Nessun invio su WhatsApp.</p> : (
                    <table className="w-full text-xs">
                      <thead className="sr-only"><tr><th>Data</th><th>Destinatario</th><th>Stato</th></tr></thead>
                      <tbody>
                        {suWhatsApp.map((w, i) => (
                          <tr key={i} className="border-t border-ink/10 align-top">
                            <td className="py-1 pr-2 whitespace-nowrap tabular-nums">{quandoInvio(w.quando)}</td>
                            <td className="py-1 pr-2">{w.numero ? numeroLeggibile(w.numero) : "—"}</td>
                            <td className={`py-1 whitespace-nowrap font-semibold ${w.stato === "aperto" ? "text-primary" : "text-muted-foreground"}`}>
                              {w.stato === "aperto" ? (w.canale === "api" ? "Inviato dal Gestionale (col PDF allegato)" : w.canale === "web" ? "Inviato da WhatsApp Web" : "Inviato da WhatsApp") : "Solo preparato"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </section>
              </div>
            )}
          </div>
        );
      })()}

      {documento.stato === "annullato" && (
        <p className="text-sm border-2 border-destructive/40 bg-destructive/5 rounded-sm px-3 py-2">
          Documento annullato{documento.motivo_annullamento ? `: ${documento.motivo_annullamento}` : "."}
        </p>
      )}
      {bozza && (documento.tipo === "fattura" || documento.tipo === "nota_credito") && (
        <p className="text-sm border-2 border-ink/20 bg-paper rounded-sm px-3 py-2 text-muted-foreground">
          Fatture e note di credito qui restano bozze fino all'attivazione dell'invio allo SDI: quelle valide partono ancora dal sistema precedente.
        </p>
      )}
      {documento.tipo === "ordine" && documento.stato === "confermato" && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm border-2 border-ink/20 bg-paper rounded-sm px-3 py-2 text-muted-foreground">
          <span>
            {documento.impegno_chiuso_il
              ? "Il materiale di questa conferma d'ordine è stato liberato a mano: non risulta più impegnato."
              : "Le righe «Articolo» impegnano il materiale senza scaricarlo. L'impegno si chiude da solo quando il DDT o la fattura accompagnatoria vengono confermati."}
          </span>
          {puoScrivere && (
            <Button size="sm" variant="outline" disabled={occupato} onClick={() => liberaImpegno(!documento.impegno_chiuso_il)}>
              {documento.impegno_chiuso_il ? "Rimetti l'impegno" : "Libera il materiale"}
            </Button>
          )}
        </div>
      )}
      {bozza && documento.tipo === "ordine" && (
        <p className="text-sm border-2 border-ink/20 bg-paper rounded-sm px-3 py-2 text-muted-foreground">
          Alla conferma le righe «Articolo» impegnano il materiale: resta a magazzino ma non è più disponibile per altri. Lo scarico avviene con il DDT o con la fattura accompagnatoria.
        </p>
      )}
      {bozza && conMagazzino && (
        <p className="text-sm border-2 border-ink/20 bg-paper rounded-sm px-3 py-2 text-muted-foreground">
          {documento.tipo === "bolla_carico"
            ? "Alla conferma le righe «Articolo» caricano il magazzino: per i tessuti nasce una pezza per ogni riga del dettaglio, con il suo bagno."
            : "Alla conferma le righe «Articolo» scaricano il magazzino: per i tessuti dalle pezze indicate nel dettaglio."}
          {" "}Le altre righe non muovono giacenze.
        </p>
      )}
      <PercorsoDocumenti id={documento.id} nodi={famiglia} onApri={onApri} />
      {documento.stato !== "annullato" && <PagamentoOnlineDocumento documentoId={documento.id} tipo={documento.tipo} numero={documento.numero} daPagare={daPagareDi(datiStampa())} aggiorna={giroPagamento} />}

      {/* Testata */}
      <section className="border-2 border-ink/20 bg-paper rounded-sm p-4 grid gap-3">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div>
            <Label>Data</Label>
            <Input type="date" value={testata.data} disabled={!modificabile || !bozza} title={bozza ? undefined : "Numero e data si correggono da Progettazione, barra Documenti › Cambia"} onChange={(e) => e.target.value && setT("data", e.target.value)} />
          </div>
          <div className="md:col-span-2">
            <Label>{passivo ? "Fornitore" : "Cliente"}</Label>
            {modificabile || bozza ? (
              <div className="flex gap-2">
                <AnagraficaPicker anagrafiche={scelte} valore={testata.anagrafica_id} disabled={!modificabile} onSelect={scegliAnagrafica} />
                {modificabile && (
                  <Button variant="outline" size="icon" title={passivo ? "Nuovo fornitore" : "Nuovo cliente"} onClick={() => setNuovaAnagrafica(true)}>
                    <UserPlus className="w-4 h-4" />
                  </Button>
                )}
              </div>
            ) : (
              <Input value={intestatario?.ragione_sociale ?? ""} disabled />
            )}
          </div>
          <div>
            <Label>Pagamento</Label>
            {modificabile && condizioni.length > 0 ? (
              <Select
                value={testata.condizione_pagamento_id ?? "__libero"}
                onValueChange={(v) => {
                  const c = condizioni.find((x) => x.id === v);
                  setTestata((p) => (p ? { ...p, condizione_pagamento_id: c ? c.id : null, pagamento: c ? c.descrizione : p.pagamento } : p));
                  setModificato(true);
                }}
              >
                <SelectTrigger aria-label="Condizione di pagamento"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__libero">Testo libero / a vista</SelectItem>
                  {condizioni.map((c) => <SelectItem key={c.id} value={c.id}>{c.descrizione}</SelectItem>)}
                </SelectContent>
              </Select>
            ) : null}
            {(!modificabile || condizioni.length === 0 || !testata.condizione_pagamento_id) && (
              <Input className={modificabile && condizioni.length > 0 ? "mt-1.5" : undefined} value={testata.pagamento ?? ""} disabled={!modificabile} placeholder="Condizioni di pagamento" onChange={(e) => setT("pagamento", testoOppureNull(e.target.value))} />
            )}
          </div>
        </div>
        {intestatario && (
          <p className="text-xs text-muted-foreground">
            {[intestatario.indirizzo, [intestatario.cap, intestatario.citta, intestatario.provincia].filter(Boolean).join(" ")].filter(Boolean).join(", ")}
            {intestatario.partita_iva ? ` · P.IVA ${intestatario.partita_iva}` : ""}
            {intestatario.codice_sdi ? ` · SDI ${intestatario.codice_sdi}` : ""}
          </p>
        )}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="md:col-span-2">{campoTesto("oggetto", "Oggetto")}</div>
          {passivo ? (
            <>
              {campoTesto("riferimento_esterno", "Numero documento fornitore")}
              {campoData("data_esterna", "Data documento fornitore")}
            </>
          ) : (
            <>
              {campoTesto("produzione", "Produzione", "nome dello spettacolo")}
              {documento.tipo === "preventivo" && (
                <div>
                  <Label>Validità (giorni)</Label>
                  <Input type="number" min={0} value={testata.validita_giorni ?? ""} disabled={!modificabile} onChange={(e) => setT("validita_giorni", interoOppureNull(e.target.value))} />
                </div>
              )}
              {documento.tipo === "ordine" && campoData("consegna_prevista", "Consegna prevista")}
            </>
          )}
        </div>
        {!passivo && (
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            {campoTesto("ordine_cliente_tipo", "Ordine del cliente: nome", "OP, RdA, OC, Ord.…")}
            {campoTesto("riferimento_esterno", "Numero", "es. 4500123")}
            {campoData("data_esterna", "Data")}
            <div>
              <Label>CIG</Label>
              <Input value={testata.cig ?? ""} disabled={!modificabile} placeholder="gare e appalti" onChange={(e) => setT("cig", testoOppureNull(e.target.value.toUpperCase()))} />
            </div>
            <div>
              <Label>CUP</Label>
              <Input value={testata.cup ?? ""} disabled={!modificabile} onChange={(e) => setT("cup", testoOppureNull(e.target.value.toUpperCase()))} />
            </div>
          </div>
        )}
        {passivo && (
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="md:col-span-2">{campoTesto("produzione", "Produzione", "nome dello spettacolo")}</div>
          </div>
        )}
        {percorso.length > 0 && (
          <div>
            <Label>Riferimenti</Label>
            <p className="text-sm border border-input rounded-md bg-muted/40 px-3 py-2">{testoPercorso(percorso) || "nasce da un documento ancora in bozza"}</p>
          </div>
        )}
        {eFattura && (
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <Label>IVA</Label>
              <Select value={testata.esigibilita_iva} disabled={!modificabile} onValueChange={(v) => setT("esigibilita_iva", v as Testata["esigibilita_iva"])}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="I">Normale</SelectItem>
                  <SelectItem value="S">Scissione dei pagamenti</SelectItem>
                  <SelectItem value="D">Esigibilità differita</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <label className="flex items-center gap-2 text-sm self-end pb-2">
              <Switch checked={testata.bollo_virtuale} disabled={!modificabile} onCheckedChange={(v) => setT("bollo_virtuale", v)} /> Bollo virtuale 2 €
            </label>
            {documento.tipo === "fattura" && (
              <label className="flex items-center gap-2 text-sm self-end pb-2 md:col-span-2" title={nasceDaDdt ? "Nasce da un DDT, che ha già scaricato il magazzino" : undefined}>
                <Switch checked={testata.accompagnatoria} disabled={!modificabile || nasceDaDdt} onCheckedChange={setAccompagnatoria} /> Fattura accompagnatoria (scarica il magazzino)
              </label>
            )}
          </div>
        )}
        {eFattura && testata.esigibilita_iva === "S" && (
          <p className="text-xs text-muted-foreground">
            Scissione dei pagamenti: l'IVA resta in fattura ma la versa il cliente. Si incassa l'imponibile, {eur(totali.imponibile)}: lo scadenzario parte da questa cifra.
          </p>
        )}
        {documento.tipo === "ddt" && (
          <>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="md:col-span-2">{campoTesto("destinazione", "Destinazione (se diversa dalla sede)")}</div>
              {campoTesto("causale_trasporto", "Causale del trasporto", "Vendita")}
              {campoTesto("aspetto_beni", "Aspetto dei beni", "Rotoli, colli…")}
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div>
                <Label>Colli</Label>
                <Input type="number" min={0} value={testata.colli ?? ""} disabled={!modificabile} onChange={(e) => setT("colli", interoOppureNull(e.target.value))} />
              </div>
              <div>
                <Label>Peso (kg)</Label>
                <Input type="number" min={0} step="any" value={testata.peso_kg ?? ""} disabled={!modificabile} onChange={(e) => setT("peso_kg", e.target.value === "" ? null : numero(e.target.value))} />
              </div>
              {campoTesto("vettore", "Trasporto a cura di", "Mittente, destinatario, vettore…")}
              {campoTesto("porto", "Porto", "Franco, assegnato")}
            </div>
          </>
        )}
      </section>

      {/* Righe */}
      <section className="border-2 border-ink/20 bg-paper rounded-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-ink/10">
          <h3 className="font-display text-lg font-semibold">Righe</h3>
          {modificabile && (
            <div className="flex flex-wrap gap-1.5">
              {(["articolo", "lavorazione", "libera", "nota"] as TipoRiga[]).map((t) => (
                <Button key={t} size="sm" variant="outline" onClick={() => aggiungiRiga(t)}><Plus className="w-4 h-4 mr-1" /> {TIPO_RIGA_LABEL[t]}</Button>
              ))}
            </div>
          )}
        </div>
        {righe.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground text-center">Nessuna riga.</p>
        ) : (
          <div className="overflow-x-auto">
            <div className="min-w-[1090px]">
              <div className="grid items-center gap-1.5 px-4 py-2 border-b border-ink/10 text-[11px] uppercase tracking-wider text-muted-foreground" style={{ gridTemplateColumns: COLONNE_RIGHE }}>
                <span>N.</span>
                <span>Tipo</span>
                <span>Da magazzino</span>
                <span>Descrizione</span>
                <span>UM</span>
                <span className="text-right">Quantità</span>
                <span className="text-right">Prezzo unit.</span>
                <span className="text-right">Sconto %</span>
                <span>IVA</span>
                <span className="text-right">Importo</span>
                <span />
              </div>
              <div className="divide-y divide-ink/10" data-righe-modificabili={modificabile ? "" : undefined}>
                {righe.map((r, i) => {
                  const nota = r.tipo_riga === "nota";
                  const daMagazzino = r.tipo_riga === "articolo";
                  return (
                    <div key={r.id ?? `nuova-${i}`} data-riga={i} className="px-4 py-2 grid gap-2 focus-within:bg-muted/40">
                      <div className="grid items-center gap-1.5" style={{ gridTemplateColumns: COLONNE_RIGHE }}>
                        <span className="font-mono text-xs text-muted-foreground">{i + 1}</span>
                        <Badge variant="outline" className="justify-self-start">{TIPO_RIGA_LABEL[r.tipo_riga]}</Badge>
                        {daMagazzino && (
                          <SceltaVariante valore={r.variante_id ?? null} varianti={varianti} articoloById={articoloById} disabled={!modificabile} onScelta={(v) => scegliVariante(i, v)} />
                        )}
                        <Input
                          value={r.descrizione} disabled={!modificabile} aria-label="Descrizione"
                          placeholder={nota ? "Testo della nota" : "Descrizione"}
                          style={{ gridColumn: nota ? "3 / span 8" : daMagazzino ? undefined : "3 / span 2" }}
                          onChange={(e) => setRiga(i, { descrizione: e.target.value })}
                        />
                        {!nota && (
                          <>
                            <Input value={r.um ?? ""} disabled={!modificabile} aria-label="Unità di misura" onChange={(e) => setRiga(i, { um: testoOppureNull(e.target.value) })} />
                            <Input type="number" step="any" value={r.quantita} disabled={!modificabile || rigaConPezze(r)} title={rigaConPezze(r) ? "Somma delle pezze indicate sotto" : undefined} aria-label="Quantità" className="text-right" onChange={(e) => setRiga(i, { quantita: numero(e.target.value) })} />
                            <div className="min-w-0">
                              <Input type="number" step="any" value={r.prezzo_unitario} disabled={!modificabile} aria-label="Prezzo unitario" className="text-right" onChange={(e) => setRiga(i, { prezzo_unitario: numero(e.target.value) })} />
                              {(() => {
                                // tessuti con due prezzi: si sceglie se la riga è a pezza intera o al taglio
                                const vx = !passivo && modificabile && r.variante_id ? varianteById.get(r.variante_id) : undefined;
                                if (!vx || vx.prezzo_taglio_um == null || vx.prezzo_um == null) return null;
                                return (
                                  <div className="mt-0.5 flex gap-0.5" data-pezza-taglio>
                                    {([["Pezza", vx.prezzo_um], ["Taglio", vx.prezzo_taglio_um]] as const).map(([nome, val]) => (
                                      <button key={nome} type="button" title={`Prezzo ${nome === "Pezza" ? "a pezza intera" : "al taglio"}: ${val}`}
                                        className={`flex-1 rounded-sm border px-1 text-[10px] font-semibold leading-4 ${Number(r.prezzo_unitario) === val ? "border-dept bg-dept text-white" : "border-ink/20 bg-muted text-muted-foreground"}`}
                                        onClick={() => setRiga(i, { prezzo_unitario: val })}>{nome}</button>
                                    ))}
                                  </div>
                                );
                              })()}
                            </div>
                            <Input type="number" step="any" min={0} max={100} value={r.sconto_pct} disabled={!modificabile} aria-label="Sconto percentuale" className="text-right" onChange={(e) => setRiga(i, { sconto_pct: Math.min(100, Math.max(0, numero(e.target.value))) })} />
                            <Select value={r.aliquota_id ?? ""} disabled={!modificabile} onValueChange={(v) => setRiga(i, { aliquota_id: v })}>
                              <SelectTrigger aria-label="Aliquota IVA"><SelectValue placeholder="—" /></SelectTrigger>
                              <SelectContent>
                                {aliquote.map((a) => <SelectItem key={a.id} value={a.id}>{a.descrizione}</SelectItem>)}
                              </SelectContent>
                            </Select>
                            <span className="text-right tabular-nums font-semibold">{eur(importoRiga(r))}</span>
                          </>
                        )}
                        <div className="flex justify-end" style={{ gridColumn: 11 }}>
                          {modificabile && (
                            <>
                              <Button size="icon" variant="ghost" className="h-7 w-7" title="Sposta su" disabled={i === 0} onClick={() => spostaRiga(i, -1)}><ArrowUp className="w-4 h-4" /></Button>
                              <Button size="icon" variant="ghost" className="h-7 w-7" title="Sposta giù" disabled={i === righe.length - 1} onClick={() => spostaRiga(i, 1)}><ArrowDown className="w-4 h-4" /></Button>
                              <Button size="icon" variant="ghost" className="h-7 w-7" title="Togli riga" onClick={() => togliRiga(i)}><Trash2 className="w-4 h-4" /></Button>
                            </>
                          )}
                        </div>
                      </div>
                      {rigaConPezze(r) && (
                        <div className="grid gap-1.5" style={{ gridTemplateColumns: COLONNE_RIGHE }}>
                          <div style={{ gridColumn: "3 / span 8" }}>
                            <PezzeRiga
                              carico={documento.tipo === "bolla_carico"}
                              pezze={r.pezze ?? []}
                              disponibili={r.variante_id ? pezzeMagazzino[r.variante_id] : undefined}
                              modificabile={modificabile}
                              onChange={(pezze) => setPezze(i, pezze)}
                            />
                          </div>
                        </div>
                      )}
                      {(r.tipo_riga === "lavorazione" || r.dettagli) && (
                        <div className="grid gap-1.5" style={{ gridTemplateColumns: COLONNE_RIGHE }}>
                          <Textarea
                            rows={2} value={r.dettagli ?? ""} disabled={!modificabile} aria-label="Specifiche della lavorazione"
                            style={{ gridColumn: "3 / span 8" }}
                            placeholder="Specifiche della lavorazione: misure finite, orli, occhielli, finiture…"
                            onChange={(e) => setRiga(i, { dettagli: testoOppureNull(e.target.value) })}
                          />
                        </div>
                      )}
                      {conDisegno(documento.tipo) && leggiSchede(r.schede_tecniche).length > 0 && (
                        <div className="grid gap-1.5" style={{ gridTemplateColumns: COLONNE_RIGHE }}>
                          <div style={{ gridColumn: "3 / span 8" }}><SchedeTecnicheRiga schede={leggiSchede(r.schede_tecniche)} /></div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Note e totali */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <section className="md:col-span-2 border-2 border-ink/20 bg-paper rounded-sm p-4 grid gap-3">
          <div>
            <Label>Note (stampate sul documento)</Label>
            <Textarea rows={3} value={testata.note ?? ""} disabled={!modificabile} onChange={(e) => setT("note", testoOppureNull(e.target.value))} />
          </div>
          <div>
            <Label>Note interne (non stampate)</Label>
            <Textarea rows={2} value={testata.note_interne ?? ""} disabled={!modificabile} onChange={(e) => setT("note_interne", testoOppureNull(e.target.value))} />
          </div>
        </section>
        <section className="border-2 border-ink/20 bg-paper rounded-sm p-4 text-sm space-y-1.5 self-start">
          <div className="flex justify-between"><span>Imponibile</span><span className="tabular-nums">{eur(modificato ? totali.imponibile : documento.imponibile)}</span></div>
          {!modificato && iva.map((r) => (
            <div key={r.aliquota_id} className="flex justify-between text-muted-foreground">
              <span>{r.descrizione} su {eur(r.imponibile)}</span><span className="tabular-nums">{eur(r.imposta)}</span>
            </div>
          ))}
          <div className="flex justify-between"><span>IVA</span><span className="tabular-nums">{eur(modificato ? totali.imposta : documento.imposta)}</span></div>
          <div className="flex justify-between border-t border-ink/20 pt-2 font-display text-lg font-semibold">
            <span>Totale</span><span className="tabular-nums">{eur(modificato ? totali.totale : documento.totale)}</span>
          </div>
          {modificato && <p className="text-xs text-muted-foreground pt-1">Anteprima: i totali definitivi si aggiornano al salvataggio.</p>}
          {bozza && generaScadenze(documento.tipo) && (modificato ? totali.totale : documento.totale) !== 0 && (
            <div className="border-t border-ink/20 pt-2 mt-2">
              <div className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">Scadenze alla conferma</div>
              {anteprimaScadenze(
                (modificato ? totali.totale : documento.totale) * (documento.tipo === "nota_credito" ? -1 : 1),
                (passivo ? testata.data_esterna : null) ?? testata.data,
                condizioni.find((c) => c.id === testata.condizione_pagamento_id) ?? null,
              ).map((r, i) => (
                <div key={i} className="flex justify-between text-muted-foreground">
                  <span>{fmtData(r.data)}</span><span className="tabular-nums">{eur(r.importo)}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <AnagraficaDialog
        open={nuovaAnagrafica} anagrafica={null} predefinito={passivo ? "fornitore" : "cliente"}
        onOpenChange={setNuovaAnagrafica}
        onSaved={(a) => { onAnagraficheChanged(); setTestata((p) => (p ? { ...p, anagrafica_id: a.id, pagamento: p.pagamento ?? a.pagamento } : p)); setModificato(true); }}
      />
      <InviaEmailDialog email={email} creaPdf={pdfPerEmail}
        onInviata={(a) => { emailPartita.current = `Email inviata a ${a.join(", ")}`; }}
        onClose={() => {
          setEmail(null); caricaInvii();
          const dopoWhatsApp = modoInvio.current === "entrambi" && !whatsappFatto.current;
          if (dopoWhatsApp) { whatsappFatto.current = true; void preparaWhatsApp(true); }
          else if (emailPartita.current) { setInviato([emailPartita.current]); emailPartita.current = null; }
        }} />
      <InviaWhatsAppDialog invio={whatsapp}
        onInviato={(numero) => { setInviato([emailPartita.current, `Messaggio WhatsApp inviato a ${numeroLeggibile(numero)}`].filter((x): x is string => !!x)); emailPartita.current = null; }}
        onClose={() => {
          setWhatsapp(null); caricaInvii();
          // WhatsApp chiuso senza inviare, ma l'email di prima era partita: lo si dice comunque
          if (emailPartita.current) { setInviato([emailPartita.current]); emailPartita.current = null; }
        }} />
      <Dialog open={!!inviato} onOpenChange={(o) => { if (!o) setInviato(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle className="flex items-center gap-2 text-emerald-800"><MailCheck className="w-6 h-6" /> Documento inviato</DialogTitle></DialogHeader>
          <ul className="text-sm space-y-1">{(inviato ?? []).map((r) => <li key={r} className="flex gap-2"><Check className="w-4 h-4 mt-0.5 shrink-0 text-emerald-700" />{r}</li>)}</ul>
          <p className="text-xs text-muted-foreground">Resta scritto in alto sul documento, con data e ora: se lo riapri vedi subito che è già partito.</p>
          <DialogFooter><Button autoFocus data-f10 onClick={() => setInviato(null)}>Va bene</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <AutofatturaDialog
        onClose={() => setAutofattura(false)}
        fattura={autofattura ? {
          documentoId: documento.id,
          fornitore: {
            ragione_sociale: documento.intestatario?.ragione_sociale ?? schedaFornitore?.ragione_sociale ?? "", nazione: nazioneFornitore,
            partita_iva: documento.intestatario?.partita_iva ?? schedaFornitore?.partita_iva ?? null,
            indirizzo: documento.intestatario?.indirizzo ?? schedaFornitore?.indirizzo ?? null, citta: documento.intestatario?.citta ?? schedaFornitore?.citta ?? null,
          },
          numero: documento.riferimento_esterno ?? "", data: documento.data_esterna ?? documento.data ?? "",
          righe: righe.filter((r) => r.tipo_riga !== "nota").map((r) => ({ descrizione: r.descrizione, imponibile: Math.round(importoRiga(r) * 100) / 100 })),
        } : null}
      />
      <FatturaElettronicaDialog
        onClose={() => setFatturaElettronica(false)}
        fattura={fatturaElettronica && eFattura ? {
          tipo: documento.tipo as "fattura" | "nota_credito", numero: documento.numero, anno: documento.anno, serie: documento.serie,
          data: testata.data, oggetto: testata.oggetto, riferimento_esterno: testata.riferimento_esterno, data_esterna: testata.data_esterna,
          cig: testata.cig, cup: testata.cup, esigibilita_iva: testata.esigibilita_iva, bollo_virtuale: testata.bollo_virtuale,
          cliente: intestatario ?? {}, righe, aliquote,
          condizione: condizioni.find((c) => c.id === testata.condizione_pagamento_id) ?? null,
          produzione: testata.produzione, ordine_cliente_tipo: testata.ordine_cliente_tipo, documento_id: documento.id,
        } : null}
      />
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Elenco documenti                                                    */
/* ------------------------------------------------------------------ */
const DocumentiTab = ({ anagrafiche, aliquote, condizioni, articoli, varianti, puoScrivere, onAnagraficheChanged, documentoIniziale, richiestaApertura, inviaSubito, onInvioAperto }: {
  anagrafiche: Anagrafica[];
  aliquote: AliquotaIva[];
  condizioni: CondizionePagamento[];
  articoli: Articolo[];
  varianti: Variante[];
  puoScrivere: boolean;
  onAnagraficheChanged: () => void;
  /** Documento da aprire subito (es. arrivando da Progettazione). */
  documentoIniziale?: string | null;
  /** cambia a ogni richiesta di apertura, anche dello stesso documento */
  richiestaApertura?: number;
  inviaSubito?: ModoInvio | null;
  onInvioAperto?: () => void;
}) => {
  const [tipo, setTipo] = useState<TipoDocumento>("preventivo");
  /** l'ultimo tipo guardato in ogni famiglia: tornando in Entrata o in Uscita si ritrova quello */
  // Entrata › «Da associare»: le fatture arrivate di fornitori che hanno DDT senza fattura
  const [vistaAssociare, setVistaAssociare] = useState(false);
  const [quanteDaAssociare, setQuanteDaAssociare] = useState(0);
  useEffect(() => { void fattureDaAssociare().then((l) => setQuanteDaAssociare(l?.length ?? 0)).catch(() => undefined); }, []);
  const ultimoPerFamiglia = useRef<{ entrata: TipoDocumento; uscita: TipoDocumento }>({ entrata: "bolla_carico", uscita: "preventivo" });
  ultimoPerFamiglia.current[isPassivo(tipo) ? "entrata" : "uscita"] = tipo;
  const [documenti, setDocumenti] = useState<Documento[]>([]);
  const [loading, setLoading] = useState(true);
  // Schede di lavoro: più documenti aperti insieme, ognuno nella sua linguetta. `aperto` è quello che si vede (null = l'elenco).
  const [schede, setSchede] = useState<{ id: string; titolo: string }[]>(() => (documentoIniziale ? [{ id: documentoIniziale, titolo: "Documento" }] : []));
  const [aperto, setApertoGrezzo] = useState<string | null>(documentoIniziale ?? null);
  const setAperto = useCallback((id: string | null) => {
    if (id) setSchede((l) => (l.some((x) => x.id === id) ? l : [...l, { id, titolo: "Documento" }]));
    setApertoGrezzo(id);
  }, []);
  const chiudiScheda = useCallback((id: string) => {
    setSchede((l) => l.filter((x) => x.id !== id));
    setApertoGrezzo((a) => (a === id ? null : a));
  }, []);
  const titolaScheda = useCallback((id: string, titolo: string) => setSchede((l) => l.map((x) => (x.id === id && x.titolo !== titolo ? { ...x, titolo } : x))), []);
  // un documento chiesto da fuori (Prima nota, Estratto conto, Progettazione) si apre in una scheda nuova, senza chiudere le altre
  const primaRichiesta = useRef(true);
  useEffect(() => {
    if (primaRichiesta.current) { primaRichiesta.current = false; return; }
    if (documentoIniziale) setAperto(documentoIniziale);
  }, [documentoIniziale, richiestaApertura, setAperto]);
  // Alt+Pag↓ e Alt+Pag↑ passano da una scheda di lavoro all'altra (l'elenco è la prima)
  const radiceSchede = useRef<HTMLDivElement>(null);
  const giro = useRef<(string | null)[]>([]); giro.current = [null, ...schede.map((x) => x.id)];
  const apertoRef = useRef(aperto); apertoRef.current = aperto;
  useEffect(() => {
    const giu = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || (e.key !== "PageDown" && e.key !== "PageUp")) return;
      if (!radiceSchede.current || radiceSchede.current.closest("[hidden]") || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      const l = giro.current; if (l.length < 2) return;
      e.preventDefault(); e.stopPropagation();
      const i = l.indexOf(apertoRef.current);
      setApertoGrezzo(l[(i + (e.key === "PageDown" ? 1 : l.length - 1)) % l.length]);
    };
    window.addEventListener("keydown", giu, true);
    return () => window.removeEventListener("keydown", giu, true);
  }, []);
  const [creando, setCreando] = useState(false);
  const [famiglia, setFamiglia] = useState<Map<string, NodoPercorso>>(new Map());
  const [ricerca, setRicerca] = useState("");
  const [stato, setStato] = useState<Documento["stato"] | "tutti">("tutti");
  // Fatture degli anni passati (dalla prima nota di Mexal) nello stesso elenco, e scelta di anno e mese
  const [periodo, setPeriodo] = useState<Periodo>({ anno: null, mese: null });
  const [diMexal, setDiMexal] = useState<FatturaDaMexal[]>([]);
  const [fatturaMexal, setFatturaMexal] = useState<FatturaDaMexal | null>(null);
  // le fatture dell'archivio (file XML dell'Agenzia, di PassHub, dello SDI): si vedono qui nel loro mese, senza toccare Scadenzario e Contabilità
  const [diArchivio, setDiArchivio] = useState<VoceArchivio[]>([]);
  const [fatturaArchivio, setFatturaArchivio] = useState<VoceArchivio | null>(null);
  useEffect(() => {
    setDiMexal([]);
    if (tipo !== "fattura" && tipo !== "nota_credito" && tipo !== "fattura_fornitore") return;
    let vivo = true;
    fattureDaMexal(tipo).then((f) => { if (vivo) setDiMexal(f); }).catch(errore);
    return () => { vivo = false; };
  }, [tipo]);
  useEffect(() => {
    setDiArchivio([]);
    let vivo = true;
    fattureArchivioDelTipo(tipo).then((f) => { if (vivo) setDiArchivio(f); }).catch(errore);
    return () => { vivo = false; };
  }, [tipo]);

  const carica = useCallback(async (t: TipoDocumento) => {
    setLoading(true);
    try {
      const elenco = await elencoDocumenti(t);
      setDocumenti(elenco);
      // il percorso arriva subito dopo l'elenco, senza rallentarlo
      famigliaDocumenti(elenco.map((d) => d.id)).then(setFamiglia).catch(errore);
    } catch (e) { errore(e); } finally { setLoading(false); }
  }, []);

  useEffect(() => { if (!aperto) carica(tipo); }, [tipo, aperto, carica]);
  // elenco pronto: il cursore va sulla prima riga, così si scorre subito con le frecce
  useEffect(() => {
    if (aperto || loading) return;
    const t = setTimeout(() => {
      if (document.activeElement && document.activeElement !== document.body && !document.activeElement.matches("[data-esc], [data-f10], [data-elenco]")) return;
      if (radiceSchede.current?.closest("[hidden]")) return;
      radiceSchede.current?.querySelector<HTMLElement>("[data-elenco]")?.focus();
    }, 50);
    return () => clearTimeout(t);
  }, [aperto, loading, documenti]);

  const anagraficaById = useMemo(() => new Map(anagrafiche.map((a) => [a.id, a])), [anagrafiche]);
  const visibili = useMemo(
    () => filtraDocumenti(documenti, ricerca, stato, (d) => (d.anagrafica_id ? anagraficaById.get(d.anagrafica_id)?.ragione_sociale : null)),
    [documenti, ricerca, stato, anagraficaById],
  );
  const visibiliNelPeriodo = useMemo(() => visibili.filter((d) => nelPeriodo(d.data, periodo)), [visibili, periodo]);
  const mexalVisibili = useMemo(() => {
    if (stato === "bozza" || stato === "annullato") return [];
    const parole = ricerca.toLowerCase().split(/\s+/).filter(Boolean);
    // la stessa fattura può esserci due volte, nel file e nella prima nota di Mexal: si mostra quella del file
    return senzaQuelleInArchivio(diMexal, diArchivio).filter((f) => nelPeriodo(f.data, periodo) && parole.every((p) => `${f.numero} ${f.controparte} ${f.protocollo ?? ""}`.toLowerCase().includes(p)));
  }, [diMexal, diArchivio, periodo, ricerca, stato]);
  const archivioVisibili = useMemo(() => {
    if (stato === "bozza" || stato === "annullato") return [];
    const parole = ricerca.toLowerCase().split(/\s+/).filter(Boolean);
    return diArchivio.filter((f) => nelPeriodo(f.data, periodo) && parole.every((p) => `${f.numero} ${f.controparte} ${f.controparte_piva ?? ""} ${f.causale ?? ""}`.toLowerCase().includes(p)));
  }, [diArchivio, periodo, ricerca, stato]);
  // un elenco solo: i documenti fatti qui e le fatture importate stanno insieme, in ordine di data, come se fossero nati tutti nel Gestionale
  const righeUnite = useMemo(() => {
    const righe: ({ data: string; documento: (typeof visibiliNelPeriodo)[number]; archivio?: undefined } | { data: string; archivio: VoceArchivio; documento?: undefined })[] = [
      ...visibiliNelPeriodo.map((d) => ({ data: (d.data ?? "").slice(0, 10), documento: d })),
      ...archivioVisibili.slice(0, 500).map((f) => ({ data: f.data.slice(0, 10), archivio: f })),
    ];
    return archivioVisibili.length === 0 ? righe : righe.sort((x, y) => (x.data < y.data ? 1 : x.data > y.data ? -1 : 0));
  }, [visibiliNelPeriodo, archivioVisibili]);
  const anniElenco = useMemo(() => {
    const anni = new Set<number>([new Date().getFullYear()]);
    for (const d of documenti) if (d.data) anni.add(Number(d.data.slice(0, 4)));
    for (const f of diMexal) anni.add(Number(f.data.slice(0, 4)));
    for (const f of diArchivio) anni.add(Number(f.data.slice(0, 4)));
    return [...anni].sort((a, b) => b - a);
  }, [documenti, diMexal, diArchivio]);

  const nuovo = async () => {
    setCreando(true);
    try { setAperto(await creaDocumento(tipo)); } catch (e) { errore(e); } finally { setCreando(false); }
  };

  /** Le linguette delle schede di lavoro e i documenti aperti: quelli che non si vedono restano montati, col loro lavoro a metà. */
  const lavoro = (
    <>
      {schede.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 border-b-2 border-dept pb-1" role="group" aria-label="Schede di lavoro">
          <button type="button" aria-pressed={aperto === null} onClick={() => setApertoGrezzo(null)}
            className={`h-9 rounded-sm border-2 px-3 text-sm font-semibold ${aperto === null ? "border-dept bg-dept text-dept-foreground" : "border-ink/20 bg-muted text-foreground hover:bg-muted/70"}`}>
            Elenco
          </button>
          {schede.map((x) => (
            <span key={x.id} className={`inline-flex items-center h-9 rounded-sm border-2 text-sm ${aperto === x.id ? "border-dept bg-dept text-dept-foreground" : "border-ink/20 bg-muted text-foreground"}`}>
              <button type="button" aria-pressed={aperto === x.id} onClick={() => setApertoGrezzo(x.id)} className="h-full max-w-[18rem] truncate rounded-sm px-3 font-semibold" title={x.titolo}>{x.titolo}</button>
              <button type="button" onClick={() => { const b = document.querySelector<HTMLElement>(`[data-scheda-doc="${x.id}"] [data-esc]`); if (b) b.click(); else chiudiScheda(x.id); }} className="h-full rounded-sm px-2 opacity-70 hover:opacity-100" aria-label={`Chiudi la scheda ${x.titolo}`} title="Chiudi la scheda">×</button>
            </span>
          ))}
          <span className="ml-auto hidden lg:inline text-xs text-muted-foreground">Alt+Pag↓ / Alt+Pag↑ cambia scheda</span>
        </div>
      )}
      {schede.map((x) => (
        <div key={x.id} data-scheda-doc={x.id} hidden={aperto !== x.id}>
          <DocumentoEditor
            documentoId={x.id}
            attivo={aperto === x.id}
            onTitolo={(t) => titolaScheda(x.id, t)}
            anagrafiche={anagrafiche} aliquote={aliquote} condizioni={condizioni} articoli={articoli} varianti={varianti}
            puoScrivere={puoScrivere}
            onBack={() => chiudiScheda(x.id)}
            onApri={(id, t) => { setTipo(t); setAperto(id); }}
            inviaSubito={x.id === documentoIniziale ? inviaSubito : null}
            onInvioAperto={onInvioAperto}
            onAnagraficheChanged={onAnagraficheChanged}
          />
        </div>
      ))}
    </>
  );
  if (aperto) return <div ref={radiceSchede} className="space-y-3">{lavoro}</div>;

  return (
    <div ref={radiceSchede} className="space-y-4">
      {lavoro}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* due porte grandi: Uscita (verso i clienti) ed Entrata (dai fornitori); dentro, i documenti di quella famiglia */}
        <div className="w-full space-y-2">
          <div className="grid grid-cols-2 gap-2 max-w-3xl mx-auto" role="group" aria-label="Entrata o uscita">
            {([[false, "Uscita", "verso i clienti", ArrowUpFromLine], [true, "Entrata", "dai fornitori", ArrowDownToLine]] as const).map(([passivi, titolo, sotto, Icona]) => {
              const attiva = isPassivo(tipo) === passivi;
              return (
                <button key={titolo} type="button" aria-pressed={attiva}
                  onClick={() => { setVistaAssociare(false); if (!attiva) setTipo(ultimoPerFamiglia.current[passivi ? "entrata" : "uscita"]); }}
                  className={`flex items-center gap-3 rounded-sm border-2 border-l-8 border-dept px-4 py-3 text-left transition-colors ${attiva ? "bg-dept text-dept-foreground shadow-md" : "bg-dept-soft/60 hover:bg-dept-soft"}`}>
                  <Icona className={`w-7 h-7 shrink-0 ${attiva ? "" : "text-dept"}`} />
                  <span><span className="block font-display text-xl font-semibold uppercase tracking-wide leading-tight">{titolo}</span><span className={`block text-xs ${attiva ? "text-white/80" : "text-muted-foreground"}`}>{sotto} · {TIPI_DOCUMENTO.filter((t) => isPassivo(t) === passivi).map((t) => (t === "bolla_carico" ? "DDT in entrata" : TIPO_LABEL_PLURALE[t])).join(", ")}</span></span>
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap justify-center gap-1.5" role="group" aria-label="Tipo di documento">
            {TIPI_DOCUMENTO.filter((t) => isPassivo(t) === isPassivo(tipo)).map((t) => (
              <Button key={t} size="sm" variant={tipo === t && !vistaAssociare ? "default" : "outline"} onClick={() => { setVistaAssociare(false); setTipo(t); }}>{t === "bolla_carico" ? "DDT in entrata" : TIPO_LABEL_PLURALE[t]}</Button>
            ))}
            {isPassivo(tipo) && (
              <Button size="sm" variant={vistaAssociare ? "default" : "outline"} onClick={() => setVistaAssociare(true)} className={!vistaAssociare && quanteDaAssociare > 0 ? "border-2 border-amber-600" : ""}>
                Da associare{quanteDaAssociare > 0 ? ` (${quanteDaAssociare})` : ""}
              </Button>
            )}
          </div>
        </div>
        {puoScrivere && !vistaAssociare && (
          <Button size="sm" data-nuovo disabled={creando} onClick={nuovo}>
            {creando ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Plus className="w-4 h-4 mr-1" />}Nuovo: {TIPO_LABEL[tipo]}
          </Button>
        )}
      </div>

      {vistaAssociare && <FattureDaAssociare puoScrivere={puoScrivere} onCambiato={setQuanteDaAssociare} onApriDocumento={(id) => { setVistaAssociare(false); setTipo("fattura_fornitore"); setAperto(id); }} />}
      <div className={vistaAssociare ? "hidden" : "space-y-4"}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input data-cerca className="pl-8 w-80" placeholder="Cerca numero, cliente, produzione, ordine, CIG…" value={ricerca} onChange={(e) => setRicerca(e.target.value)} />
        </div>
        {(["tutti", "bozza", "confermato", "annullato"] as const).map((s) => (
          <Button key={s} size="sm" variant={stato === s ? "default" : "outline"} onClick={() => setStato(s)}>{s === "tutti" ? "Tutti" : s === "bozza" ? "Bozze" : s === "confermato" ? "Confermati" : "Annullati"}</Button>
        ))}
        {(ricerca || stato !== "tutti" || periodo.anno) && <span className="text-xs text-muted-foreground">{visibiliNelPeriodo.length + mexalVisibili.length + archivioVisibili.length} di {documenti.length + senzaQuelleInArchivio(diMexal, diArchivio).length + diArchivio.length}</span>}
      </div>
      <SceltaPeriodo periodo={periodo} onChange={setPeriodo} anni={anniElenco} />
      <FatturaMexalDialog fattura={fatturaMexal} onClose={() => setFatturaMexal(null)} />
      <FatturaArchivioDialog fattura={fatturaArchivio} onClose={() => setFatturaArchivio(null)} />

      {loading ? (
        <div className="grid place-items-center py-16"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
      ) : documenti.length + diMexal.length + diArchivio.length === 0 ? (
        <div className="text-center border-2 border-ink/20 bg-paper p-10 rounded-sm text-sm text-muted-foreground">
          Nessun documento di tipo «{TIPO_LABEL[tipo]}».
        </div>
      ) : (
        <div className="border-2 border-ink/20 bg-paper rounded-sm">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Numero</TableHead>
                <TableHead>Data</TableHead>
                <TableHead>{isPassivo(tipo) ? "Fornitore" : "Cliente"}</TableHead>
                <TableHead>Oggetto</TableHead>
                <TableHead>Percorso</TableHead>
                <TableHead>Stato</TableHead>
                <TableHead className="text-right">Totale</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibiliNelPeriodo.length + mexalVisibili.length + archivioVisibili.length === 0 && (
                <TableRow><TableCell colSpan={7} className="text-center text-sm text-muted-foreground py-8">Nessun documento corrisponde alla ricerca.</TableCell></TableRow>
              )}
              {righeUnite.map((r) => r.archivio ? <RigaFatturaArchivio key={r.archivio.id} fattura={r.archivio} onApri={setFatturaArchivio} /> : ((d: (typeof visibiliNelPeriodo)[number]) => (
                <TableRow key={d.id} data-elenco tabIndex={0} className={`cursor-pointer focus:outline-none focus:bg-muted focus:shadow-[inset_3px_0_0_0_hsl(var(--foreground))] ${d.stato === "annullato" ? "opacity-60" : ""}`} onClick={() => setAperto(d.id)}>
                  <TableCell className="font-mono text-xs">{d.numero != null ? `${d.numero}${d.serie ? `/${d.serie}` : ""}/${d.anno}` : "—"}</TableCell>
                  <TableCell className="whitespace-nowrap">{fmtData(d.data)}</TableCell>
                  <TableCell className="font-medium">{d.intestatario?.ragione_sociale ?? (d.anagrafica_id ? anagraficaById.get(d.anagrafica_id)?.ragione_sociale : null) ?? "—"}</TableCell>
                  <TableCell className="max-w-[220px]">
                    <div className="truncate">{d.oggetto ?? (isPassivo(tipo) ? d.riferimento_esterno : null) ?? "—"}</div>
                    {d.produzione && <div className="truncate text-xs text-muted-foreground">{d.produzione}</div>}
                  </TableCell>
                  <TableCell><PercorsoDocumenti compatto id={d.id} nodi={famiglia} /></TableCell>
                  <TableCell><Badge variant={STATO_VARIANT[d.stato]}>{d.stato}</Badge></TableCell>
                  <TableCell className="text-right tabular-nums">{eur(d.totale)}</TableCell>
                </TableRow>
              ))(r.documento))}
              {archivioVisibili.length > 500 && (
                <TableRow><TableCell colSpan={7} className="text-center text-xs text-muted-foreground py-3">Mostro le prime 500 fatture importate su {archivioVisibili.length}: scegli un anno o un mese, oppure cerca.</TableCell></TableRow>
              )}
              {mexalVisibili.slice(0, 500).map((f) => <RigaFatturaMexal key={f.id} fattura={f} onApri={setFatturaMexal} />)}
              {mexalVisibili.length > 500 && (
                <TableRow><TableCell colSpan={7} className="text-center text-xs text-muted-foreground py-3">Mostro le prime 500 fatture di Mexal su {mexalVisibili.length}: scegli un anno o un mese, oppure cerca.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      )}
      </div>
    </div>
  );
};

export default DocumentiTab;
