import { Fragment, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, lazy, Suspense } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Boxes, Building2, ChevronRight, Pencil, Plus, Loader2, Scissors, Undo2, Archive, Flame, QrCode, DatabaseBackup, Landmark, Warehouse, FileText, Settings, Users } from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import {
  elencoArticoli, elencoVarianti, elencoAttributi, elencoReparti, fornitoriDegliAcquisti, archiviaArticolo, archiviaVariante, impostaRepartiArticolo, aggiornaVariantiInBlocco,
  giacenzeVarianti, giacenzeBagni, elencoPezze, caricaPezza, tagliaPezza, elencoMovimenti, stornaMovimento,
} from "@/lib/gestionale/api";
import { elencoAnagrafiche, elencoAliquote, type Anagrafica, type AliquotaIva } from "@/lib/gestionale/documenti";
import DocumentiTab from "@/components/gestionale/DocumentiTab";
import ScadenzarioTab from "@/components/gestionale/ScadenzarioTab";
import PrimaNotaTab from "@/components/gestionale/PrimaNotaTab";
import RegistriIvaTab from "@/components/gestionale/RegistriIvaTab";
import EstrattoContoTab from "@/components/gestionale/EstrattoContoTab";
import InventarioTab from "@/components/gestionale/InventarioTab";
import { BankAccountsView } from "@/components/contabilita/BankAccountsView";
import { BankBalances } from "@/components/contabilita/BankBalances";
import { canViewBankAccounts } from "@/lib/bank-management";
import { useAuth } from "@/hooks/useAuth";
import { gestisciTasto } from "@/lib/gestionale/tastiera";
import { ascoltaIndietro, qualcosaAperto } from "@/lib/indietro";
import { RecuperoCreditiTab } from "@/components/gestionale/RecuperoCreditiTab";
import { AssociaCompetenzeTab } from "@/components/gestionale/AssociaCompetenzeTab";
import { ModificaMassivaDialog } from "@/components/gestionale/ModificaMassivaDialog";
import { AttributiTab } from "@/components/gestionale/AttributiTab";
import { RepartiTab } from "@/components/gestionale/RepartiTab";
import { StoriaProdottoDialog } from "@/components/gestionale/StoriaProdottoDialog";
import { FornitoreArticoloDialog } from "@/components/gestionale/FornitoreArticoloDialog";
import { NuovoProdottoDialog } from "@/components/gestionale/NuovoProdottoDialog";
import { registroAttributi, type Attributo } from "@/lib/gestionale/attributi";
import { FORMATI_ETICHETTE, creaPdfEtichette, type FormatoEtichette } from "@/lib/gestionale/etichette-pdf";
import { trovaPezza } from "@/lib/gestionale/api";
import { DatiAziendaDialog } from "@/components/gestionale/FatturaElettronica";
import { CopiaSicurezzaDialog } from "@/components/gestionale/CopiaSicurezza";
import { ImpostazioniEmail } from "@/components/gestionale/ImpostazioniEmail";
import { ArchivioFattureTab } from "@/components/gestionale/ArchivioFattureTab";
import { ImportaArticoliMexal } from "@/components/gestionale/ImportaArticoliMexal";
import { ImpostazioniAvvio, ImpostazioniClaude, ImpostazioniIva, ImpostazioniServizi } from "@/components/gestionale/ImpostazioniGenerali";
import { ImpostazioniSdi } from "@/components/gestionale/ImpostazioniSdi";
import { AvvisoCreditoOpenapi } from "@/components/gestionale/AvvisoCreditoOpenapi";
import { AvvisoCopiaNotturna, CopiaNotturna } from "@/components/gestionale/CopiaNotturna";
import { ImpostazioniPagamentoOnline } from "@/components/gestionale/ImpostazioniPagamentoOnline";
import { ImpostazioniWhatsApp } from "@/components/gestionale/ImpostazioniWhatsApp";
import { PonteMagazzino } from "@/components/gestionale/PonteMagazzino";
import { CorreggiAccenti } from "@/components/gestionale/CorreggiAccenti";
import { RaggruppaArticoli } from "@/components/gestionale/RaggruppaArticoli";
import { archiviaInArrivo } from "@/lib/gestionale/sdi";
import { leggiAzienda } from "@/lib/gestionale/azienda";
import { CondizioniDialog } from "@/components/gestionale/ScadenzarioTab";
import { giorniDallUltimaCopia } from "@/lib/gestionale/copia-sicurezza";
import { elencoCondizioni, type CondizionePagamento } from "@/lib/gestionale/scadenzario";
import AnagraficheTab from "@/components/gestionale/AnagraficheTab";
import { ascoltaSchedaAnagrafica, caricaRiferimentiVoci } from "@/lib/gestionale/scheda-anagrafica";
const CollegamentiDialog = lazy(() => import("@/components/gestionale/CollegamentiDialog"));
const SchedaAnagraficaDialog = lazy(() => import("@/components/gestionale/SchedaAnagraficaDialog"));
import type { ModoInvio } from "@/components/gestionale/DocumentiTab";
import { varantiDaCambiare, type CampiInBlocco } from "@/lib/gestionale/listino-reparti";
import {
  CATEGORIA_LABEL, REPARTI, REPARTO_LABEL, descriviVariante, numeroOppureNull, ricordaAttributi, ricordaReparti, type RepartoScheda,
  type Articolo, type Variante, type Categoria, type UnitaMisura, type Reparto, type GiacenzaBagno,
  type PezzaGiacenza, type Movimento,
} from "@/lib/gestionale/types";

/** La Contabilità tiene il 2026 nella chiave «main» e gli altri anni in «main-ANNO»: stessa regola qui. */
const ANNO_BASE_CONTABILITA = 2026;

/** Le aree del Gestionale e le schede di ciascuna. In Impostazioni sta tutto quello che serve per configurarlo. */
/** Ogni area ha il suo colore: si riconosce a colpo d'occhio dove si è (pulsante dell'area, schede, fascia del titolo, bordo, riga e campo selezionati). */
const COLORE_AREA: Record<string, { pieno: string; tenue: string; tinte: [number, number, number] }> = {
  contabilita: { pieno: "152 62% 26%", tenue: "152 42% 92%", tinte: [152, 196, 84] },    // verde
  magazzino: { pieno: "26 88% 40%", tenue: "32 80% 92%", tinte: [26, 350, 50] },         // arancio
  documenti: { pieno: "214 78% 38%", tenue: "214 70% 93%", tinte: [214, 268, 172] },     // blu
  anagrafica: { pieno: "184 72% 27%", tenue: "184 45% 92%", tinte: [184, 232, 140] },     // petrolio
  impostazioni: { pieno: "272 40% 38%", tenue: "272 40% 94%", tinte: [272, 325, 225] },  // viola
};
/** Le variabili di colore di un'area. Le tre tinte (quella dell'area e due vicine) servono ai pulsanti affiancati: due vicini non sono mai uguali (vedi index.css). */
const variabiliArea = (codice: string): Record<string, string> => {
  const c = COLORE_AREA[codice];
  const v: Record<string, string> = { "--dept": c.pieno, "--dept-soft": c.tenue, "--dept-foreground": "0 0% 100%", "--primary": c.pieno, "--primary-foreground": "0 0% 100%", "--ring": c.pieno };
  c.tinte.forEach((h, i) => { v[`--g${i + 1}`] = i === 0 ? c.pieno : `${h} 62% 34%`; v[`--t${i + 1}`] = `${h} 72% 86%`; v[`--b${i + 1}`] = `${h} 55% 42%`; });
  return v;
};
const stileArea = (codice: string) => variabiliArea(codice) as React.CSSProperties;
const MACRO: { codice: string; nome: string; icona: typeof Boxes; schede: { valore: string; nome: string }[] }[] = [
  { codice: "contabilita", nome: "Contabilità", icona: Landmark, schede: [{ valore: "cont-generale", nome: "Cassa e competenze" }, { valore: "banche", nome: "Banche" }, { valore: "scadenzario", nome: "Scadenzario" }, { valore: "recupero", nome: "Recupero crediti" }, { valore: "associa-competenze", nome: "Associa competenze" }, { valore: "cont-stipendi", nome: "Stipendi" }, { valore: "estratto-conto", nome: "Estratto conto" }, { valore: "prima-nota", nome: "Prima nota" }, { valore: "registri-iva", nome: "Registri IVA" }] },
  { codice: "magazzino", nome: "Magazzino", icona: Warehouse, schede: [{ valore: "articoli", nome: "Articoli e varianti" }, { valore: "movimenti", nome: "Movimenti" }, { valore: "inventario", nome: "Inventario" }, { valore: "attributi", nome: "Attributi" }, { valore: "reparti", nome: "Reparti" }, { valore: "mag-scorte", nome: "Scorte e sfridi" }] },
  { codice: "documenti", nome: "Documenti", icona: FileText, schede: [{ valore: "documenti", nome: "Documenti" }] },
  { codice: "anagrafica", nome: "Anagrafica", icona: Users, schede: [{ valore: "anagrafiche", nome: "Clienti e fornitori" }] },
  { codice: "impostazioni", nome: "Impostazioni", icona: Settings, schede: [{ valore: "imp-mail", nome: "Mail" }, { valore: "imp-azienda", nome: "Dati azienda" }, { valore: "imp-iva", nome: "Aliquote IVA" }, { valore: "imp-pagamenti", nome: "Condizioni di pagamento" }, { valore: "imp-avvio", nome: "Avvio e numerazione" }, { valore: "imp-servizi", nome: "Servizi" }, { valore: "imp-magazzino", nome: "Magazzino unico" }, { valore: "imp-copia", nome: "Copia di sicurezza" }, { valore: "archivio", nome: "Importa da Mexal" }] },
];

const fmtQta = (n: number) => new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 }).format(n);
const fmtData = (iso: string) =>
  new Date(iso).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const messaggio = (e: unknown) => (e instanceof Error ? e.message : String(e));
const errore = (e: unknown) => toast({ title: "Errore", description: messaggio(e), variant: "destructive" });


/* ------------------------------------------------------------------ */
/* Reparti: chi può usare un articolo del listino                      */
/* ------------------------------------------------------------------ */
/** Le caselle dei reparti: un articolo può stare in più d'uno. */
const RepartiPicker = ({ valore, onChange }: { valore: Reparto[]; onChange: (v: Reparto[]) => void }) => (
  <div className="flex flex-wrap gap-2 mt-1">
    {REPARTI.map((r) => {
      const scelto = valore.includes(r);
      return (
        <Button
          key={r}
          type="button"
          size="sm"
          variant={scelto ? "default" : "outline"}
          onClick={() => onChange(scelto ? valore.filter((x) => x !== r) : [...valore, r])}
        >
          {REPARTO_LABEL[r]}
        </Button>
      );
    })}
  </div>
);

/** Cambia i reparti di un articolo che esiste già. */
const RepartiDialog = ({ articolo, onClose, onSaved }: { articolo: Articolo | null; onClose: () => void; onSaved: () => void }) => {
  const [scelti, setScelti] = useState<Reparto[]>([]);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setScelti(articolo?.reparti ?? []); }, [articolo]);
  if (!articolo) return null;
  const salva = async () => {
    setSaving(true);
    try {
      await impostaRepartiArticolo(articolo.id, scelti);
      toast({ title: "Reparti aggiornati", description: scelti.length ? `${articolo.nome}: ${scelti.map((r) => REPARTO_LABEL[r]).join(", ")}.` : `${articolo.nome} non è assegnato a nessun reparto: resta a listino ma i reparti non lo vedono.` });
      onSaved();
      onClose();
    } catch (e) { errore(e); } finally { setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={(a) => { if (!a) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Reparti di «{articolo.nome}»</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">
          In Vendite ogni reparto vede solo gli articoli che gli sono stati assegnati. Un articolo può stare in più reparti.
        </p>
        <RepartiPicker valore={scelti} onChange={setScelti} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Annulla</Button>
          <Button disabled={saving} onClick={salva}>{saving ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : null}Salva</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** Mette gli stessi valori su tutte le varianti di un articolo: utile quando i colori sono tanti
 *  e cambiano solo nel nome. Mostra sempre quante varianti cambierebbero prima di scrivere. */
const VariantiInBloccoDialog = ({ articolo, varianti, onClose, onSaved }: {
  articolo: Articolo | null; varianti: Variante[]; onClose: () => void; onSaved: () => void;
}) => {
  const [altezza, setAltezza] = useState("");
  const [spessore, setSpessore] = useState("");
  const [prezzo, setPrezzo] = useState("");
  const [costo, setCosto] = useState("");
  const [soloVuoti, setSoloVuoti] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => { setAltezza(""); setSpessore(""); setPrezzo(""); setCosto(""); setSoloVuoti(true); }, [articolo]);

  const numero = (t: string) => { const n = Number(t.replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : null; };
  const campi: CampiInBlocco = { altezza_cm: numero(altezza), spessore_mm: numero(spessore), prezzo_um: numero(prezzo), costo_um: numero(costo) };
  const daCambiare = articolo ? varantiDaCambiare(varianti, articolo.id, campi, soloVuoti) : [];
  const sue = articolo ? varianti.filter((v) => v.articolo_id === articolo.id && !v.archiviato_il).length : 0;

  if (!articolo) return null;

  const salva = async () => {
    setSaving(true);
    try {
      // le varianti con lo stesso identico cambiamento si scrivono insieme
      const gruppi = new Map<string, string[]>();
      for (const v of daCambiare) {
        const chiave = JSON.stringify(v.patch);
        gruppi.set(chiave, [...(gruppi.get(chiave) ?? []), v.id]);
      }
      for (const [chiave, ids] of gruppi) await aggiornaVariantiInBlocco(ids, JSON.parse(chiave));
      toast({ title: "Varianti aggiornate", description: `${daCambiare.length} varianti di ${articolo.nome}.` });
      onSaved();
      onClose();
    } catch (e) { errore(e); } finally { setSaving(false); }
  };

  return (
    <Dialog open onOpenChange={(a) => { if (!a) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Tutte le varianti di «{articolo.nome}»</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">
          {sue} varianti. Riempi solo i campi che vuoi mettere su tutte: gli altri restano come sono.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>Altezza pezza (cm)</Label><Input inputMode="decimal" value={altezza} onChange={(e) => setAltezza(e.target.value)} placeholder="200" /></div>
          <div><Label>Spessore (mm)</Label><Input inputMode="decimal" value={spessore} onChange={(e) => setSpessore(e.target.value)} placeholder="2" /></div>
          <div><Label>Prezzo di vendita ({articolo.um === "m2" ? "al m²" : articolo.um === "m" ? "al metro" : "al pezzo"})</Label><Input inputMode="decimal" value={prezzo} onChange={(e) => setPrezzo(e.target.value)} /></div>
          <div><Label>Costo d'acquisto</Label><Input inputMode="decimal" value={costo} onChange={(e) => setCosto(e.target.value)} /></div>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={soloVuoti} onChange={(e) => setSoloVuoti(e.target.checked)} />
          Riempi solo dove manca il valore (non sovrascrive quelli già messi)
        </label>
        <p className="text-sm">
          {daCambiare.length === 0
            ? "Così non cambierebbe niente."
            : `Cambierebbero ${daCambiare.length} varianti su ${sue}.`}
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Annulla</Button>
          <Button disabled={saving || daCambiare.length === 0} onClick={salva}>
            {saving ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : null}Applica a {daCambiare.length} varianti
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/* ------------------------------------------------------------------ */
/* Dialog: carico pezza / taglio                                       */
/* ------------------------------------------------------------------ */
const CaricoDialog = ({ variante, open, onOpenChange, onSaved }: { variante: Variante | null; open: boolean; onOpenChange: (o: boolean) => void; onSaved: () => void }) => {
  const [metri, setMetri] = useState("");
  const [bagno, setBagno] = useState("");
  const [posizione, setPosizione] = useState("");
  const [fornitore, setFornitore] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => { if (open) { setMetri(""); setPosizione(""); } }, [open]);

  const salva = async () => {
    const m = numeroOppureNull(metri);
    if (!variante || m == null || m <= 0) {
      toast({ title: "Dati mancanti", description: "Indica i metri della pezza.", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const pezza = await caricaPezza({
        varianteId: variante.id, metri: m,
        codiceBagno: bagno.trim() || null, posizione: posizione.trim() || null, fornitore: fornitore.trim() || null,
      });
      toast({ title: "Pezza caricata", description: `Codice ${pezza.codice} · ${fmtQta(m)} m` });
      onSaved();
      onOpenChange(false);
    } catch (e) { errore(e); } finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Carica pezza{variante ? ` · ${variante.codice}` : ""}</DialogTitle></DialogHeader>
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Metri</Label><Input inputMode="decimal" value={metri} onChange={(e) => setMetri(e.target.value)} autoFocus /></div>
            <div><Label>Bagno</Label><Input value={bagno} onChange={(e) => setBagno(e.target.value)} placeholder="Numero bagno del fornitore" /></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Posizione</Label><Input value={posizione} onChange={(e) => setPosizione(e.target.value)} placeholder="Scaffale A2" /></div>
            <div><Label>Fornitore</Label><Input value={fornitore} onChange={(e) => setFornitore(e.target.value)} /></div>
          </div>
          <p className="text-xs text-muted-foreground">Bagno e fornitore restano compilati per caricare più pezze dello stesso arrivo.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Chiudi</Button>
          <Button onClick={salva} disabled={saving}>{saving && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}Carica</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const TaglioDialog = ({ pezza, onClose, onSaved }: { pezza: PezzaGiacenza | null; onClose: () => void; onSaved: () => void }) => {
  const [metri, setMetri] = useState("");
  const [rif, setRif] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => { if (pezza) { setMetri(""); setRif(""); } }, [pezza]);
  if (!pezza) return null;

  const salva = async () => {
    const m = numeroOppureNull(metri);
    if (m == null || m <= 0) {
      toast({ title: "Dati mancanti", description: "Indica i metri tagliati.", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const residuo = await tagliaPezza({ pezzaId: pezza.id, metri: m, rifTipo: rif.trim() ? "ordine" : null, rifId: rif.trim() || null });
      toast({ title: "Taglio registrato", description: `${pezza.codice}: restano ${fmtQta(residuo)} m` });
      onSaved();
      onClose();
    } catch (e) { errore(e); } finally { setSaving(false); }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Taglio da {pezza.codice}</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">
          Residuo attuale: <strong>{fmtQta(pezza.residuo_m)} m</strong>{pezza.codice_bagno ? ` · bagno ${pezza.codice_bagno}` : ""}
        </p>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>Metri tagliati</Label><Input inputMode="decimal" value={metri} onChange={(e) => setMetri(e.target.value)} autoFocus /></div>
          <div><Label>Ordine di riferimento</Label><Input value={rif} onChange={(e) => setRif(e.target.value)} placeholder="Facoltativo" /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Annulla</Button>
          <Button onClick={salva} disabled={saving}>{saving && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}Registra taglio</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/* ------------------------------------------------------------------ */
/* Pagina                                                              */
/* ------------------------------------------------------------------ */
/** La Contabilità di cassa e competenze: prima era una pagina a parte, ora è una scheda dell'area Contabilità. */
const ContabilitaGenerale = lazy(() => import("./Contabilita"));
/** Il «Magazzino virtuale» dell'Hub (scorte per reparto, sotto-soglia, sfridi): ora è una scheda dell'area Magazzino. */
const MagazzinoScorte = lazy(() => import("./MagazzinoView"));

const Gestionale = () => {
  const { can } = usePermissions();
  const vedeContabilita = can("contabilita");
  const puoScrivere = can("gestionale", "write");

  const [parametri, setParametri] = useSearchParams();
  const [documentoIniziale, setDocumentoIniziale] = useState<string | null>(parametri.get("doc"));
  // arrivando da Progettazione con un preventivo appena numerato si apre subito l'invio per email
  // «1» è la vecchia forma, valeva solo per l'email
  const chiesto = parametri.get("invia");
  const [inviaSubito, setInviaSubito] = useState<ModoInvio | null>(
    chiesto === "1" || chiesto === "email" ? "email"
    : chiesto === "whatsapp" || chiesto === "entrambi" ? chiesto
    : null);
  // l'invio si apre da solo una volta sola: poi la richiesta esce anche dall'indirizzo,
  // così ricaricando la pagina o riaprendo il documento non riparte l'invio
  const invioAperto = useCallback(() => {
    setInviaSubito(null);
    setParametri((p) => { const n = new URLSearchParams(p); n.delete("invia"); return n; }, { replace: true });
  }, [setParametri]);
  const schedaChiesta = parametri.get("scheda");
  const [tab, setTabGrezzo] = useState(() => (schedaChiesta && MACRO.some((m) => m.schede.some((x) => x.valore === schedaChiesta)) ? schedaChiesta : "documenti"));
  // Entrando nel Gestionale si vede la pagina con i quattro pulsanti grandi; chi arriva per un documento o una pezza salta dentro.
  const [casa, setCasa] = useState(() => !parametri.get("doc") && !parametri.get("pezza") && !parametri.get("invia") && !parametri.get("scheda"));
  const setTab = useCallback((t: string) => { setCasa(false); setTabGrezzo(t); }, []);
  const casaRef = useRef(casa); casaRef.current = casa;
  const navigate = useNavigate();
  // la freccia «indietro» in basso fa lo stesso passo di Esc: documento → elenco → quattro pulsanti; da lì la lascia tornare alla pagina precedente
  useEffect(() => ascoltaIndietro(() => {
    if (qualcosaAperto()) return false;
    const chiudi = Array.from(radice.current?.querySelectorAll<HTMLElement>("[data-esc]") ?? []).find((el) => !el.closest("[hidden]"));
    if (chiudi) { chiudi.click(); return true; }
    if (!casaRef.current) { setCasa(true); return true; }
    return false;
  }), []);
  // Alt+0 riporta alla pagina dei quattro pulsanti
  useEffect(() => {
    const giu = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || !(e.key === "0" || e.code === "Digit0" || e.code === "Numpad0")) return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault(); setCasa(true);
    };
    window.addEventListener("keydown", giu);
    return () => window.removeEventListener("keydown", giu);
  }, []);
  useEffect(() => { if (casa) requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-casa] [data-macro]")?.focus()); }, [casa]);
  // Banche: gli stessi conti della Contabilità (saldi, movimenti, associazione alle competenze).
  // Li vede solo chi li vede già lì.
  const { user } = useAuth();
  const vedeBanche = canViewBankAccounts(user?.email);
  const [annoBanche, setAnnoBanche] = useState(new Date().getFullYear());
  const macro = useMemo(() => MACRO.map((m) => ({ ...m, schede: m.schede.filter((sc) => (sc.valore !== "banche" || vedeBanche) && ((sc.valore !== "cont-generale" && sc.valore !== "cont-stipendi") || vedeContabilita)) })), [vedeBanche, vedeContabilita]);
  const macroAttiva = macro.find((m) => m.schede.some((s) => s.valore === tab)) ?? macro[2];
  // tornando su un'area si ritrova la scheda che si stava guardando
  const ultimaScheda = useRef<Record<string, string>>({});
  ultimaScheda.current[macroAttiva.codice] = tab;
  // il colore dell'area vale anche per le finestre, che si aprono fuori dalla pagina
  useEffect(() => {
    const v = variabiliArea(macroAttiva.codice); const b = document.body;
    for (const [k, x] of Object.entries(v)) b.style.setProperty(k, x);
    b.dataset.gestionaleAperto = "1";
    return () => { for (const k of Object.keys(v)) b.style.removeProperty(k); delete b.dataset.gestionaleAperto; };
  }, [macroAttiva.codice]);
  const schedaAttiva = macroAttiva.schede.find((x) => x.valore === tab);
  const [datiAzienda, setDatiAzienda] = useState(false);
  const [copiaSicurezza, setCopiaSicurezza] = useState(false);
  const [condizioniImp, setCondizioniImp] = useState(false);
  // promemoria: se da questo computer non si scarica una copia da più di una settimana il pulsante lo dice
  const giorniCopia = useMemo(() => giorniDallUltimaCopia(), [copiaSicurezza]); // eslint-disable-line react-hooks/exhaustive-deps
  const [formatoEtichette, setFormatoEtichette] = useState<FormatoEtichette>(() => {
    try { const f = localStorage.getItem("gestionale:formato-etichette"); if (FORMATI_ETICHETTE.some((x) => x.codice === f)) return f as FormatoEtichette; } catch { /* preferenza non disponibile */ }
    return "a4-24";
  });
  const [pezzaEvidenziata, setPezzaEvidenziata] = useState<string | null>(null);
  // tutto il Gestionale si usa anche da tastiera: vedi lib/gestionale/tastiera.ts
  const radice = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const tasto = (e: KeyboardEvent) => {
      if (!radice.current || gestisciTasto(e, radice.current)) return;
      // Esc torna indietro di un passo solo: dall'area alla pagina dei quattro pulsanti, da lì alla pagina precedente (tre Esc di fila: Hub, vedi HubLink)
      if (e.key !== "Escape" || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
      if (qualcosaAperto()) return;
      const dove = e.target as HTMLElement | null;
      // dentro un campo il primo Esc lascia il campo, il secondo torna indietro
      if (dove?.matches?.("input, textarea, select, [contenteditable='true']")) { dove.blur(); return; }
      e.preventDefault();
      if (casaRef.current) { if (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0) navigate(-1); else navigate("/hub"); }
      else setCasa(true);
    };
    document.addEventListener("keydown", tasto, true);
    return () => document.removeEventListener("keydown", tasto, true);
  }, [navigate]);
  // dalla prima nota si salta al documento: la scheda Documenti si riapre su quello
  const [richiestaApertura, setRichiestaApertura] = useState(0);
  const apriDocumento = useCallback((id: string) => { setDocumentoIniziale(id); setRichiestaApertura((n) => n + 1); setTab("documenti"); }, [setTab]);
  const [anagrafiche, setAnagrafiche] = useState<Anagrafica[]>([]);
  // Scheda del cliente o fornitore: si apre da qualunque punto (anche dalla causale di una voce della Contabilità).
  const [schedaDi, setSchedaDi] = useState<string | null>(null);
  useEffect(() => ascoltaSchedaAnagrafica(setSchedaDi), []);
  // le fatture dei fornitori che il server ha scaricato da solo dallo SDI: all'apertura si mettono in archivio, una volta
  const arrivoFatto = useRef(false);
  useEffect(() => {
    if (arrivoFatto.current || !puoScrivere || anagrafiche.length === 0) return;
    arrivoFatto.current = true;
    leggiAzienda().then((a) => archiviaInArrivo(a, anagrafiche)).then((e) => {
      if (!e) return;
      if (e.importate > 0) toast({ title: `${e.importate} ${e.importate === 1 ? "fattura arrivata" : "fatture arrivate"} dallo SDI`, description: "Sono in archivio: Impostazioni › Importa da Mexal." });
      if (e.registrate > 0) toast({ title: `${e.registrate} ${e.registrate === 1 ? "fattura fornitore registrata" : "fatture fornitori registrate"}`, description: "Con le scadenze nello Scadenzario e in Contabilità." });
      if (e.associateDaSole > 0) toast({ title: `${e.associateDaSole} ${e.associateDaSole === 1 ? "fattura associata da sola ai suoi DDT" : "fatture associate da sole ai loro DDT"}`, description: "I DDT citati in fattura, o gli unici che tornavano col totale. Si rivedono in Contabilità › Archivio fatture, riquadro «Da controllare».", duration: 15000 });
      if (e.daAssociare > 0) toast({ title: `${e.daAssociare} ${e.daAssociare === 1 ? "fattura arrivata: il fornitore ha DDT da associare" : "fatture arrivate di fornitori con DDT da associare"}`, description: "Documenti › Entrata › «Da associare»: scegli i DDT che la fattura copre.", variant: "destructive", duration: 20000 });
      if (e.daControllare > 0) toast({ title: `${e.daControllare} ${e.daControllare === 1 ? "fattura fornitore da controllare" : "fatture fornitori da controllare"}`, description: "Non si è registrata da sola: Impostazioni › Importa da Mexal, riquadro «Da controllare».", variant: "destructive" });
      if (e.nonLeggibili > 0) toast({ title: `${e.nonLeggibili} file arrivati dallo SDI non leggibili`, description: "Restano registrati: avvisa chi segue il programma.", variant: "destructive" });
    }).catch(() => { arrivoFatto.current = false; });
  }, [anagrafiche, puoScrivere]);
  const [aliquote, setAliquote] = useState<AliquotaIva[]>([]);
  const [condizioni, setCondizioni] = useState<CondizionePagamento[]>([]);
  const caricaCondizioni = useCallback(async () => {
    try { setCondizioni(await elencoCondizioni()); } catch (e) { errore(e); }
  }, []);
  useEffect(() => { caricaCondizioni(); }, [caricaCondizioni]);
  const [loading, setLoading] = useState(true);
  const [articoli, setArticoli] = useState<Articolo[]>([]);
  const [varianti, setVarianti] = useState<Variante[]>([]);
  const [giacenze, setGiacenze] = useState<Record<string, { giacenza: number; impegnato: number; disponibile: number }>>({});

  const [cercaArticoli, setCercaArticoli] = useState("");
  const [articoliScelti, setArticoliScelti] = useState<Set<string>>(new Set());
  const [archiviaScelti, setArchiviaScelti] = useState<"no" | "chiedi" | string>("no");
  const [massiva, setMassiva] = useState(false);
  // gli attributi creati dall'azienda (Magazzino › Attributi): null finché il modulo non è attivo sul server
  const [attributi, setAttributi] = useState<Attributo[] | null>(null);
  const caricaAttributi = useCallback(async () => { const l = await elencoAttributi(); ricordaAttributi(registroAttributi(l ?? [])); setAttributi(l); }, []);
  useEffect(() => { void caricaAttributi(); }, [caricaAttributi]);
  const [nuovoProdotto, setNuovoProdotto] = useState(false);
  const [storiaDi, setStoriaDi] = useState<Articolo | null>(null);
  const [fornitoreDi, setFornitoreDi] = useState<Articolo | null>(null);
  // da chi è stata comprata ogni variante (dai documenti in entrata confermati)
  const [acquistiDa, setAcquistiDa] = useState<Record<string, string[]>>({});
  const caricaAcquisti = useCallback(() => { void fornitoriDegliAcquisti().then(setAcquistiDa); }, []);
  useEffect(() => { caricaAcquisti(); }, [caricaAcquisti]);
  const fornitori = useMemo(() => anagrafiche.filter((x) => x.is_fornitore && !x.archiviato_il).sort((x, y) => x.ragione_sociale.localeCompare(y.ragione_sociale, "it")), [anagrafiche]);
  /** i fornitori di un articolo: quello abituale per primo, poi quelli da cui risulta comprato */
  const fornitoriDi = useCallback((a: Articolo): string[] => {
    const nomi: string[] = [];
    const abituale = a.fornitore_id ? anagrafiche.find((x) => x.id === a.fornitore_id)?.ragione_sociale : null;
    if (abituale) nomi.push(abituale);
    for (const v of varianti) if (v.articolo_id === a.id) for (const n of acquistiDa[v.id] ?? []) if (!nomi.some((x) => x.toLowerCase() === n.toLowerCase())) nomi.push(n);
    return nomi;
  }, [anagrafiche, varianti, acquistiDa]);
  // i reparti li gestisce l'operatore (Magazzino › Reparti): null finché la tabella non c'è, e valgono i sei di sempre
  const [repartiElenco, setRepartiElenco] = useState<RepartoScheda[] | null>(null);
  const caricaReparti = useCallback(async () => { const l = await elencoReparti(); ricordaReparti(l ?? []); setRepartiElenco(l); }, []);
  useEffect(() => { void caricaReparti(); }, [caricaReparti]);

  const [varianteDi, setVarianteDi] = useState<Articolo | null>(null);
  const [repartiDi, setRepartiDi] = useState<Articolo | null>(null);
  const [collegatiDi, setCollegatiDi] = useState<Articolo | null>(null);
  const [inBloccoDi, setInBloccoDi] = useState<Articolo | null>(null);

  const [varianteSel, setVarianteSel] = useState<string>("");
  const [bagni, setBagni] = useState<GiacenzaBagno[]>([]);
  const [pezze, setPezze] = useState<PezzaGiacenza[]>([]);
  const [loadingPezze, setLoadingPezze] = useState(false);
  const [caricoDialog, setCaricoDialog] = useState(false);
  const [taglioDi, setTaglioDi] = useState<PezzaGiacenza | null>(null);

  const [movimenti, setMovimenti] = useState<Movimento[]>([]);
  const [loadingMov, setLoadingMov] = useState(false);

  const caricaAnagrafiche = useCallback(async () => {
    try {
      const [a, v, g] = await Promise.all([elencoArticoli(), elencoVarianti(), giacenzeVarianti()]);
      setArticoli(a);
      setVarianti(v);
      setGiacenze(Object.fromEntries(g.map((r) => [r.variante_id, r])));
    } catch (e) { errore(e); } finally { setLoading(false); }
  }, []);

  const caricaPezzeVariante = useCallback(async (varianteId: string) => {
    if (!varianteId) { setBagni([]); setPezze([]); return; }
    setLoadingPezze(true);
    try {
      const [b, p] = await Promise.all([giacenzeBagni(varianteId), elencoPezze(varianteId)]);
      setBagni(b);
      setPezze(p);
    } catch (e) { errore(e); } finally { setLoadingPezze(false); }
  }, []);

  const caricaMovimenti = useCallback(async () => {
    setLoadingMov(true);
    try { setMovimenti(await elencoMovimenti()); } catch (e) { errore(e); } finally { setLoadingMov(false); }
  }, []);

  const caricaClientiFornitori = useCallback(async () => {
    try {
      const [a, i] = await Promise.all([elencoAnagrafiche(), elencoAliquote()]);
      setAnagrafiche(a);
      setAliquote(i);
    } catch (e) { errore(e); }
  }, []);

  useEffect(() => { caricaAnagrafiche(); }, [caricaAnagrafiche]);
  useEffect(() => { caricaClientiFornitori(); }, [caricaClientiFornitori]);
  useEffect(() => { caricaPezzeVariante(varianteSel); }, [varianteSel, caricaPezzeVariante]);
  useEffect(() => { if (tab === "movimenti") caricaMovimenti(); }, [tab, caricaMovimenti]);

  const articoloById = useMemo(() => new Map(articoli.map((a) => [a.id, a])), [articoli]);
  const varianteById = useMemo(() => new Map(varianti.map((v) => [v.id, v])), [varianti]);
  const variantiTessuto = useMemo(
    () => varianti.filter((v) => articoloById.get(v.articolo_id)?.categoria === "tessuto"),
    [varianti, articoloById],
  );
  const varianteCorrente = varianteById.get(varianteSel) ?? null;

  const stampaEtichette = async (elenco: PezzaGiacenza[]) => {
    if (!varianteCorrente || elenco.length === 0) return;
    const articolo = articoloById.get(varianteCorrente.articolo_id);
    try {
      // il codice QR porta sempre al sito, anche se l'etichetta è stampata dall'app per PC
      const base = /^https?:/.test(window.location.origin) && !/localhost|127\.0\.0\.1/.test(window.location.origin) ? window.location.origin : "https://flow.tecnofra.it";
      (await creaPdfEtichette(elenco.map((pz) => ({
        codice: pz.codice, articolo: articolo?.nome ?? "", variante: descriviVariante(varianteCorrente), codice_variante: varianteCorrente.codice,
        bagno: pz.codice_bagno, metri: pz.lunghezza_iniziale_m, posizione: pz.posizione, ignifugo: varianteCorrente.ignifugo,
      })), formatoEtichette, base)).save(elenco.length === 1 ? `Etichetta_${elenco[0].codice}.pdf` : `Etichette_${varianteCorrente.codice}.pdf`);
    } catch (e) { toast({ title: "Errore", description: messaggio(e), variant: "destructive" }); }
  };

  // arrivo da un'etichetta: ?pezza=PZ000123 apre l'articolo sulla variante giusta, coi suoi bagni e pezze
  const pezzaDaAprire = parametri.get("pezza");
  useEffect(() => {
    if (!pezzaDaAprire) return;
    trovaPezza(pezzaDaAprire).then((pz) => {
      if (!pz) { toast({ title: "Pezza non trovata", description: `Nessuna pezza con codice ${pezzaDaAprire}.`, variant: "destructive" }); return; }
      setVarianteSel(pz.variante_id);
      setPezzaEvidenziata(pz.codice);
      // la pezza sta dentro il suo articolo: si apre la scheda Articoli, cercando quella variante
      setTab("articoli");
    }).catch((e) => toast({ title: "Errore", description: messaggio(e), variant: "destructive" }));
  }, [pezzaDaAprire]);

  // l'elenco mostra i primi 300 articoli: per essere sicuri che quello della pezza ci sia, lo si cerca per codice della variante
  useEffect(() => {
    const v = pezzaEvidenziata ? varianti.find((x) => x.id === varianteSel) : null;
    if (v) setCercaArticoli(v.codice);
  }, [pezzaEvidenziata, varianteSel, varianti]);

  const dopoMovimento = () => { caricaPezzeVariante(varianteSel); caricaAnagrafiche(); };

  const archivia = async (tipo: "articolo" | "variante", id: string, nome: string) => {
    if (!confirm(`Archiviare ${nome}? Resta nello storico ma esce dagli elenchi.`)) return;
    try {
      if (tipo === "articolo") await archiviaArticolo(id); else await archiviaVariante(id);
      caricaAnagrafiche();
    } catch (e) { errore(e); }
  };

  /** Archivia in blocco gli articoli spuntati, con le loro varianti. Restano nello storico. */
  const archiviaArticoliScelti = async () => {
    const scelti = articoli.filter((a) => articoliScelti.has(a.id));
    let fatti = 0;
    const falliti: string[] = [];
    for (const a of scelti) {
      setArchiviaScelti(`${fatti} di ${scelti.length}`);
      try {
        for (const v of varianti.filter((x) => x.articolo_id === a.id)) await archiviaVariante(v.id);
        await archiviaArticolo(a.id);
        fatti += 1;
      } catch (e) { falliti.push(`${a.codice}: ${messaggio(e)}`); }
    }
    setArchiviaScelti("no");
    setArticoliScelti(new Set());
    toast({ title: `${fatti} articoli archiviati`, description: falliti.length > 0 ? `${falliti.length} non archiviati: ${falliti.slice(0, 3).join(" · ")}` : "Restano nello storico, non compaiono più negli elenchi.", variant: falliti.length > 0 ? "destructive" : undefined });
    caricaAnagrafiche();
  };
  // l'elenco è pesante (centinaia di schede): si aggiorna un attimo dopo, così la casella di ricerca non si blocca mentre si scrive
  const cercaArticoliLenta = useDeferredValue(cercaArticoli);
  const articoliMostrati = useMemo(() => {
    const parole = cercaArticoliLenta.toLowerCase().split(/\s+/).filter(Boolean);
    if (parole.length === 0) return articoli;
    return articoli.filter((a) => {
      const testo = [a.codice, a.nome, CATEGORIA_LABEL[a.categoria], ...varianti.filter((v) => v.articolo_id === a.id).flatMap((v) => [v.codice, v.codice_fornitore ?? "", descriviVariante(v)])].join(" ").toLowerCase();
      return parole.every((p) => testo.includes(p));
    });
  }, [articoli, varianti, cercaArticoliLenta]);

  const storna = async (m: Movimento) => {
    if (!confirm(`Stornare il movimento n. ${m.id} (${m.tipo} ${fmtQta(m.quantita)})? Verrà registrato un movimento uguale e contrario.`)) return;
    try {
      await stornaMovimento(m.id);
      toast({ title: "Movimento stornato" });
      caricaMovimenti();
      dopoMovimento();
    } catch (e) { errore(e); }
  };

  // la modifica in massa lavora sugli spuntati; senza spunte, su tutti quelli che la ricerca sta mostrando
  const articoliSpuntati = useMemo(() => (articoliScelti.size > 0 ? articoli.filter((x) => articoliScelti.has(x.id)) : articoliMostrati), [articoli, articoliScelti, articoliMostrati]);

  const stornati = useMemo(() => new Set(movimenti.map((m) => m.storno_di).filter((x): x is number => x != null)), [movimenti]);

  /** Dentro l'articolo, sotto la variante aperta: i suoi bagni, e in ogni bagno le pezze e i tagli. Un bagno contiene pezze e tagli, mai il contrario. */
  const pannelloPezze = varianteCorrente && (
    <div className="bg-dept-soft/40 border-y-2 border-dept px-4 py-3 space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="font-display font-semibold">Bagni, pezze e tagli di <span className="font-mono text-sm">{varianteCorrente.codice}</span></p>
          {pezzaEvidenziata && <p className="text-sm">Pezza <span className="font-mono font-semibold">{pezzaEvidenziata}</span> letta dall'etichetta: è quella evidenziata.</p>}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <Label htmlFor="formato-etichette">Formato etichette</Label>
            <select id="formato-etichette"
              className="h-9 block rounded-md border border-input bg-background px-2 text-sm" value={formatoEtichette}
              onChange={(e) => { const f = e.target.value as FormatoEtichette; setFormatoEtichette(f); try { localStorage.setItem("gestionale:formato-etichette", f); } catch { /* resta per questa sessione */ } }}
            >
              {FORMATI_ETICHETTE.map((f) => <option key={f.codice} value={f.codice}>{f.etichetta}</option>)}
            </select>
          </div>
          <Button size="sm" variant="outline" disabled={!pezze.some((p) => p.stato === "disponibile")} onClick={() => stampaEtichette(pezze.filter((p) => p.stato === "disponibile"))}>
            <QrCode className="w-4 h-4 mr-1" /> Etichette QR delle pezze disponibili
          </Button>
          {puoScrivere && <Button size="sm" onClick={() => setCaricoDialog(true)}><Plus className="w-4 h-4 mr-1" /> Carica pezza</Button>}
        </div>
      </div>
      {loadingPezze ? (
        <div className="grid place-items-center py-6"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
      ) : pezze.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nessun bagno e nessuna pezza per questa variante. Con «Carica pezza» si registra la prima: il bagno si scrive lì.</p>
      ) : (
        [...new Set(pezze.map((p) => p.codice_bagno ?? ""))].sort((x, y) => x.localeCompare(y)).map((bagno) => {
          const sue = pezze.filter((p) => (p.codice_bagno ?? "") === bagno);
          const vive = sue.filter((p) => p.stato === "disponibile");
          const riepilogo = bagni.find((b) => (b.codice_bagno ?? "") === bagno);
          return (
            <section key={bagno || "senza"} className="border-2 border-dept/50 bg-paper rounded-sm">
              <h3 className="flex flex-wrap items-center gap-x-4 gap-y-1 bg-dept-soft px-3 py-1.5 text-sm font-semibold">
                <span>{bagno ? `Bagno ${bagno}` : "Senza bagno"}</span>
                <span className="font-normal text-muted-foreground">{vive.length} {vive.length === 1 ? "pezza o taglio disponibile" : "pezze o tagli disponibili"}</span>
                {riepilogo?.pezza_piu_lunga_m != null && <span className="font-normal text-muted-foreground">il più lungo: {fmtQta(riepilogo.pezza_piu_lunga_m)} m</span>}
                <span className="ml-auto tabular-nums">{fmtQta(vive.reduce((t, p) => t + p.residuo_m, 0))} m</span>
              </h3>
              <Table>
                <TableBody>
                  {sue.map((p) => {
                    const tagliata = p.residuo_m < p.lunghezza_iniziale_m - 0.0005;
                    return (
                      <TableRow key={p.id} className={`${p.stato !== "disponibile" ? "opacity-60" : ""} ${p.codice === pezzaEvidenziata ? "bg-amber-100 dark:bg-amber-900/40" : ""}`}>
                        <TableCell className="font-mono text-xs">{p.codice}</TableCell>
                        <TableCell>
                          {p.stato !== "disponibile" ? <Badge variant="outline">{p.stato}</Badge>
                            : <span className={`rounded-sm border px-1.5 py-0.5 text-xs ${tagliata ? "border-amber-600 text-amber-800 bg-amber-50" : "border-emerald-700 text-emerald-800 bg-emerald-50"}`}>{tagliata ? "taglio" : "pezza intera"}</span>}
                        </TableCell>
                        <TableCell className="text-muted-foreground">{p.posizione ?? "—"}</TableCell>
                        <TableCell className="text-right tabular-nums font-semibold">{fmtQta(p.residuo_m)} m{tagliata && <span className="font-normal text-muted-foreground"> di {fmtQta(p.lunghezza_iniziale_m)}</span>}</TableCell>
                        <TableCell className="whitespace-nowrap text-right">
                          <Button size="icon" variant="ghost" className="h-8 w-8" title="Etichetta QR di questa pezza" aria-label={`Etichetta QR di ${p.codice}`} onClick={() => stampaEtichette([p])}><QrCode className="w-4 h-4" /></Button>
                          {puoScrivere && p.stato === "disponibile" && p.residuo_m > 0 && (
                            <Button size="sm" variant="outline" onClick={() => setTaglioDi(p)}><Scissors className="w-4 h-4 mr-1" /> Taglia</Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </section>
          );
        })
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-background md:pb-9" data-gestionale ref={radice} style={stileArea(macroAttiva.codice)}>
      <header className="border-b-4 border-dept bg-paper">
        <div className="w-full px-3 sm:px-6 2xl:px-8 py-3 flex items-center gap-3">
          <Link to="/hub" className="inline-flex items-center gap-1 text-xs uppercase tracking-wider text-muted-foreground hover:text-ink">
            <ArrowLeft className="w-3 h-3" /> Hub
          </Link>
          <h1 className="font-display text-2xl font-semibold">
            <button type="button" className="flex items-center gap-2 rounded-sm hover:text-dept" onClick={() => setCasa(true)} title="Torna alla pagina iniziale del Gestionale (Alt+0)"><Boxes className="w-6 h-6" /> Gestionale</button>
          </h1>
          <Button size="sm" variant={giorniCopia == null || giorniCopia > 7 ? "default" : "outline"} className="ml-auto" onClick={() => setCopiaSicurezza(true)}
            title={giorniCopia == null ? "Nessuna copia scaricata da questo computer" : `Ultima copia ${giorniCopia === 0 ? "oggi" : `${giorniCopia} giorni fa`}`}>
            <DatabaseBackup className="w-4 h-4 mr-1" /> Copia di sicurezza{giorniCopia != null && giorniCopia > 7 ? ` · ${giorniCopia} giorni fa` : ""}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setDatiAzienda(true)}><Building2 className="w-4 h-4 mr-1" /> Dati azienda</Button>
          {(() => {
            const i = macro.findIndex((m) => m.codice === "impostazioni"); const m = macro[i];
            if (!m) return null;
            const attiva = !casa && macroAttiva.codice === "impostazioni";
            return (
              <button type="button" data-macro={i + 1} aria-pressed={attiva} style={stileArea("impostazioni")}
                onClick={() => setTab(ultimaScheda.current[m.codice] ?? m.schede[0].valore)}
                className={`inline-flex items-center gap-1.5 h-9 rounded-sm border-2 border-dept px-3 text-sm font-semibold transition-colors ${attiva ? "bg-dept text-dept-foreground" : "bg-dept-soft/60 text-dept hover:bg-dept-soft"}`}>
                <Settings className="w-4 h-4" /> Impostazioni <kbd className={`font-mono text-[10px] border rounded-sm px-1 ${attiva ? "border-white/50" : "border-dept/50"}`}>Alt+{i + 1}</kbd>
              </button>
            );
          })()}
        </div>
      </header>

      <main className={`relative w-full px-3 sm:px-6 2xl:px-8 py-5 ${casa ? "min-h-[calc(100vh-7rem)] flex flex-col" : ""}`}>
        {/* nella pagina iniziale il marchio «TF» in trasparenza copre tutto il fondo, dalla riga sotto l'intestazione */}
        {casa && !loading && <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: "url(/icon-512.png)", backgroundSize: "56px 56px", backgroundRepeat: "repeat" }} />}
        <AvvisoCreditoOpenapi />
        <AvvisoCopiaNotturna />
        {loading ? (
          <div className="grid place-items-center py-20"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
        ) : (<>
          {/* La pagina iniziale: quattro pulsanti grandi, uno per area. Sotto, le aree restano montate (nascoste): il lavoro aperto non si perde. */}
          {casa && <div className="relative flex-1 flex flex-col justify-center py-6">
            <div data-casa className="relative mx-auto w-full max-w-[1300px] grid grid-cols-1 sm:grid-cols-2 gap-5" aria-label="Aree del Gestionale">
            {macro.map((m, i) => m.codice === "impostazioni" ? null : (
              <button
                key={m.codice} type="button" data-macro={i + 1}
                onClick={() => setTab(ultimaScheda.current[m.codice] ?? m.schede[0].valore)}
                style={stileArea(m.codice)}
                className="group flex flex-col items-center justify-center gap-3 min-h-[11rem] md:min-h-[14rem] rounded-sm border-2 border-l-8 border-dept bg-dept-soft px-6 py-5 text-center transition-colors hover:bg-dept hover:text-dept-foreground focus-visible:bg-dept focus-visible:text-dept-foreground focus-visible:outline-none focus-visible:shadow-lg"
              >
                <m.icona className="w-11 h-11 text-dept group-hover:text-dept-foreground group-focus-visible:text-dept-foreground" />
                <span className="font-display text-3xl font-semibold uppercase tracking-wide">{m.nome}</span>
                <span className="text-sm opacity-80">{m.schede.map((s) => s.nome).join(" · ")}</span>
                <kbd className="hidden md:block font-mono text-xs border border-current/50 rounded-sm px-1.5 opacity-70">F{i + 1}</kbd>
              </button>
            ))}
          </div></div>}
          <Tabs value={tab} onValueChange={setTab} hidden={casa}>
            {/* Le aree; sotto, le schede dell'area aperta */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 mb-3" aria-label="Aree del Gestionale">
              {macro.map((m, i) => {
                // le Impostazioni stanno in alto, accanto a «Dati azienda»
                if (m.codice === "impostazioni") return null;
                const attiva = m.codice === macroAttiva.codice;
                return (
                  <button
                    key={m.codice} type="button" data-macro={i + 1} aria-pressed={attiva}
                    onClick={() => setTab(ultimaScheda.current[m.codice] ?? m.schede[0].valore)}
                    style={stileArea(m.codice)}
                    className={`flex items-center gap-3 rounded-sm border-2 border-l-8 border-dept px-4 py-3 text-left transition-colors ${attiva ? "bg-dept text-dept-foreground shadow-md" : "bg-dept-soft/60 hover:bg-dept-soft"}`}
                  >
                    <m.icona className={`w-6 h-6 shrink-0 ${attiva ? "" : "text-dept"}`} />
                    <span className="min-w-0">
                      <span className="block font-display text-lg font-semibold leading-tight">{m.nome}</span>
                      <span className={`block text-xs truncate ${attiva ? "text-white/80" : "text-muted-foreground"}`}>{m.schede.map((s) => s.nome).join(" · ")}</span>
                    </span>
                    <kbd className={`ml-auto hidden md:block font-mono text-[10px] border rounded-sm px-1 ${attiva ? "border-white/50" : "border-dept/50 text-dept"}`}>F{i + 1}</kbd>
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <TabsList className="flex-wrap h-auto justify-start gap-1 bg-dept-soft border-2 border-dept p-1">
                {macroAttiva.schede.map((s, i) => (
                  <TabsTrigger key={s.valore} value={s.valore} className="gap-1.5 data-[state=active]:bg-dept data-[state=active]:text-dept-foreground hover:bg-paper/70">
                    {s.nome}{i < 9 && <kbd aria-hidden className="hidden lg:inline font-mono text-[9px] opacity-60">⇧F{i + 1}</kbd>}
                  </TabsTrigger>
                ))}
              </TabsList>

            </div>

            {/* la fascia che dice dove si è, nel colore dell'area */}
            <div className="mt-3 flex items-center gap-2 rounded-t-sm bg-dept text-dept-foreground px-4 py-2" aria-live="polite">
              <macroAttiva.icona className="w-5 h-5 shrink-0" />
              <span className="font-display text-lg font-semibold uppercase tracking-wide">{macroAttiva.nome}</span>
              {schedaAttiva && <><span className="opacity-60">›</span><span className="font-display text-lg">{schedaAttiva.nome}</span></>}
            </div>
            <div className="border-2 border-t-0 border-dept rounded-b-sm bg-paper px-3 sm:px-4 pb-4 pt-1 gest-area">
            <TabsContent value="archivio"><ArchivioFattureTab anagrafiche={anagrafiche} puoScrivere={puoScrivere} onApriDocumento={apriDocumento} /></TabsContent>
            <TabsContent value="imp-mail"><ImpostazioniEmail /></TabsContent>
            <TabsContent value="imp-azienda" className="space-y-3 max-w-3xl">
              <p className="text-sm text-muted-foreground">Ragione sociale, partita IVA, sede, banca e regime fiscale: compaiono nell'intestazione dei PDF, nella fattura elettronica e nella firma delle email.</p>
              <Button data-nuovo onClick={() => setDatiAzienda(true)}><Building2 className="w-4 h-4 mr-1" /> Apri i dati azienda</Button>
            </TabsContent>
            <TabsContent value="imp-iva"><ImpostazioniIva aliquote={aliquote} puoScrivere={puoScrivere} onChanged={caricaClientiFornitori} /></TabsContent>
            <TabsContent value="imp-avvio"><ImpostazioniAvvio /></TabsContent>
            <TabsContent value="imp-servizi"><div className="space-y-10"><ImpostazioniSdi /><ImpostazioniServizi /><ImpostazioniPagamentoOnline /><ImpostazioniWhatsApp /><ImpostazioniClaude /></div></TabsContent>
            <TabsContent value="imp-pagamenti" className="space-y-3 max-w-4xl">
              <p className="text-sm text-muted-foreground">Le condizioni che si scelgono sui documenti e sulle schede dei clienti: da qui nascono le rate dello scadenzario.</p>
              <div className="border-2 border-ink/20 rounded-sm bg-paper overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left border-b border-ink/20"><th className="px-3 py-2">Codice</th><th className="px-3 py-2">Descrizione</th><th className="px-3 py-2">Modalità</th><th className="px-3 py-2">Rate</th></tr></thead>
                  <tbody>
                    {condizioni.length === 0 && <tr><td colSpan={4} className="px-3 py-4 text-center text-muted-foreground">Nessuna condizione di pagamento.</td></tr>}
                    {condizioni.map((c) => (
                      <tr key={c.id} className="border-b border-ink/10 last:border-0">
                        <td className="px-3 py-2 font-mono">{c.codice}</td><td className="px-3 py-2">{c.descrizione}</td><td className="px-3 py-2">{c.modalita ?? ""}</td>
                        <td className="px-3 py-2">{c.rate.map((r) => (r.giorni === 0 ? "a vista" : `${r.giorni} gg`)).join(" / ")}{c.fine_mese ? ", fine mese" : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Button data-nuovo onClick={() => setCondizioniImp(true)}><Settings className="w-4 h-4 mr-1" /> {puoScrivere ? "Aggiungi o modifica" : "Apri"}</Button>
              <CondizioniDialog open={condizioniImp} condizioni={condizioni} puoScrivere={puoScrivere} onOpenChange={setCondizioniImp} onChanged={caricaCondizioni} />
            </TabsContent>
            <TabsContent value="imp-magazzino"><div className="space-y-10"><PonteMagazzino /><RaggruppaArticoli /><CorreggiAccenti /></div></TabsContent>
            <TabsContent value="imp-copia" className="space-y-3 max-w-3xl">
              <p className="text-sm text-muted-foreground">
                Scarica una copia completa del Gestionale (documenti, anagrafiche, magazzino, scadenze, prima nota, storico, email inviate) e controlla che una copia già scaricata sia integra.
                {giorniCopia == null ? " Da questo computer non è ancora stata scaricata nessuna copia." : ` Ultima copia da questo computer: ${giorniCopia === 0 ? "oggi" : `${giorniCopia} giorni fa`}.`}
                {" "}Le password delle caselle email non entrano nella copia.
              </p>
              <Button data-nuovo onClick={() => setCopiaSicurezza(true)}><DatabaseBackup className="w-4 h-4 mr-1" /> Apri la copia di sicurezza</Button>
              <div className="pt-6 mt-6 border-t-2 border-ink/15"><CopiaNotturna /></div>
            </TabsContent>

            {/* Documenti resta sempre montato: le schede di lavoro aperte non si perdono cambiando area */}
            <TabsContent value="documenti" forceMount hidden={tab !== "documenti"}>
              <DocumentiTab
                anagrafiche={anagrafiche} aliquote={aliquote} condizioni={condizioni} articoli={articoli} varianti={varianti}
                puoScrivere={puoScrivere} onAnagraficheChanged={caricaClientiFornitori}
                documentoIniziale={documentoIniziale} richiestaApertura={richiestaApertura} inviaSubito={inviaSubito} onInvioAperto={invioAperto}
              />
            </TabsContent>

            {vedeContabilita && (
              <TabsContent value="cont-generale">
                <Suspense fallback={<div className="grid place-items-center py-20"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>}>
                  <ContabilitaGenerale integrata />
                </Suspense>
              </TabsContent>
            )}
            {vedeContabilita && (
              <TabsContent value="cont-stipendi">
                <Suspense fallback={<div className="grid place-items-center py-20"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>}>
                  <ContabilitaGenerale integrata vista="stipendi" />
                </Suspense>
              </TabsContent>
            )}

            <TabsContent value="scadenzario">
              <ScadenzarioTab condizioni={condizioni} puoScrivere={puoScrivere} onCondizioniChanged={caricaCondizioni} />
            </TabsContent>

            {/* TEMPORANEA: finito il passaggio da Mexal questa scheda si toglie (vedi associa-competenze.ts) */}
            <TabsContent value="associa-competenze"><AssociaCompetenzeTab puoScrivere={puoScrivere} /></TabsContent>

            <TabsContent value="recupero">
              <RecuperoCreditiTab anagrafiche={anagrafiche} aliquote={aliquote} condizioni={condizioni} puoScrivere={puoScrivere} onAnagraficheChanged={caricaClientiFornitori} />
            </TabsContent>

            <TabsContent value="prima-nota">
              <PrimaNotaTab puoScrivere={puoScrivere} onApriDocumento={apriDocumento} />
            </TabsContent>

            {vedeBanche && (
              <TabsContent value="banche" className="space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <p className="text-sm text-muted-foreground max-w-3xl">
                    Saldi e movimenti dei conti. Associando un movimento alla voce di una fattura, la sua scadenza risulta
                    {" "}incassata o pagata e la riga entra in prima nota con il conto giusto.
                  </p>
                  <div>
                    <Label>Anno contabile</Label>
                    <select className="h-9 block rounded-md border border-input bg-background px-2 text-sm" value={annoBanche} onChange={(e) => setAnnoBanche(Number(e.target.value))}>
                      {Array.from({ length: 4 }, (_, i) => new Date().getFullYear() + 1 - i).map((a) => <option key={a} value={a}>{a}</option>)}
                    </select>
                  </div>
                </div>
                <BankBalances />
                <BankAccountsView
                  year={annoBanche}
                  accountingKey={annoBanche === ANNO_BASE_CONTABILITA ? "main" : `main-${annoBanche}`}
                  saving={false}
                  onReconciled={async () => { /* le scadenze si aggiornano da sole: si rileggono aprendo lo Scadenzario */ }}
                />
              </TabsContent>
            )}

            <TabsContent value="mag-scorte">
              <Suspense fallback={<div className="grid place-items-center py-20"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>}>
                <MagazzinoScorte integrata />
              </Suspense>
            </TabsContent>
            <TabsContent value="reparti"><RepartiTab reparti={repartiElenco} articoli={articoli} puoScrivere={puoScrivere} onChanged={caricaReparti} /></TabsContent>
            <TabsContent value="attributi"><AttributiTab attributi={attributi} puoScrivere={puoScrivere} onChanged={caricaAttributi} /></TabsContent>
            <TabsContent value="inventario">
              <InventarioTab articoli={articoli} varianti={varianti} />
            </TabsContent>

            <TabsContent value="estratto-conto">
              <EstrattoContoTab anagrafiche={anagrafiche} onApriDocumento={apriDocumento} />
            </TabsContent>

            <TabsContent value="registri-iva">
              <RegistriIvaTab onApriDocumento={apriDocumento} />
            </TabsContent>

            <TabsContent value="anagrafiche">
              <AnagraficheTab anagrafiche={anagrafiche} puoScrivere={puoScrivere} onChanged={caricaClientiFornitori} />
            </TabsContent>

            {/* ---------------- Articoli e varianti ---------------- */}
            <TabsContent value="articoli" className="space-y-4">
              {puoScrivere && (
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Input data-cerca className="max-w-xs mr-auto" placeholder="Cerca per codice (anche del fornitore), nome, attributo" value={cercaArticoli} onChange={(e) => setCercaArticoli(e.target.value)} />
                  <span className="text-sm text-muted-foreground">{articoliMostrati.length} di {articoli.length} articoli</span>
                  {articoliMostrati.length > 0 && <Button size="sm" variant="ghost" onClick={() => setArticoliScelti(articoliMostrati.every((a) => articoliScelti.has(a.id)) ? new Set() : new Set(articoliMostrati.map((a) => a.id)))}>{articoliMostrati.every((a) => articoliScelti.has(a.id)) ? "Togli le spunte" : "Spunta tutti quelli mostrati"}</Button>}
                  {puoScrivere && articoliMostrati.length > 0 && (
                    <Button size="sm" onClick={() => setMassiva(true)} title="Reparti, altezza, spessore, prezzo e costo su tanti prodotti insieme: quelli spuntati, oppure tutti quelli trovati dalla ricerca">
                      <Pencil className="w-4 h-4 mr-1" /> Modifica in massa ({articoliScelti.size > 0 ? `${articoliScelti.size} spuntati` : `tutti i ${articoliMostrati.length} mostrati`})
                    </Button>
                  )}
                  {articoliScelti.size > 0 && (archiviaScelti === "no"
                    ? <Button size="sm" variant="outline" onClick={() => setArchiviaScelti("chiedi")}><Archive className="w-4 h-4 mr-1" /> Archivia {articoliScelti.size} spuntati</Button>
                    : archiviaScelti === "chiedi"
                      ? <span className="flex items-center gap-1 text-sm">Archiviare {articoliScelti.size} articoli con le loro varianti? <Button size="sm" variant="destructive" onClick={archiviaArticoliScelti}>Sì, archivia</Button><Button size="sm" variant="ghost" onClick={() => setArchiviaScelti("no")}>No</Button></span>
                      : <span className="text-sm text-muted-foreground">Archivio… {archiviaScelti}</span>)}
                  <ImportaArticoliMexal articoli={articoli} varianti={varianti} onFatto={() => void caricaAnagrafiche()} />
                  <Button size="sm" data-nuovo onClick={() => setNuovoProdotto(true)}><Plus className="w-4 h-4 mr-1" /> Inserisci un prodotto</Button>
                </div>
              )}
              {articoli.length === 0 && (
                <div className="text-center border-2 border-ink/20 bg-paper p-10 rounded-sm text-sm text-muted-foreground">
                  Nessun articolo. Crea il primo, poi aggiungi le varianti (colore, altezza, peso, ignifugo).
                </div>
              )}
              {articoliMostrati.length > 300 && <p className="text-sm text-muted-foreground">Mostro i primi 300 articoli: usa la ricerca per trovare gli altri. «Spunta tutti quelli mostrati» vale per tutti i {articoliMostrati.length} trovati.</p>}
              {articoliMostrati.slice(0, 300).map((a) => {
                const vs = varianti.filter((v) => v.articolo_id === a.id);
                return (
                  <section key={a.id} className="border-2 border-ink/20 bg-paper rounded-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-ink/10">
                      <div className="flex items-center gap-2 min-w-0">
                        {puoScrivere && <input type="checkbox" aria-label={`Spunta ${a.nome}`} checked={articoliScelti.has(a.id)} onChange={(e) => setArticoliScelti((p) => { const n = new Set(p); if (e.target.checked) n.add(a.id); else n.delete(a.id); return n; })} />}
                        <span className="font-mono text-xs text-muted-foreground">{a.codice}</span>
                        <h2 className="font-display text-lg font-semibold truncate">{a.nome}</h2>
                        <Badge variant="outline">{CATEGORIA_LABEL[a.categoria]}</Badge>
                        {a.reparti.map((r) => <Badge key={r} variant="secondary">{REPARTO_LABEL[r]}</Badge>)}
                        {(() => {
                          // il fornitore si vede sempre; se l'articolo è stato preso da più fornitori, è messo in evidenza
                          const nomi = fornitoriDi(a);
                          if (nomi.length === 0) return <span className="text-xs text-muted-foreground">fornitore non indicato</span>;
                          return nomi.length === 1
                            ? <span className="text-xs">Fornitore: <b>{nomi[0]}</b></span>
                            : <span className="text-xs rounded-sm border-2 border-amber-600 bg-amber-50 text-amber-900 px-1.5 py-0.5" title="Guarda la Storia per vedere quando e quanto da ognuno">Preso da {nomi.length} fornitori: <b>{nomi.join(", ")}</b></span>;
                        })()}
                        {a.usa_codice_fornitore && <Badge variant="outline" title="Sui documenti esce col codice del fornitore">usa codice fornitore</Badge>}
                      </div>
                      {puoScrivere && (
                        <div className="flex items-center gap-1">
                          <Button size="sm" variant="outline" onClick={() => setFornitoreDi(a)} title="Da chi si compra, e se usare il suo codice sui documenti">Fornitore</Button>
                          <Button size="sm" variant="outline" onClick={() => setStoriaDi(a)} title="Da chi è stato comprato, a chi è stato venduto e quando">Storia</Button>
                          <Button size="sm" variant="outline" onClick={() => setRepartiDi(a)} title="Scegli in quali reparti di Vendite si può usare">Reparti</Button>
                          <Button size="sm" variant="outline" onClick={() => setCollegatiDi(a)} title="Quali prodotti entrano insieme a questo nei documenti di vendita: componenti (assoluto) e finiture (relativo)">Collegati</Button>
                          <Button size="sm" variant="outline" onClick={() => setInBloccoDi(a)} title="Metti altezza, spessore o prezzo su tutte le varianti insieme">Tutte le varianti</Button>
                          <Button size="sm" variant="outline" onClick={() => setVarianteDi(a)}><Plus className="w-4 h-4 mr-1" /> Variante</Button>
                          <Button size="sm" variant="ghost" title="Archivia articolo" onClick={() => archivia("articolo", a.id, a.nome)}><Archive className="w-4 h-4" /></Button>
                        </div>
                      )}
                    </div>
                    {vs.length === 0 ? (
                      <p className="px-4 py-3 text-sm text-muted-foreground">Nessuna variante.</p>
                    ) : (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Codice</TableHead>
                            <TableHead>Caratteristiche</TableHead>
                            <TableHead className="text-right">Giacenza</TableHead>
                            <TableHead className="text-right">Impegnato</TableHead>
                            <TableHead className="text-right">Disponibile</TableHead>
                            <TableHead className="w-10" />
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {vs.map((v) => (
                            <Fragment key={v.id}>
                            <TableRow className={varianteSel === v.id ? "bg-dept-soft" : ""}>
                              <TableCell className="font-mono text-xs">
                                {a.categoria === "tessuto" ? (
                                  <button type="button" aria-expanded={varianteSel === v.id} title="Bagni, pezze e tagli di questa variante"
                                    className="inline-flex items-center gap-1 underline-offset-2 hover:underline" onClick={() => { setPezzaEvidenziata(null); setVarianteSel(varianteSel === v.id ? "" : v.id); }}>
                                    <ChevronRight className={`w-3.5 h-3.5 transition-transform ${varianteSel === v.id ? "rotate-90" : ""}`} /> {v.codice}
                                  </button>
                                ) : v.codice}
                              </TableCell>
                              <TableCell>
                                <span className="inline-flex items-center gap-1.5">
                                  {v.ignifugo && <Flame className="w-3.5 h-3.5 text-orange-600" aria-label="Ignifugo" />}
                                  {descriviVariante(v) || "—"}
                                </span>
                                {v.codice_fornitore && <span className="block text-xs text-muted-foreground">cod. fornitore <span className="font-mono">{v.codice_fornitore}</span></span>}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">{fmtQta(giacenze[v.id]?.giacenza ?? 0)} {a.um}</TableCell>
                              <TableCell className="text-right tabular-nums text-muted-foreground">{(giacenze[v.id]?.impegnato ?? 0) > 0 ? `${fmtQta(giacenze[v.id].impegnato)} ${a.um}` : "—"}</TableCell>
                              <TableCell className={`text-right tabular-nums font-medium ${(giacenze[v.id]?.disponibile ?? 0) < 0 ? "text-destructive" : ""}`}>{fmtQta(giacenze[v.id]?.disponibile ?? 0)} {a.um}</TableCell>
                              <TableCell>
                                {puoScrivere && (
                                  <Button size="sm" variant="ghost" title="Archivia variante" onClick={() => archivia("variante", v.id, v.codice)}><Archive className="w-4 h-4" /></Button>
                                )}
                              </TableCell>
                            </TableRow>
                            {varianteSel === v.id && <TableRow><TableCell colSpan={6} className="p-0">{pannelloPezze}</TableCell></TableRow>}
                            </Fragment>
                          ))}
                        </TableBody>
                      </Table>
                    )}
                  </section>
                );
              })}
            </TabsContent>

            {/* ---------------- Bagni e pezze ---------------- */}
            {/* ---------------- Movimenti ---------------- */}
            <TabsContent value="movimenti" className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Registro di magazzino: i movimenti non si modificano né si cancellano. Un errore si corregge con lo storno. Ultimi 200.
              </p>
              {loadingMov ? (
                <div className="grid place-items-center py-10"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
              ) : movimenti.length === 0 ? (
                <div className="text-center border-2 border-ink/20 bg-paper p-10 rounded-sm text-sm text-muted-foreground">Nessun movimento.</div>
              ) : (
                <div className="border-2 border-ink/20 bg-paper rounded-sm">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>N.</TableHead>
                        <TableHead>Data</TableHead>
                        <TableHead>Variante</TableHead>
                        <TableHead>Tipo</TableHead>
                        <TableHead className="text-right">Quantità</TableHead>
                        <TableHead>Riferimento</TableHead>
                        <TableHead className="w-10" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {movimenti.map((m) => {
                        const giaStornato = stornati.has(m.id);
                        return (
                          <TableRow key={m.id} className={giaStornato ? "opacity-60" : undefined}>
                            <TableCell className="font-mono text-xs">{m.id}</TableCell>
                            <TableCell className="whitespace-nowrap">{fmtData(m.creato_il)}</TableCell>
                            <TableCell className="font-mono text-xs">{varianteById.get(m.variante_id)?.codice ?? "—"}</TableCell>
                            <TableCell>
                              <Badge variant="outline">{m.tipo}</Badge>
                              {m.storno_di != null && <span className="ml-1 text-xs text-muted-foreground">del n. {m.storno_di}</span>}
                              {giaStornato && <span className="ml-1 text-xs text-muted-foreground">stornato</span>}
                            </TableCell>
                            <TableCell className={`text-right tabular-nums ${m.quantita < 0 ? "text-destructive" : ""}`}>
                              {m.quantita > 0 ? "+" : ""}{fmtQta(m.quantita)}
                            </TableCell>
                            <TableCell className="text-xs">{[m.riferimento_tipo, m.riferimento_id].filter(Boolean).join(" ") || m.nota || "—"}</TableCell>
                            <TableCell>
                              {puoScrivere && m.tipo !== "storno" && !giaStornato && (
                                <Button size="sm" variant="ghost" title="Storna movimento" onClick={() => storna(m)}><Undo2 className="w-4 h-4" /></Button>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </TabsContent>
            </div>
          </Tabs>
        </>)}
      </main>
      <DatiAziendaDialog open={datiAzienda} onOpenChange={setDatiAzienda} />
      <CopiaSicurezzaDialog open={copiaSicurezza} onOpenChange={setCopiaSicurezza} />
      <footer className="hidden md:flex fixed bottom-0 inset-x-0 z-30 border-t-2 border-ink bg-paper/95 backdrop-blur px-3 py-1.5 text-[11px] text-muted-foreground flex-wrap gap-x-4 gap-y-0.5 justify-center">
        {[["F10", "salva / conferma"], ["Invio", "campo successivo"], ["↑ ↓ ← →", "campi, pulsanti, righe delle tabelle"], ["Pag↑ Pag↓", "10 righe"], ["Tab", "comando successivo"], ["F1 F2 F3 F4", "aree"], ["Alt+5", "impostazioni"], ["Alt+0", "pagina iniziale"], ["Maiusc+F1…", "schede dell'area"], ["F5", "nuovo"], ["F7", "cerca"], ["F6", "trasforma in"], ["F8", "email"], ["F9", "stampa PDF"], ["Ctrl+Invio", "nuova riga"], ["Ctrl+Canc", "togli riga"], ["Esc", "indietro"]].map(([t, d]) => (
          <span key={t}><kbd className="font-mono font-semibold text-foreground border border-ink/30 rounded-sm px-1">{t}</kbd> {d}</span>
        ))}
      </footer>

      <ModificaMassivaDialog articoli={articoliSpuntati} varianti={varianti} open={massiva} onClose={() => setMassiva(false)} onSaved={caricaAnagrafiche} />
      <FornitoreArticoloDialog articolo={fornitoreDi} fornitori={fornitori} daAcquisti={fornitoreDi ? fornitoriDi(fornitoreDi) : []} onClose={() => setFornitoreDi(null)} onSaved={caricaAnagrafiche} />
      <Suspense fallback={null}>
        {schedaDi && <SchedaAnagraficaDialog anagrafica={anagrafiche.find((x) => x.id === schedaDi) ?? null} puoScrivere={puoScrivere} onClose={() => setSchedaDi(null)}
          onApriDocumento={(id) => { setSchedaDi(null); apriDocumento(id); }} onSalvata={() => { void caricaClientiFornitori(); void caricaRiferimentiVoci(true); }} />}
      </Suspense>
      <Suspense fallback={null}>
        {collegatiDi && <CollegamentiDialog articolo={collegatiDi} articoli={articoli} varianti={varianti} puoScrivere={puoScrivere} onClose={() => setCollegatiDi(null)} />}
      </Suspense>
      <StoriaProdottoDialog articolo={storiaDi} varianti={varianti} onClose={() => setStoriaDi(null)} onApriDocumento={(id) => { setStoriaDi(null); apriDocumento(id); }} />
      <NuovoProdottoDialog open={nuovoProdotto || varianteDi !== null} articoloFisso={varianteDi} articoli={articoli} varianti={varianti} attributi={attributi ?? []}
        onClose={() => { setNuovoProdotto(false); setVarianteDi(null); }} onSaved={caricaAnagrafiche} onAttributi={caricaAttributi} fornitori={fornitori} />
      <RepartiDialog articolo={repartiDi} onClose={() => setRepartiDi(null)} onSaved={caricaAnagrafiche} />
      <VariantiInBloccoDialog articolo={inBloccoDi} varianti={varianti} onClose={() => setInBloccoDi(null)} onSaved={caricaAnagrafiche} />
      <CaricoDialog variante={varianteCorrente} open={caricoDialog} onOpenChange={setCaricoDialog} onSaved={dopoMovimento} />
      <TaglioDialog pezza={taglioDi} onClose={() => setTaglioDi(null)} onSaved={dopoMovimento} />
    </div>
  );
};

export default Gestionale;
