import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronsUpDown, FilePlus2, FileText, Loader2, Mail, MessageCircle, RefreshCw, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "@/hooks/use-toast";
import { eur } from "@/lib/format";
import { cercaClientiPreventivo, elencoAliquote, numeroDocumento, type AliquotaIva, type Anagrafica } from "@/lib/gestionale/documenti";
import { emailCliente } from "@/lib/gestionale/email-documento";
import {
  aggiornaBozzaDaScheda, creaPreventivoDaScheda, preventiviDellaScheda, preventivoDaProgettazione,
  type PreventivoScheda, type RiepilogoProgetto,
} from "@/lib/gestionale/da-progettazione";
import { pdfAnteprimaCliente } from "@/lib/quote-pdf";
import { AnteprimaPdfDialog } from "./AnteprimaPdf";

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
  const { user } = useAuth();
  const navigate = useNavigate();
  const [aperto, setAperto] = useState(false);
  const [dati, setDati] = useState<{ aliquote: AliquotaIva[]; esistenti: PreventivoScheda[]; draftId: string | null; foto: RiepilogoProgetto } | null>(null);
  const [cliente, setCliente] = useState<Anagrafica | null>(null);
  const [cercaCliente, setCercaCliente] = useState("");
  const [scegliCliente, setScegliCliente] = useState(false);
  const [produzione, setProduzione] = useState("");
  const [validita, setValidita] = useState("30");
  /** Come mandarlo al cliente appena preso il numero. */
  const [mezzo, setMezzo] = useState<"email" | "whatsapp" | "entrambi" | "niente">("email");
  const [occupato, setOccupato] = useState<"" | "numero" | "bozza" | string>("");
  /** Il documento si guarda prima di dargli il numero: dopo non si cancella più. */
  const [anteprima, setAnteprima] = useState(false);
  const clienti = useQuery({
    queryKey: ["gest-clienti-preventivo", user?.id, cercaCliente],
    queryFn: () => cercaClientiPreventivo(cercaCliente),
    enabled: !!user && aperto && scegliCliente,
  });

  useEffect(() => {
    if (!aperto) return;
    setDati(null); setCliente(null); setCercaCliente(""); setScegliCliente(false); setProduzione(""); setOccupato("");
    const draftId = schedaAttiva();
    const foto = riepilogo();
    Promise.all([elencoAliquote(), preventiviDellaScheda(draftId)])
      .then(([aliquote, esistenti]) => setDati({ aliquote, esistenti, draftId, foto }))
      .catch((e) => { errore(e); setAperto(false); });
  }, [aperto]); // eslint-disable-line react-hooks/exhaustive-deps

  const preventivo = useMemo(() => (dati ? preventivoDaProgettazione(dati.foto, dati.aliquote) : null), [dati]);
  if (!can("gestionale", "write")) return null;

  const richiesta = () => ({
    preventivo: preventivo!, draftId: dati!.draftId, cliente,
    produzione, validitaGiorni: /^\d{1,3}$/.test(validita.trim()) ? Number(validita) : null,
  });

  const crea = async (conNumero: boolean) => {
    if (!preventivo || !dati) return;
    if (conNumero && !cliente) { toast({ title: "Scegli il cliente", description: "Per dare il numero al preventivo serve il cliente.", variant: "destructive" }); return; }
    setOccupato(conNumero ? "numero" : "bozza");
    try {
      const creato = await creaPreventivoDaScheda(richiesta(), conNumero);
      if (conNumero) {
        toast({ title: `Preventivo n. ${numeroDocumento(creato)}`, description: mezzo === "niente" ? "Ha preso il numero." : `Ha preso il numero: apro ${MEZZO_LABEL[mezzo]}.` });
        navigate(mezzo === "niente" ? `/gestionale?doc=${creato.id}` : `/gestionale?doc=${creato.id}&invia=${mezzo}`);
      } else {
        toast({ title: "Preventivo creato in bozza", description: "Ritoccalo nel Gestionale e conferma per dargli il numero." });
        navigate(`/gestionale?doc=${creato.id}`);
      }
    } catch (e) {
      errore(e); setOccupato("");
      // se è rimasto in bozza lo si ritrova subito nell'elenco qui sopra
      preventiviDellaScheda(dati.draftId).then((esistenti) => setDati((d) => (d ? { ...d, esistenti } : d))).catch(() => undefined);
    }
  };
  const aggiorna = async (p: PreventivoScheda) => {
    if (!preventivo) return;
    setOccupato(p.id);
    try {
      await aggiornaBozzaDaScheda(p.id, { ...richiesta(), cliente: cliente ?? null });
      toast({ title: "Bozza aggiornata", description: "Le righe ora riportano i valori della scheda." });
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
          <DialogHeader><DialogTitle>Preventivo al cliente da questo progetto</DialogTitle></DialogHeader>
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
                        <span>{p.numero == null ? "Preventivo in bozza" : `Preventivo n. ${numeroDocumento(p)}`} del {dataIt(p.data)}</span>
                        <span className="text-muted-foreground truncate">{p.ragione_sociale ?? "senza cliente"} · {eur(p.imponibile)}</span>
                        {p.imponibile !== preventivo.netto && <Badge variant="outline" className="border-amber-600 text-amber-800">la scheda è cambiata</Badge>}
                        <span className="ml-auto flex gap-1">
                          {p.stato === "bozza" && (
                            <Button size="sm" variant="outline" disabled={occupato !== ""} onClick={() => aggiorna(p)} title="Riscrive le righe della bozza con i valori di adesso">
                              {occupato === p.id ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-1" />} Aggiorna
                            </Button>
                          )}
                          <Button size="sm" variant="outline" disabled={occupato !== ""} onClick={() => navigate(`/gestionale?doc=${p.id}`)}>Apri</Button>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-muted-foreground mt-1">Un preventivo che ha già il numero non si riscrive: se il progetto è cambiato, creane uno nuovo qui sotto.</p>
                </div>
              )}

              <div className="grid gap-3">
                <div>
                  <Label>Cliente</Label>
                  <Popover open={scegliCliente} onOpenChange={setScegliCliente}>
                    <PopoverTrigger asChild>
                      <Button variant="outline" role="combobox" aria-label="Cliente" aria-expanded={scegliCliente} className="w-full justify-between font-normal">
                        <span className="truncate">{cliente ? cliente.ragione_sociale : "Scegli il cliente…"}</span>
                        <ChevronsUpDown className="w-4 h-4 opacity-50 shrink-0" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="p-0 w-[420px]" align="start">
                      <Command shouldFilter={false}>
                        <CommandInput value={cercaCliente} onValueChange={setCercaCliente} placeholder="Cerca nome, codice Mexal, partita IVA o email…" />
                        <CommandList>
                          {clienti.isFetching ? <p className="p-3 text-sm text-muted-foreground">Cerco nell'archivio clienti…</p>
                            : clienti.isError ? <p role="alert" className="p-3 text-sm text-destructive">Non riesco a leggere i clienti. <Button size="sm" variant="outline" onClick={() => void clienti.refetch()}>Riprova</Button></p>
                            : <CommandEmpty>Nessun cliente trovato: aggiungilo in Gestionale › Clienti e fornitori.</CommandEmpty>}
                          <CommandGroup>
                            {!clienti.isFetching && !clienti.isError && (clienti.data?.clienti ?? []).map((a) => (
                              <CommandItem key={a.id} value={a.id} onSelect={() => { setCliente(a); setScegliCliente(false); }}>
                                <Check className={`w-4 h-4 mr-1 ${a.id === cliente?.id ? "opacity-100" : "opacity-0"}`} />
                                <span className="min-w-0 flex-1"><span className="block truncate">{a.ragione_sociale}</span><span className="block truncate text-xs text-muted-foreground">{[a.codice_mexal ? `Mexal ${a.codice_mexal}` : null, emailCliente(a)].filter(Boolean).join(" · ")}</span></span>
                                <span className="ml-auto pl-2 font-mono text-xs text-muted-foreground">{a.partita_iva ?? a.codice}</span>
                              </CommandItem>
                            ))}
                          </CommandGroup>
                        </CommandList>
                        {(clienti.data?.totale ?? 0) > 50 && <p className="p-2 text-xs text-muted-foreground border-t">Primi 50 di {clienti.data!.totale} clienti: scrivi per cercare in tutto l'archivio.</p>}
                      </Command>
                    </PopoverContent>
                  </Popover>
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
                «Dai il numero e invia» mostra prima l'anteprima del documento; quando la confermi assegna al preventivo il numero corrente dei preventivi e apre l'invio che hai scelto qui sopra: da quel momento il preventivo non si cancella, al più si annulla.
                «Crea in bozza» lo lascia senza numero, da ritoccare nel Gestionale.
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>
      {anteprima && dati && (
        <AnteprimaPdfDialog
          titolo="Anteprima del preventivo (non ha ancora il numero)"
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
