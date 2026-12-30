import { useCallback, useEffect, useMemo, useState } from "react";
import { FileText, Loader2, Lock, Mail, MailOpen, Pencil, Receipt, RefreshCw, Reply, Send, User, BellRing } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/hooks/use-toast";
import { eur } from "@/lib/format";
import type { Anagrafica } from "@/lib/gestionale/documenti";
import { leggiFatturaStorica, type VoceArchivio } from "@/lib/gestionale/archivio-fatture";
import { indirizzi as leggiIndirizzi } from "@/lib/gestionale/email-documento";
import { leggiCaselle, type CasellaInvio } from "@/lib/gestionale/invio-email";
import { elencoScadenze, type Scadenza } from "@/lib/gestionale/scadenzario";
import {
  documentiDellaScheda, emailInviateAllaScheda, indirizziScheda, leggiMessaggio, oggettoRisposta, postaDellaScheda, scriviAllaScheda, sollecitiDellaScheda,
  type DocumentoScheda, type EmailRegistrata, type MessaggioLetto, type MessaggioPosta, type SollecitoScheda,
} from "@/lib/gestionale/scheda-anagrafica";
import { AnagraficaDialog } from "./AnagraficheTab";
import { FatturaArchivioDialog } from "./FattureArchivio";

const errore = (e: unknown) => toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
const dataIt = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");
const oraIt = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }); };
const ROMANI = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
const STATO: Record<string, string> = { saldata: "Saldata", scaduta: "Scaduta", parziale: "Saldata in parte", aperta: "Da saldare" };
const documentoDi = (s: Scadenza): string =>
  s.documento_numero != null ? `n. ${s.documento_numero}${s.documento_serie ? `/${s.documento_serie}` : ""}/${s.documento_anno ?? ""}` : (s.riferimento_esterno ?? "—");

const Riga = ({ nome, children }: { nome: string; children: React.ReactNode }) =>
  children ? <div className="grid grid-cols-[170px_1fr] gap-2 border-b border-border/60 py-1 text-sm"><span className="text-muted-foreground">{nome}</span><span className="min-w-0 break-words">{children}</span></div> : null;
const Vuoto = ({ children }: { children: React.ReactNode }) => <p className="py-6 text-center text-sm text-muted-foreground">{children}</p>;

/** Scheda del cliente o del fornitore: dati, estratto conto, documenti, solleciti e posta, in una finestra sola. */
export const SchedaAnagraficaDialog = ({ anagrafica, puoScrivere, onClose, onApriDocumento, onSalvata }: {
  anagrafica: Anagrafica | null;
  puoScrivere: boolean;
  onClose: () => void;
  onApriDocumento: (id: string) => void;
  onSalvata: () => void;
}) => {
  const id = anagrafica?.id ?? null;
  const [sezione, setSezione] = useState("dati");
  const [modifica, setModifica] = useState(false);

  const [scadenze, setScadenze] = useState<Scadenza[] | null>(null);
  const [soloAperte, setSoloAperte] = useState(true);
  const [documenti, setDocumenti] = useState<DocumentoScheda[] | null>(null);
  const [archivioAperta, setArchivioAperta] = useState<VoceArchivio | null>(null);
  const [solleciti, setSolleciti] = useState<SollecitoScheda[] | null>(null);
  const [registro, setRegistro] = useState<EmailRegistrata[] | null>(null);
  const [registroAperta, setRegistroAperta] = useState<number | null>(null);

  const [posta, setPosta] = useState<{ messaggi: MessaggioPosta[]; avvisi: string[] } | null>(null);
  const [postaInCorso, setPostaInCorso] = useState(false);
  const [letto, setLetto] = useState<MessaggioLetto | null>(null);
  const [leggendo, setLeggendo] = useState<string | null>(null);

  const [caselle, setCaselle] = useState<CasellaInvio[]>([]);
  const [da, setDa] = useState("");
  const [a, setA] = useState("");
  const [cc, setCc] = useState("");
  const [oggetto, setOggetto] = useState("");
  const [testo, setTesto] = useState("");
  const [invio, setInvio] = useState(false);

  const suoi = useMemo(() => (anagrafica ? indirizziScheda(anagrafica) : []), [anagrafica]);

  useEffect(() => {
    setSezione("dati"); setScadenze(null); setDocumenti(null); setSolleciti(null); setRegistro(null); setPosta(null); setLetto(null); setRegistroAperta(null);
    setA(suoi[0] ?? ""); setCc(""); setOggetto(""); setTesto("");
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const caricaPosta = useCallback(async () => {
    if (!id) return;
    setPostaInCorso(true);
    try { const p = await postaDellaScheda(id); setPosta({ messaggi: p.messaggi, avvisi: p.avvisi }); }
    catch (e) { setPosta({ messaggi: [], avvisi: [e instanceof Error ? e.message : String(e)] }); }
    finally { setPostaInCorso(false); }
  }, [id]);

  // Ogni sezione legge i suoi dati la prima volta che la si apre.
  useEffect(() => {
    if (!id) return;
    if (sezione === "estratto" && scadenze === null) elencoScadenze().then((t) => setScadenze(t.filter((s) => s.anagrafica_id === id))).catch((e) => { setScadenze([]); errore(e); });
    if (sezione === "documenti" && documenti === null) documentiDellaScheda(id).then(setDocumenti).catch((e) => { setDocumenti([]); errore(e); });
    if (sezione === "solleciti" && solleciti === null) sollecitiDellaScheda(id).then(setSolleciti);
    if (sezione === "email") {
      if (registro === null) emailInviateAllaScheda(id).then(setRegistro);
      if (posta === null && !postaInCorso) void caricaPosta();
      if (caselle.length === 0) leggiCaselle().then((c) => { setCaselle(c.caselle); setDa((prima) => prima || (c.caselle.length === 1 ? c.caselle[0].indirizzo : "")); });
    }
  }, [sezione, id]); // eslint-disable-line react-hooks/exhaustive-deps

  const apriMessaggio = async (m: MessaggioPosta) => {
    if (!id) return;
    const chiave = `${m.casella}|${m.cartella}|${m.uid}`;
    setLeggendo(chiave);
    try { setLetto(await leggiMessaggio(id, m)); } catch (e) { errore(e); } finally { setLeggendo(null); }
  };
  const rispondi = (m: MessaggioLetto) => {
    setA(m.ricevuto ? m.da : (m.a.find((x) => suoi.includes(x)) ?? suoi[0] ?? ""));
    setOggetto(oggettoRisposta(m.oggetto));
    if (caselle.some((c) => c.indirizzo === m.casella)) setDa(m.casella);
    const citato = m.testo.split("\n").slice(0, 40).map((r) => `> ${r}`).join("\n");
    setTesto(`\n\n\nIl ${oraIt(m.data)} ${m.da} ha scritto:\n${citato}`);
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>("[data-scheda-scrivi] textarea")?.focus());
  };
  const spedisci = async () => {
    if (!id) return;
    const dest = leggiIndirizzi(a); const copia = leggiIndirizzi(cc);
    if (!da) { toast({ title: "Scegli la casella da cui spedire", variant: "destructive" }); return; }
    if (dest.validi.length === 0 || dest.scartati.length > 0 || copia.scartati.length > 0) { toast({ title: "Controlla gli indirizzi", description: [...dest.scartati, ...copia.scartati].join(", ") || "Manca il destinatario.", variant: "destructive" }); return; }
    if (!oggetto.trim() || !testo.trim()) { toast({ title: "Mancano l'oggetto o il messaggio", variant: "destructive" }); return; }
    setInvio(true);
    try {
      await scriviAllaScheda({ anagrafica_id: id, da, a: dest.validi, cc: copia.validi, oggetto: oggetto.trim(), testo });
      toast({ title: "Messaggio inviato", description: `A ${dest.validi.join(", ")} da ${da}.` });
      setOggetto(""); setTesto(""); setCc("");
      emailInviateAllaScheda(id).then(setRegistro);
    } catch (e) { errore(e); } finally { setInvio(false); }
  };

  const rate = useMemo(() => (scadenze ?? []).filter((s) => !soloAperte || s.stato !== "saldata").sort((x, y) => x.data_scadenza.localeCompare(y.data_scadenza)), [scadenze, soloAperte]);
  const totali = useMemo(() => {
    const t = { incassare: 0, incassiScaduti: 0, pagare: 0, pagamentiScaduti: 0 };
    for (const s of scadenze ?? []) {
      if (s.stato === "saldata") continue;
      if (s.verso === "incasso") { t.incassare += s.residuo; if (s.stato === "scaduta") t.incassiScaduti += s.residuo; }
      else { t.pagare += s.residuo; if (s.stato === "scaduta") t.pagamentiScaduti += s.residuo; }
    }
    return t;
  }, [scadenze]);

  const apriDocumento = async (d: DocumentoScheda) => {
    if (d.origine === "gestionale") { onClose(); onApriDocumento(d.id); return; }
    try { setArchivioAperta(await leggiFatturaStorica(d.id)); } catch (e) { errore(e); }
  };

  const voce = "justify-start gap-2 px-3 py-2 text-left data-[state=active]:bg-dept data-[state=active]:text-dept-foreground";
  return (
    <>
      <Dialog open={anagrafica !== null && !modifica} onOpenChange={(o) => { if (!o) onClose(); }}>
        <DialogContent className="max-w-6xl h-[88vh] flex flex-col gap-3 overflow-hidden" data-scheda-anagrafica>
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              {anagrafica?.ragione_sociale}
              <span className="text-xs font-normal text-muted-foreground">{[anagrafica?.is_cliente && "cliente", anagrafica?.is_fornitore && "fornitore"].filter(Boolean).join(" e ")} · {anagrafica?.codice}</span>
            </DialogTitle>
          </DialogHeader>
          {anagrafica && (
            <Tabs value={sezione} onValueChange={setSezione} orientation="vertical" className="flex min-h-0 flex-1 gap-4">
              <TabsList className="flex h-auto w-52 shrink-0 flex-col items-stretch justify-start gap-1 bg-muted/50 p-2" aria-label="Sezioni della scheda">
                <TabsTrigger className={voce} value="dati"><User className="h-4 w-4" /> Dati anagrafici</TabsTrigger>
                <TabsTrigger className={voce} value="estratto"><Receipt className="h-4 w-4" /> Estratto conto</TabsTrigger>
                <TabsTrigger className={voce} value="documenti"><FileText className="h-4 w-4" /> Fatture e documenti</TabsTrigger>
                <TabsTrigger className={voce} value="email"><Mail className="h-4 w-4" /> Email</TabsTrigger>
                <TabsTrigger className={voce} value="solleciti"><BellRing className="h-4 w-4" /> Solleciti</TabsTrigger>
                <p className="mt-auto px-1 pt-3 text-[11px] leading-snug text-muted-foreground">↑ ↓ cambiano sezione · Tab entra nel contenuto · Esc chiude</p>
              </TabsList>

              <TabsContent value="dati" className="data-[state=inactive]:hidden mt-0 min-h-0 flex-1 overflow-y-auto pr-1">
                <Riga nome="Ragione sociale">{anagrafica.ragione_sociale}</Riga>
                <Riga nome="Partita IVA">{anagrafica.partita_iva}</Riga>
                <Riga nome="Codice fiscale">{anagrafica.codice_fiscale}</Riga>
                <Riga nome="Codice SDI">{anagrafica.codice_sdi}</Riga>
                <Riga nome="Email">{anagrafica.email}</Riga>
                <Riga nome="PEC">{anagrafica.pec}</Riga>
                <Riga nome="Telefono">{anagrafica.telefono}</Riga>
                <Riga nome="Indirizzo">{[anagrafica.indirizzo, [anagrafica.cap, anagrafica.citta, anagrafica.provincia && `(${anagrafica.provincia})`].filter(Boolean).join(" "), anagrafica.nazione].filter(Boolean).join(" · ")}</Riga>
                <Riga nome="Pagamento">{anagrafica.pagamento}</Riga>
                <Riga nome="Banca d'appoggio">{anagrafica.banca_appoggio}</Riga>
                <Riga nome="Fido">{anagrafica.fido != null ? eur(anagrafica.fido) : null}</Riga>
                {anagrafica.is_cliente && <Riga nome="Recupero crediti">{anagrafica.esonera_recupero_crediti ? "Esonerato: nessun sollecito" : "Attivo"}</Riga>}
                {puoScrivere && <Button className="mt-4" variant="outline" onClick={() => setModifica(true)}><Pencil className="mr-1 h-4 w-4" /> Modifica i dati</Button>}
              </TabsContent>

              <TabsContent value="estratto" className="data-[state=inactive]:hidden mt-0 flex min-h-0 flex-1 flex-col gap-2">
                {scadenze === null ? <Vuoto><Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> Leggo lo scadenzario…</Vuoto> : (
                  <>
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
                      {(anagrafica.is_cliente || totali.incassare !== 0) && <span>Da incassare <b className="tabular-nums">{eur(totali.incassare)}</b> · scaduto <b className="tabular-nums">{eur(totali.incassiScaduti)}</b></span>}
                      {(anagrafica.is_fornitore || totali.pagare !== 0) && <span>Da pagare <b className="tabular-nums">{eur(totali.pagare)}</b> · scaduto <b className="tabular-nums">{eur(totali.pagamentiScaduti)}</b></span>}
                      <Button size="sm" variant="outline" aria-pressed={soloAperte} className="ml-auto aria-pressed:bg-dept aria-pressed:text-dept-foreground" onClick={() => setSoloAperte((v) => !v)}>Solo da saldare</Button>
                    </div>
                    <div className="min-h-0 flex-1 overflow-auto border border-border">
                      {rate.length === 0 ? <Vuoto>{soloAperte ? "Niente da saldare." : "Nessuna scadenza."}</Vuoto> : (
                        <table className="w-full text-sm">
                          <thead className="sticky top-0 bg-muted text-left text-xs uppercase text-muted-foreground"><tr><th className="px-2 py-1.5">Documento</th><th className="px-2">Del</th><th className="px-2">Scadenza</th><th className="px-2 text-right">Importo</th><th className="px-2 text-right">Saldato</th><th className="px-2 text-right">Residuo</th><th className="px-2">Stato</th></tr></thead>
                          <tbody>
                            {rate.map((s) => (
                              <tr key={s.id} className="border-t border-border/60">
                                <td className="px-2 py-1 whitespace-nowrap">{s.verso === "incasso" ? "Da incassare" : "Da pagare"} · {documentoDi(s)}{s.origine === "mexal" && <span className="text-xs text-muted-foreground"> · Mexal</span>}</td>
                                <td className="px-2 whitespace-nowrap">{dataIt(s.documento_data)}</td>
                                <td className="px-2 whitespace-nowrap">{dataIt(s.data_scadenza)}</td>
                                <td className="px-2 text-right tabular-nums">{eur(s.importo)}</td>
                                <td className="px-2 text-right tabular-nums">{eur(s.pagato)}</td>
                                <td className="px-2 text-right tabular-nums font-semibold">{eur(s.residuo)}</td>
                                <td className="px-2 whitespace-nowrap">{s.residuo < 0 ? "A credito" : STATO[s.stato] ?? s.stato}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </>
                )}
              </TabsContent>

              <TabsContent value="documenti" className="data-[state=inactive]:hidden mt-0 min-h-0 flex-1 overflow-auto border border-border">
                {documenti === null ? <Vuoto><Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> Leggo i documenti…</Vuoto> : documenti.length === 0 ? <Vuoto>Nessun documento per questa scheda.</Vuoto> : (
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-muted text-left text-xs uppercase text-muted-foreground"><tr><th className="px-2 py-1.5">Data</th><th className="px-2">Documento</th><th className="px-2">Numero</th><th className="px-2 text-right">Totale</th><th className="px-2">Stato</th></tr></thead>
                    <tbody>
                      {documenti.map((d) => (
                        <tr key={`${d.origine}-${d.id}`} tabIndex={0} role="button" className="cursor-pointer border-t border-border/60 hover:bg-dept-soft/40 focus:bg-dept-soft/60 focus:outline-none"
                          onClick={() => apriDocumento(d)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void apriDocumento(d); } if (e.key === "ArrowDown") { e.preventDefault(); (e.currentTarget.nextElementSibling as HTMLElement | null)?.focus(); } if (e.key === "ArrowUp") { e.preventDefault(); (e.currentTarget.previousElementSibling as HTMLElement | null)?.focus(); } }}>
                          <td className="px-2 py-1 whitespace-nowrap">{dataIt(d.data)}</td>
                          <td className="px-2">{d.tipo}</td>
                          <td className="px-2 font-mono">{d.numero}</td>
                          <td className="px-2 text-right tabular-nums">{eur(d.totale)}</td>
                          <td className="px-2 whitespace-nowrap">{d.origine === "archivio" ? <span className="inline-flex items-center gap-1"><Lock className="h-3 w-3" /> sola lettura</span> : d.stato}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </TabsContent>

              <TabsContent value="email" className="data-[state=inactive]:hidden mt-0 grid min-h-0 flex-1 grid-cols-2 gap-3">
                <div className="flex min-h-0 flex-col gap-2">
                  <div className="flex items-center gap-2 text-sm">
                    <span className="font-semibold">Posta con {suoi.length > 0 ? suoi.join(", ") : "questa scheda"}</span>
                    <Button size="sm" variant="outline" className="ml-auto" disabled={postaInCorso} onClick={caricaPosta}>{postaInCorso ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1 h-4 w-4" />} Aggiorna</Button>
                  </div>
                  {suoi.length === 0 && <p className="border border-amber-600/50 bg-amber-50 px-2 py-1 text-xs text-amber-900">La scheda non ha un indirizzo email: aggiungilo nei dati anagrafici per vedere e scrivere la posta.</p>}
                  {posta?.avvisi.map((x) => <p key={x} className="border border-amber-600/50 bg-amber-50 px-2 py-1 text-xs text-amber-900">{x}</p>)}
                  <div className="min-h-0 flex-1 overflow-auto border border-border">
                    {posta === null ? <Vuoto><Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> Leggo le caselle…</Vuoto> : posta.messaggi.length === 0 ? <Vuoto>Nessun messaggio nelle caselle.</Vuoto> : posta.messaggi.map((m) => {
                      const chiave = `${m.casella}|${m.cartella}|${m.uid}`;
                      const aperto = letto && `${letto.casella}|${letto.cartella}|${letto.uid}` === chiave;
                      return (
                        <button key={chiave} type="button" data-messaggio onClick={() => apriMessaggio(m)}
                          onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); (e.currentTarget.nextElementSibling as HTMLElement | null)?.focus(); } if (e.key === "ArrowUp") { e.preventDefault(); (e.currentTarget.previousElementSibling as HTMLElement | null)?.focus(); } }}
                          className={`block w-full border-b border-border/60 px-2 py-1.5 text-left text-sm hover:bg-dept-soft/40 focus:bg-dept-soft/60 focus:outline-none ${aperto ? "bg-dept-soft/60" : ""}`}>
                          <span className="flex items-center gap-2 text-xs text-muted-foreground">
                            <span className={`rounded-sm px-1 ${m.ricevuto ? "bg-dept text-dept-foreground" : "bg-muted"}`}>{m.ricevuto ? "Ricevuta" : "Inviata"}</span>
                            {oraIt(m.data)} · {m.ricevuto ? `da ${m.da}` : `a ${m.a[0] ?? ""}`} · {m.casella}
                            {leggendo === chiave && <Loader2 className="h-3 w-3 animate-spin" />}
                          </span>
                          <span className="block truncate font-medium">{m.oggetto}</span>
                        </button>
                      );
                    })}
                    {registro && registro.length > 0 && (
                      <>
                        <p className="sticky top-0 border-y border-border bg-muted px-2 py-1 text-xs font-semibold uppercase text-muted-foreground">Registro degli invii dal Gestionale ({registro.length})</p>
                        {registro.map((r) => (
                          <button key={r.id} type="button" onClick={() => { setLetto(null); setRegistroAperta(registroAperta === r.id ? null : r.id); }} className="block w-full border-b border-border/60 px-2 py-1.5 text-left text-sm hover:bg-dept-soft/40 focus:bg-dept-soft/60 focus:outline-none">
                            <span className="text-xs text-muted-foreground">{oraIt(r.creato_il)} · da {r.mittente} a {r.destinatari.join(", ")}{r.esito === "errore" && <b className="text-destructive"> · non riuscita</b>}{r.allegato_nome && ` · allegati: ${r.allegato_nome}`}</span>
                            <span className="block truncate font-medium">{r.oggetto}</span>
                            {registroAperta === r.id && <span className="mt-1 block whitespace-pre-wrap border-l-2 border-dept pl-2 text-xs">{r.esito === "errore" ? `${r.errore ?? ""}\n\n` : ""}{r.testo}</span>}
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                </div>

                <div className="flex min-h-0 flex-col gap-2 overflow-y-auto pr-1">
                  {letto && (
                    <div className="border border-border">
                      <div className="flex items-start gap-2 border-b border-border bg-muted/60 px-2 py-1.5 text-sm">
                        <MailOpen className="mt-0.5 h-4 w-4 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold">{letto.oggetto}</div>
                          <div className="text-xs text-muted-foreground">{oraIt(letto.data)} · da {letto.da} a {letto.a.join(", ")}</div>
                          {letto.allegati.length > 0 && <div className="text-xs text-muted-foreground">Allegati (da aprire nella casella): {letto.allegati.join(", ")}</div>}
                        </div>
                        {puoScrivere && <Button size="sm" variant="outline" onClick={() => rispondi(letto)}><Reply className="mr-1 h-4 w-4" /> Rispondi</Button>}
                      </div>
                      <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words px-2 py-2 font-sans text-sm">{letto.testo || "(messaggio senza testo)"}</pre>
                    </div>
                  )}
                  {puoScrivere && (
                    <form data-scheda-scrivi className="space-y-2 border border-border p-2" onSubmit={(e) => { e.preventDefault(); void spedisci(); }}>
                      <p className="text-sm font-semibold">Scrivi</p>
                      <label className="grid grid-cols-[70px_1fr] items-center gap-2 text-sm">Da
                        <select value={da} onChange={(e) => setDa(e.target.value)} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                          <option value="">{caselle.length === 0 ? "Nessuna casella configurata" : "Scegli la casella"}</option>
                          {caselle.map((c) => <option key={c.indirizzo} value={c.indirizzo}>{c.indirizzo}</option>)}
                        </select>
                      </label>
                      <label className="grid grid-cols-[70px_1fr] items-center gap-2 text-sm">A <Input value={a} onChange={(e) => setA(e.target.value)} placeholder="indirizzo del destinatario" /></label>
                      <label className="grid grid-cols-[70px_1fr] items-center gap-2 text-sm">Copia <Input value={cc} onChange={(e) => setCc(e.target.value)} placeholder="facoltativa" /></label>
                      <label className="grid grid-cols-[70px_1fr] items-center gap-2 text-sm">Oggetto <Input value={oggetto} onChange={(e) => setOggetto(e.target.value)} maxLength={200} /></label>
                      <Textarea value={testo} onChange={(e) => setTesto(e.target.value)} rows={9} placeholder="Messaggio" />
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">Parte dalla casella scelta, con la firma e il logo impostati in Impostazioni › Mail. Resta nel registro della scheda.</span>
                        <Button type="submit" className="ml-auto" disabled={invio || caselle.length === 0}>{invio ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Send className="mr-1 h-4 w-4" />} Invia</Button>
                      </div>
                    </form>
                  )}
                </div>
              </TabsContent>

              <TabsContent value="solleciti" className="data-[state=inactive]:hidden mt-0 min-h-0 flex-1 overflow-auto border border-border">
                {solleciti === null ? <Vuoto><Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> Leggo i solleciti…</Vuoto> : solleciti.length === 0 ? <Vuoto>Nessun avviso di pagamento inviato a questa scheda.</Vuoto> : (
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-muted text-left text-xs uppercase text-muted-foreground"><tr><th className="px-2 py-1.5">Inviato il</th><th className="px-2">Avviso</th><th className="px-2 text-right">Scaduto</th><th className="px-2">A</th></tr></thead>
                    <tbody>{solleciti.map((s) => <tr key={s.id} className="border-t border-border/60"><td className="px-2 py-1 whitespace-nowrap">{oraIt(s.creato_il)}</td><td className="px-2">{ROMANI[s.numero_avviso] ?? s.numero_avviso}</td><td className="px-2 text-right tabular-nums">{eur(s.totale)}</td><td className="px-2">{s.destinatari.join(", ")}</td></tr>)}</tbody>
                  </table>
                )}
              </TabsContent>
            </Tabs>
          )}
        </DialogContent>
      </Dialog>
      <AnagraficaDialog open={modifica} anagrafica={anagrafica} onOpenChange={setModifica} onSaved={() => { setModifica(false); onSalvata(); }} />
      <FatturaArchivioDialog fattura={archivioAperta} onClose={() => setArchivioAperta(null)} />
    </>
  );
};
export default SchedaAnagraficaDialog;
