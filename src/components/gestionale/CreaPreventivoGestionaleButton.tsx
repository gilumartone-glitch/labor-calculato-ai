import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronsUpDown, FilePlus2, FileText, Loader2, Mail, MessageCircle, RefreshCw, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { usePermissions } from "@/hooks/usePermissions";
import { toast } from "@/hooks/use-toast";
import { eur } from "@/lib/format";
import { elencoAliquote, leggiCliente, numeroDocumento, type AliquotaIva, type Anagrafica } from "@/lib/gestionale/documenti";
import { emailCliente } from "@/lib/gestionale/email-documento";
import {
  aggiornaBozzaDaScheda, creaPreventivoDaScheda, documentiDellaScheda, ordineDaPreventivo, preventivoDaProgettazione,
  type DocumentoScheda, type RiepilogoProgetto, numeroConData } from "@/lib/gestionale/da-progettazione";
import { ascoltaRichiestaDocumento, avvisaDocumentiScheda, avvisaOrdinePronto, prendiRichiestaDocumento } from "@/lib/apri-documento-cliente";
import { pdfAnteprimaCliente } from "@/lib/quote-pdf";
import { AnteprimaPdfDialog } from "./AnteprimaPdf";
import { SceltaCliente } from "./SceltaCliente";
import { rinominaSchedaPerCliente } from "@/lib/scheda-nome";
import { leggiClienteScheda, scriviClienteScheda } from "@/lib/scheda-cliente";

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MEZZO_LABEL = { email: "Email", whatsapp: "WhatsApp", entrambi: "Email e WhatsApp", niente: "Non inviare" } as const;

const dataIt = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const errore = (e: unknown) => toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" });

/** Id della scheda di Progettazione attiva, se è una scheda salvata. */
const schedaAttiva = (): string | null => {
  try {
    const id = localStorage.getItem("officina:active-draft");
    return id && RE_UUID.test(id) ? id : null;
  } catch { return null; }
};

/**
 * Dal Riepilogo generale di Progettazione: il progetto diventa un preventivo del Gestionale.
 * Si sceglie il cliente e il preventivo prende subito il numero corrente, pronto da inviare;
 * oppure resta in bozza per ritoccarlo. Visibile solo a chi può scrivere nel Gestionale.
 */
export const CreaPreventivoGestionaleButton = ({ riepilogo, disabled, className }: {
  riepilogo: () => RiepilogoProgetto;
  disabled?: boolean;
  className?: string;
}) => {
  const { can } = usePermissions();
  const navigate = useNavigate();
  const [aperto, setAperto] = useState(false);
  const [dati, setDati] = useState<{ aliquote: AliquotaIva[]; esistenti: DocumentoScheda[]; draftId: string | null; foto: RiepilogoProgetto } | null>(null);
  /** Che cosa nasce dalla scheda: il preventivo, oppure direttamente la conferma d'ordine. */
  const [tipo, setTipo] = useState<"preventivo" | "ordine">("preventivo");
  const [cliente, setCliente] = useState<Anagrafica | null>(null);
  const [produzione, setProduzione] = useState("");
  const [validita, setValidita] = useState("30");
  /** Come mandarlo al cliente appena preso il numero. */
  const [mezzo, setMezzo] = useState<"email" | "whatsapp" | "entrambi" | "niente">("email");
  const [occupato, setOccupato] = useState<"" | "numero" | "bozza" | string>("");
  /** Il documento si guarda prima di dargli il numero: dopo non si cancella più. */
  const [anteprima, setAnteprima] = useState(false);

  // «Invia al Flow» senza conferma d'ordine: nasce da sola col cliente della scheda e il lancio prosegue (se il cliente manca, lo si sceglie qui)
  const perFlow = useRef(false);
  const clienteDaScheda = useRef(false);
  const partito = useRef(false);
  // richiesta arrivata da fuori (barra dei documenti, controllo prima del Flow): la finestra si apre da sola
  useEffect(() => {
    const raccogli = () => {
      const r = prendiRichiestaDocumento();
      if (!r) return;
      if (disabled) { toast({ title: "Non si può ancora creare il documento", description: "La scheda non ha costi, oppure manca qualcosa segnalato qui nel Riepilogo.", variant: "destructive" }); return; }
      perFlow.current = !!r.perFlow; clienteDaScheda.current = false; partito.current = false;
      setTipo(r.tipo); setAperto(true);
    };
    raccogli();
    return ascoltaRichiestaDocumento(() => setTimeout(raccogli, 0));
  }, [disabled]);

  useEffect(() => {
    if (!aperto) return;
    setDati(null); setCliente(null); setProduzione(""); setOccupato("");
    const draftId = schedaAttiva();
    const foto = riepilogo();
    Promise.all([elencoAliquote(), documentiDellaScheda(draftId)])
      .then(([aliquote, esistenti]) => setDati({ aliquote, esistenti, draftId, foto }))
      .catch((e) => { errore(e); setAperto(false); });
    // il cliente messo sulla scheda arriva già scelto (si può comunque cambiare)
    const daScheda = draftId ? leggiClienteScheda() : null;
    if (daScheda) leggiCliente(daScheda.id).then((a) => { if (a) { clienteDaScheda.current = true; setCliente((gia) => gia ?? a); } }).catch(() => undefined);
  }, [aperto]); // eslint-disable-line react-hooks/exhaustive-deps

  const preventivo = useMemo(() => (dati ? preventivoDaProgettazione(dati.foto, dati.aliquote) : null), [dati]);

  const richiesta = () => ({
    preventivo: preventivo!, draftId: dati!.draftId, cliente,
    produzione, validitaGiorni: /^\d{1,3}$/.test(validita.trim()) ? Number(validita) : null,
  });

  const crea = async (conNumero: boolean) => {
    if (!preventivo || !dati) return;
    if (conNumero && !cliente) { toast({ title: "Scegli il cliente", description: "Per dare il numero serve il cliente.", variant: "destructive" }); return; }
    const nome = tipo === "ordine" ? "Conferma d'ordine" : "Preventivo";
    setOccupato(conNumero ? "numero" : "bozza");
    try {
      const creato = await creaPreventivoDaScheda(richiesta(), conNumero, tipo);
      avvisaDocumentiScheda();
      if (conNumero && perFlow.current && tipo === "ordine") {
        // chiesta per il Flow: niente giro nel Gestionale, il lancio riparte da dove si era fermato
        if (cliente && dati.draftId) await rinominaSchedaPerCliente({ cliente: cliente.ragione_sociale }, dati.draftId).catch(() => undefined);
        toast({ title: `Conferma d'ordine n. ${numeroDocumento(creato)}`, description: "Creata col numero automatico: proseguo con l'invio al Flow." });
        perFlow.current = false; setOccupato(""); setAperto(false);
        avvisaOrdinePronto(numeroConData({ numero: creato.numero, anno: creato.anno, serie: creato.serie, data: creato.data ?? new Date().toISOString().slice(0, 10) }));
      } else if (conNumero) {
        // la scheda prende il nome del cliente col numero del preventivo: così la si ritrova fra le altre
        if (cliente && dati.draftId) await rinominaSchedaPerCliente(tipo === "preventivo" ? { cliente: cliente.ragione_sociale, preventivo: numeroDocumento(creato) } : { cliente: cliente.ragione_sociale }, dati.draftId);
        toast({ title: `${nome} n. ${numeroDocumento(creato)}`, description: mezzo === "niente" ? "Ha preso il numero." : `Ha preso il numero: apro ${MEZZO_LABEL[mezzo]}.` });
        navigate(mezzo === "niente" ? `/gestionale?doc=${creato.id}` : `/gestionale?doc=${creato.id}&invia=${mezzo}`);
      } else {
        toast({ title: `${nome} in bozza`, description: "Ritoccalo nel Gestionale e conferma per dargli il numero." });
        navigate(`/gestionale?doc=${creato.id}`);
      }
    } catch (e) {
      errore(e); setOccupato("");
      // se è rimasto in bozza lo si ritrova subito nell'elenco qui sopra
      documentiDellaScheda(dati.draftId).then((esistenti) => setDati((d) => (d ? { ...d, esistenti } : d))).catch(() => undefined);
    }
  };
  // per il Flow, col cliente già sulla scheda: la conferma d'ordine parte da sola, una volta
  const creaRef = useRef(crea); creaRef.current = crea;
  useEffect(() => {
    if (!aperto || !perFlow.current || partito.current || !dati || !preventivo || preventivo.righe.length === 0 || !cliente || !clienteDaScheda.current) return;
    partito.current = true;
    void creaRef.current(true);
  }, [aperto, dati, preventivo, cliente]);
  if (!can("gestionale", "write")) return null;
  /** Dal preventivo che ha già il numero alla conferma d'ordine, col numero corrente degli ordini. */
  const inOrdine = async (p: DocumentoScheda) => {
    setOccupato(p.id);
    try {
      const o = await ordineDaPreventivo(p.id);
      avvisaDocumentiScheda();
      toast({ title: `Conferma d'ordine n. ${numeroDocumento(o)}`, description: `Nata dal preventivo n. ${numeroDocumento(p)}.` });
      navigate(`/gestionale?doc=${o.id}`);
    } catch (e) { errore(e); setOccupato(""); }
  };
  const aggiorna = async (p: DocumentoScheda) => {
    if (!preventivo) return;
    setOccupato(p.id);
    try {
      await aggiornaBozzaDaScheda(p.id, { ...richiesta(), cliente: cliente ?? null });
      avvisaDocumentiScheda();
      toast({ title: p.numero == null ? "Bozza aggiornata" : `Documento n. ${numeroDocumento(p)} aggiornato`, description: "Le righe ora riportano i valori della scheda." });
      navigate(`/gestionale?doc=${p.id}`);
    } catch (e) { errore(e); setOccupato(""); }
  };

  return (
    <>
      <button type="button" onClick={() => setAperto(true)} disabled={disabled} className={className}>
        <FilePlus2 className="w-3.5 h-3.5" /> Preventivo al cliente (Gestionale)
      </button>
      <Dialog open={aperto} onOpenChange={(o) => { if (!occupato) setAperto(o); }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{tipo === "ordine" ? "Conferma d'ordine da questo progetto" : "Preventivo al cliente da questo progetto"}</DialogTitle></DialogHeader>
          {!dati || !preventivo ? (
            <div className="grid place-items-center py-10"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
          ) : preventivo.righe.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4">La scheda non ha ancora costi: non c'è nulla da portare nel preventivo.</p>
          ) : (
            <div className="grid gap-4">
              <div className="border-2 border-ink/20 rounded-sm bg-paper px-3 py-2 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-semibold truncate">{preventivo.oggetto ?? "Progetto senza nome"}</span>
                  <span className="tabular-nums text-right">
                    Imponibile <strong>{eur(preventivo.netto)}</strong>
                    {preventivo.aliquotaMancante === null && <> + IVA {preventivo.percentualeIva}% {eur(preventivo.iva)} = <strong>{eur(preventivo.netto + preventivo.iva)}</strong></>}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  {preventivo.righe.filter((r) => r.tipo_riga !== "nota").length} righe: una per reparto, con il dettaglio di cosa comprende e senza i costi interni.
                  {preventivo.aliquotaMancante !== null && ` Attenzione: nel Gestionale non c'è l'aliquota ${preventivo.aliquotaMancante}%, le righe nascono senza IVA (si aggiunge in Impostazioni › Aliquote IVA).`}
                </p>
              </div>

              {dati.esistenti.length > 0 && (
                <div className="text-sm">
                  <p className="font-semibold mb-1">Da questa scheda sono già nati</p>
                  <ul className="space-y-1">
                    {dati.esistenti.map((p) => (
                      <li key={p.id} className="flex flex-wrap items-center gap-2 border border-ink/15 rounded-sm px-2 py-1">
                        <FileText className="w-4 h-4 shrink-0" />
                        <span>{p.numero == null ? `${p.tipo === "ordine" ? "Conferma d'ordine" : "Preventivo"} in bozza` : `${p.tipo === "ordine" ? "Conferma d'ordine" : "Preventivo"} n. ${numeroDocumento(p)}`} del {dataIt(p.data)}</span>
                        <span className="text-muted-foreground truncate">{p.ragione_sociale ?? "senza cliente"} · {eur(p.imponibile)}</span>
                        {p.imponibile !== preventivo.netto && <Badge variant="outline" className="border-amber-600 text-amber-800">la scheda è cambiata</Badge>}
                        <span className="ml-auto flex gap-1">
                          {(p.stato === "bozza" || p.stato === "confermato") && (
                            <Button size="sm" variant={p.imponibile !== preventivo.netto ? "default" : "outline"} disabled={occupato !== ""} onClick={() => aggiorna(p)} title="Riscrive le righe di questo documento con i valori di adesso: resta lo stesso, col suo numero">
                              {occupato === p.id ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-1" />} Aggiorna
                            </Button>
                          )}
                          {p.tipo === "preventivo" && p.stato === "confermato" && !dati.esistenti.some((x) => x.tipo === "ordine") && (
                            <Button size="sm" disabled={occupato !== ""} onClick={() => inOrdine(p)} title="Crea la conferma d'ordine da questo preventivo: prende il numero corrente degli ordini">
                              {occupato === p.id ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Send className="w-4 h-4 mr-1" />} Trasforma in ordine
                            </Button>
                          )}
                          <Button size="sm" variant="outline" disabled={occupato !== ""} onClick={() => navigate(`/gestionale?doc=${p.id}`)}>Apri</Button>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-muted-foreground mt-1">Se il progetto è cambiato, «Aggiorna» riscrive quel documento: resta lo stesso, col suo numero. Qui sotto ne crei un altro solo se ti serve un duplicato.</p>
                </div>
              )}

              <div className="grid gap-3">
                <div>
                  <Label>Che cosa creare</Label>
                  <div role="radiogroup" aria-label="Che cosa creare" className="flex flex-wrap gap-2 mt-1">
                    {(["preventivo", "ordine"] as const).map((t) => (
                      <Button key={t} type="button" size="sm" role="radio" aria-checked={tipo === t} variant={tipo === t ? "default" : "outline"} onClick={() => setTipo(t)}
                        onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); setTipo(t === "preventivo" ? "ordine" : "preventivo"); } }}>
                        {t === "preventivo" ? "Preventivo" : "Direttamente la conferma d'ordine"}
                      </Button>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    {tipo === "ordine"
                      ? "Salta il preventivo: nasce la conferma d'ordine, col numero corrente degli ordini e la data di oggi. È il documento che serve per mandare il lavoro al Flow."
                      : "Il preventivo prende il numero corrente dei preventivi e la data di oggi; quando il cliente accetta lo trasformi in conferma d'ordine."} Numero e data si possono correggere dopo, dalla barra Documenti.
                  </p>
                </div>
                <div>
                  <Label>Cliente</Label>
                  <SceltaCliente sceltoId={cliente?.id ?? null} onScegli={(a) => { setCliente(a); if (dati.draftId) { scriviClienteScheda({ id: a.id, nome: a.ragione_sociale }); void rinominaSchedaPerCliente({ cliente: a.ragione_sociale }, dati.draftId); } }}>
                    <Button variant="outline" role="combobox" aria-label="Cliente" className="w-full justify-between font-normal">
                      <span className="truncate">{cliente ? cliente.ragione_sociale : "Scegli il cliente…"}</span>
                      <ChevronsUpDown className="w-4 h-4 opacity-50 shrink-0" />
                    </Button>
                  </SceltaCliente>
                  <p className="text-xs text-muted-foreground mt-1">Unico archivio clienti del Gestionale, inclusi quelli importati da Mexal.</p>
                  {cliente && <p className="text-xs mt-1">{emailCliente(cliente) ? `Destinatario email: ${emailCliente(cliente)}` : "Nessuna email salvata: potrai scriverla prima dell'invio."}</p>}
                </div>
                <div className="grid grid-cols-[1fr_9rem] gap-3">
                  <div><Label>Produzione (nome dello spettacolo)</Label><Input value={produzione} onChange={(e) => setProduzione(e.target.value)} placeholder="facoltativo" /></div>
                  <div><Label>Validità (giorni)</Label><Input inputMode="numeric" value={validita} onChange={(e) => setValidita(e.target.value.replace(/\D/g, ""))} /></div>
                </div>
                <div>
                  <Label>Come inviarlo al cliente</Label>
                  <div className="flex flex-wrap gap-2 mt-1">
                    {(["email", "whatsapp", "entrambi", "niente"] as const).map((m) => (
                      <Button key={m} type="button" size="sm" variant={mezzo === m ? "default" : "outline"} onClick={() => setMezzo(m)}>
                        {m === "email" && <Mail className="w-4 h-4 mr-1" />}
                        {m === "whatsapp" && <MessageCircle className="w-4 h-4 mr-1" />}
                        {m === "entrambi" && <Send className="w-4 h-4 mr-1" />}
                        {MEZZO_LABEL[m]}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="outline" disabled={occupato !== ""} onClick={() => setAperto(false)}>Annulla</Button>
                <Button variant="outline" disabled={occupato !== ""} onClick={() => crea(false)}>
                  {occupato === "bozza" ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <FilePlus2 className="w-4 h-4 mr-1" />} Crea in bozza
                </Button>
                <Button disabled={occupato !== "" || !cliente} onClick={() => setAnteprima(true)}>
                  {occupato === "numero" ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Send className="w-4 h-4 mr-1" />} Dai il numero e invia
                </Button>
              </div>
              <p className="text-xs text-muted-foreground -mt-2">
                «Dai il numero e invia» mostra prima l'anteprima del documento; quando la confermi assegna il numero corrente ({tipo === "ordine" ? "degli ordini" : "dei preventivi"}) e apre l'invio che hai scelto qui sopra: da quel momento il documento non si cancella, al più si annulla.
                «Crea in bozza» lo lascia senza numero, da ritoccare nel Gestionale.
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>
      {anteprima && dati && (
        <AnteprimaPdfDialog
          titolo="Anteprima del documento (non ha ancora il numero)"
          nomeFile="Preventivo-anteprima.pdf"
          creaPdf={async () => (await pdfAnteprimaCliente(dati.foto, dati.aliquote, cliente)).byte}
          etichetta={mezzo === "niente" ? "Va bene: dai il numero" : "Va bene: dai il numero e invia"}
          prosegui={() => { setAnteprima(false); void crea(true); }}
          onClose={() => setAnteprima(false)}
        />
      )}
    </>
  );
};
