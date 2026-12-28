import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, Boxes, Building2, Pencil, Plus, Loader2, Scissors, Undo2, Archive, Flame, QrCode, DatabaseBackup, Landmark, Warehouse, FileText, Settings } from "lucide-react";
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
  elencoArticoli, elencoVarianti, creaArticolo, creaVariante, archiviaArticolo, archiviaVariante, impostaRepartiArticolo, aggiornaVariantiInBlocco,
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
import { ModificaMassivaDialog } from "@/components/gestionale/ModificaMassivaDialog";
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
import type { ModoInvio } from "@/components/gestionale/DocumentiTab";
import { varantiDaCambiare, type CampiInBlocco } from "@/lib/gestionale/listino-reparti";
import {
  CATEGORIA_LABEL, REPARTI, REPARTO_LABEL, descriviVariante, numeroOppureNull,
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
  { codice: "contabilita", nome: "Contabilità", icona: Landmark, schede: [{ valore: "banche", nome: "Banche" }, { valore: "scadenzario", nome: "Scadenzario" }, { valore: "estratto-conto", nome: "Estratto conto" }, { valore: "prima-nota", nome: "Prima nota" }, { valore: "registri-iva", nome: "Registri IVA" }] },
  { codice: "magazzino", nome: "Magazzino", icona: Warehouse, schede: [{ valore: "articoli", nome: "Articoli e varianti" }, { valore: "pezze", nome: "Bagni e pezze" }, { valore: "movimenti", nome: "Movimenti" }, { valore: "inventario", nome: "Inventario" }] },
  { codice: "documenti", nome: "Documenti", icona: FileText, schede: [{ valore: "documenti", nome: "Documenti" }, { valore: "anagrafiche", nome: "Clienti e fornitori" }] },
  { codice: "impostazioni", nome: "Impostazioni", icona: Settings, schede: [{ valore: "imp-mail", nome: "Mail" }, { valore: "imp-azienda", nome: "Dati azienda" }, { valore: "imp-iva", nome: "Aliquote IVA" }, { valore: "imp-pagamenti", nome: "Condizioni di pagamento" }, { valore: "imp-avvio", nome: "Avvio e numerazione" }, { valore: "imp-servizi", nome: "Servizi" }, { valore: "imp-magazzino", nome: "Magazzino unico" }, { valore: "imp-copia", nome: "Copia di sicurezza" }, { valore: "archivio", nome: "Importa da Mexal" }] },
];

const fmtQta = (n: number) => new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 }).format(n);
const fmtData = (iso: string) =>
  new Date(iso).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const messaggio = (e: unknown) => (e instanceof Error ? e.message : String(e));
const errore = (e: unknown) => toast({ title: "Errore", description: messaggio(e), variant: "destructive" });

const UM_DEFAULT: Record<Categoria, UnitaMisura> = { tessuto: "m", pannello: "pz", altro: "pz" };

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
/* Dialog: nuovo articolo                                              */
/* ------------------------------------------------------------------ */
const ArticoloDialog = ({ open, onOpenChange, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; onSaved: () => void }) => {
  const [codice, setCodice] = useState("");
  const [nome, setNome] = useState("");
  const [categoria, setCategoria] = useState<Categoria>("tessuto");
  const [um, setUm] = useState<UnitaMisura>("m");
  const [reparti, setReparti] = useState<Reparto[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) { setCodice(""); setNome(""); setCategoria("tessuto"); setUm("m"); setReparti([]); }
  }, [open]);

  const salva = async () => {
    if (!codice.trim() || !nome.trim()) {
      toast({ title: "Dati mancanti", description: "Codice e nome sono obbligatori.", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      await creaArticolo({ codice: codice.trim().toUpperCase(), nome: nome.trim(), categoria, um, reparti });
      onSaved();
      onOpenChange(false);
    } catch (e) { errore(e); } finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Nuovo articolo</DialogTitle></DialogHeader>
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Codice</Label><Input value={codice} onChange={(e) => setCodice(e.target.value)} placeholder="VELL" /></div>
            <div><Label>Nome</Label><Input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Velluto" /></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Categoria</Label>
              <Select value={categoria} onValueChange={(v) => { const c = v as Categoria; setCategoria(c); setUm(UM_DEFAULT[c]); }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(CATEGORIA_LABEL) as Categoria[]).map((c) => <SelectItem key={c} value={c}>{CATEGORIA_LABEL[c]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Unità di misura</Label>
              <Select value={um} onValueChange={(v) => setUm(v as UnitaMisura)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="m">Metri</SelectItem>
                  <SelectItem value="m2">Metri quadri</SelectItem>
                  <SelectItem value="pz">Pezzi</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div>
            <Label>Reparti che possono usarlo</Label>
            <RepartiPicker valore={reparti} onChange={setReparti} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annulla</Button>
          <Button onClick={salva} disabled={saving}>{saving && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}Salva</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/* ------------------------------------------------------------------ */
/* Dialog: nuova variante                                              */
/* ------------------------------------------------------------------ */
const VARIANTE_VUOTA = {
  codice: "", colore: "", ignifugo: false, classe: "", certificato: "",
  altezza: "", peso: "", spessore: "", finitura: "", formatoL: "", formatoH: "", costo: "", prezzo: "",
};

const VarianteDialog = ({ articolo, onClose, onSaved }: { articolo: Articolo | null; onClose: () => void; onSaved: () => void }) => {
  const [f, setF] = useState(VARIANTE_VUOTA);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof VARIANTE_VUOTA, v: string | boolean) => setF((p) => ({ ...p, [k]: v }));

  useEffect(() => { if (articolo) setF(VARIANTE_VUOTA); }, [articolo]);

  if (!articolo) return null;
  const tessuto = articolo.categoria === "tessuto";
  const pannello = articolo.categoria === "pannello";

  const salva = async () => {
    if (!f.codice.trim()) {
      toast({ title: "Dati mancanti", description: "Il codice variante è obbligatorio.", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      await creaVariante({
        articolo_id: articolo.id,
        codice: f.codice.trim().toUpperCase(),
        colore: f.colore.trim() || null,
        ignifugo: f.ignifugo,
        classe_reazione: f.ignifugo ? f.classe.trim() || null : null,
        certificato_rif: f.ignifugo ? f.certificato.trim() || null : null,
        altezza_cm: tessuto ? numeroOppureNull(f.altezza) : null,
        peso_gm2: tessuto ? numeroOppureNull(f.peso) : null,
        spessore_mm: pannello ? numeroOppureNull(f.spessore) : null,
        finitura: pannello ? f.finitura.trim() || null : null,
        formato_larghezza_mm: pannello ? numeroOppureNull(f.formatoL) : null,
        formato_altezza_mm: pannello ? numeroOppureNull(f.formatoH) : null,
        costo_um: numeroOppureNull(f.costo),
        prezzo_um: numeroOppureNull(f.prezzo),
      });
      onSaved();
      onClose();
    } catch (e) { errore(e); } finally { setSaving(false); }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Nuova variante · {articolo.nome}</DialogTitle></DialogHeader>
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Codice variante</Label><Input value={f.codice} onChange={(e) => set("codice", e.target.value)} placeholder={`${articolo.codice}-…`} /></div>
            <div><Label>Colore</Label><Input value={f.colore} onChange={(e) => set("colore", e.target.value)} /></div>
          </div>
          {tessuto && (
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Altezza (cm)</Label><Input inputMode="decimal" value={f.altezza} onChange={(e) => set("altezza", e.target.value)} /></div>
              <div><Label>Peso (g/m²)</Label><Input inputMode="decimal" value={f.peso} onChange={(e) => set("peso", e.target.value)} /></div>
            </div>
          )}
          {pannello && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div><Label>Spessore (mm)</Label><Input inputMode="decimal" value={f.spessore} onChange={(e) => set("spessore", e.target.value)} /></div>
                <div><Label>Finitura</Label><Input value={f.finitura} onChange={(e) => set("finitura", e.target.value)} /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><Label>Formato lastra · larghezza (mm)</Label><Input inputMode="numeric" value={f.formatoL} onChange={(e) => set("formatoL", e.target.value)} placeholder="3050" /></div>
                <div><Label>Formato lastra · altezza (mm)</Label><Input inputMode="numeric" value={f.formatoH} onChange={(e) => set("formatoH", e.target.value)} placeholder="2050" /></div>
              </div>
            </>
          )}
          <div className="flex items-center gap-2">
            <Switch checked={f.ignifugo} onCheckedChange={(v) => set("ignifugo", v)} id="var-ignifugo" />
            <Label htmlFor="var-ignifugo">Ignifugo</Label>
          </div>
          {f.ignifugo && (
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Classe di reazione al fuoco</Label><Input value={f.classe} onChange={(e) => set("classe", e.target.value)} placeholder="Classe 1" /></div>
              <div><Label>Rif. certificato / omologazione</Label><Input value={f.certificato} onChange={(e) => set("certificato", e.target.value)} /></div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Costo per {articolo.um} (€)</Label><Input inputMode="decimal" value={f.costo} onChange={(e) => set("costo", e.target.value)} /></div>
            <div><Label>Prezzo per {articolo.um} (€)</Label><Input inputMode="decimal" value={f.prezzo} onChange={(e) => set("prezzo", e.target.value)} /></div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Annulla</Button>
          <Button onClick={salva} disabled={saving}>{saving && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}Salva</Button>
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
const Gestionale = () => {
  const { can } = usePermissions();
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
  const [tab, setTab] = useState("documenti");
  // Banche: gli stessi conti della Contabilità (saldi, movimenti, associazione alle competenze).
  // Li vede solo chi li vede già lì.
  const { user } = useAuth();
  const vedeBanche = canViewBankAccounts(user?.email);
  const [annoBanche, setAnnoBanche] = useState(new Date().getFullYear());
  const macro = useMemo(() => MACRO.map((m) => ({ ...m, schede: m.schede.filter((sc) => sc.valore !== "banche" || vedeBanche) })), [vedeBanche]);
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
    const tasto = (e: KeyboardEvent) => { if (radice.current) gestisciTasto(e, radice.current); };
    document.addEventListener("keydown", tasto, true);
    return () => document.removeEventListener("keydown", tasto, true);
  }, []);
  // dalla prima nota si salta al documento: la scheda Documenti si riapre su quello
  const apriDocumento = useCallback((id: string) => { setDocumentoIniziale(id); setTab("documenti"); }, []);
  const [anagrafiche, setAnagrafiche] = useState<Anagrafica[]>([]);
  // le fatture dei fornitori che il server ha scaricato da solo dallo SDI: all'apertura si mettono in archivio, una volta
  const arrivoFatto = useRef(false);
  useEffect(() => {
    if (arrivoFatto.current || !puoScrivere || anagrafiche.length === 0) return;
    arrivoFatto.current = true;
    leggiAzienda().then((a) => archiviaInArrivo(a, anagrafiche)).then((e) => {
      if (!e) return;
      if (e.importate > 0) toast({ title: `${e.importate} ${e.importate === 1 ? "fattura arrivata" : "fatture arrivate"} dallo SDI`, description: "Sono in archivio: Impostazioni › Importa da Mexal." });
      if (e.registrate > 0) toast({ title: `${e.registrate} ${e.registrate === 1 ? "fattura fornitore registrata" : "fatture fornitori registrate"}`, description: "Con le scadenze nello Scadenzario e in Contabilità." });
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

  const [articoloDialog, setArticoloDialog] = useState(false);
  const [cercaArticoli, setCercaArticoli] = useState("");
  const [articoliScelti, setArticoliScelti] = useState<Set<string>>(new Set());
  const [archiviaScelti, setArchiviaScelti] = useState<"no" | "chiedi" | string>("no");
  const [massiva, setMassiva] = useState(false);
  const articoliSpuntati = useMemo(() => articoli.filter((x) => articoliScelti.has(x.id)), [articoli, articoliScelti]);
  const [varianteDi, setVarianteDi] = useState<Articolo | null>(null);
  const [repartiDi, setRepartiDi] = useState<Articolo | null>(null);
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

  // arrivo da un'etichetta: ?pezza=PZ000123 apre Bagni e pezze sulla variante giusta
  const pezzaDaAprire = parametri.get("pezza");
  useEffect(() => {
    if (!pezzaDaAprire) return;
    trovaPezza(pezzaDaAprire).then((pz) => {
      if (!pz) { toast({ title: "Pezza non trovata", description: `Nessuna pezza con codice ${pezzaDaAprire}.`, variant: "destructive" }); return; }
      setVarianteSel(pz.variante_id);
      setPezzaEvidenziata(pz.codice);
      setTab("pezze");
    }).catch((e) => toast({ title: "Errore", description: messaggio(e), variant: "destructive" }));
  }, [pezzaDaAprire]);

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
      const testo = [a.codice, a.nome, CATEGORIA_LABEL[a.categoria], ...varianti.filter((v) => v.articolo_id === a.id).flatMap((v) => [v.codice, v.colore ?? ""])].join(" ").toLowerCase();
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

  const stornati = useMemo(() => new Set(movimenti.map((m) => m.storno_di).filter((x): x is number => x != null)), [movimenti]);

  return (
    <div className="min-h-screen bg-background pb-9" data-gestionale ref={radice} style={stileArea(macroAttiva.codice)}>
      <header className="border-b-4 border-dept bg-paper">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-3 flex items-center gap-3">
          <Link to="/hub" className="inline-flex items-center gap-1 text-xs uppercase tracking-wider text-muted-foreground hover:text-ink">
            <ArrowLeft className="w-3 h-3" /> Hub
          </Link>
          <h1 className="font-display text-2xl font-semibold flex items-center gap-2"><Boxes className="w-6 h-6" /> Gestionale</h1>
          <Button size="sm" variant={giorniCopia == null || giorniCopia > 7 ? "default" : "outline"} className="ml-auto" onClick={() => setCopiaSicurezza(true)}
            title={giorniCopia == null ? "Nessuna copia scaricata da questo computer" : `Ultima copia ${giorniCopia === 0 ? "oggi" : `${giorniCopia} giorni fa`}`}>
            <DatabaseBackup className="w-4 h-4 mr-1" /> Copia di sicurezza{giorniCopia != null && giorniCopia > 7 ? ` · ${giorniCopia} giorni fa` : ""}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setDatiAzienda(true)}><Building2 className="w-4 h-4 mr-1" /> Dati azienda</Button>
          {(() => {
            const i = macro.findIndex((m) => m.codice === "impostazioni"); const m = macro[i];
            if (!m) return null;
            const attiva = macroAttiva.codice === "impostazioni";
            return (
              <button type="button" data-macro={i + 1} aria-pressed={attiva} style={stileArea("impostazioni")}
                onClick={() => setTab(ultimaScheda.current[m.codice] ?? m.schede[0].valore)}
                className={`inline-flex items-center gap-1.5 h-9 rounded-sm border-2 border-dept px-3 text-sm font-semibold transition-colors ${attiva ? "bg-dept text-dept-foreground" : "bg-dept-soft/60 text-dept hover:bg-dept-soft"}`}>
                <Settings className="w-4 h-4" /> Impostazioni <kbd className={`font-mono text-[10px] border rounded-sm px-1 ${attiva ? "border-white/50" : "border-dept/50"}`}>F{i + 1}</kbd>
              </button>
            );
          })()}
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-3 sm:px-6 py-5">
        <AvvisoCreditoOpenapi />
        {loading ? (
          <div className="grid place-items-center py-20"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
        ) : (
          <Tabs value={tab} onValueChange={setTab}>
            {/* Le aree; sotto, le schede dell'area aperta */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-3" aria-label="Aree del Gestionale">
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
              {macroAttiva.codice === "contabilita" && (
                <Link to="/contabilita" className="text-sm underline underline-offset-2 text-muted-foreground hover:text-foreground">Cassa, conti e competenze: apri la Contabilità generale</Link>
              )}
            </div>

            {/* la fascia che dice dove si è, nel colore dell'area */}
            <div className="mt-3 flex items-center gap-2 rounded-t-sm bg-dept text-dept-foreground px-4 py-2" aria-live="polite">
              <macroAttiva.icona className="w-5 h-5 shrink-0" />
              <span className="font-display text-lg font-semibold uppercase tracking-wide">{macroAttiva.nome}</span>
              {schedaAttiva && <><span className="opacity-60">›</span><span className="font-display text-lg">{schedaAttiva.nome}</span></>}
            </div>
            <div className="border-2 border-t-0 border-dept rounded-b-sm bg-paper px-3 sm:px-4 pb-4 pt-1 gest-area">
            <TabsContent value="archivio"><ArchivioFattureTab anagrafiche={anagrafiche} puoScrivere={puoScrivere} /></TabsContent>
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
            </TabsContent>

            <TabsContent value="documenti">
              <DocumentiTab
                anagrafiche={anagrafiche} aliquote={aliquote} condizioni={condizioni} articoli={articoli} varianti={varianti}
                puoScrivere={puoScrivere} onAnagraficheChanged={caricaClientiFornitori}
                documentoIniziale={documentoIniziale} inviaSubito={inviaSubito} onInvioAperto={invioAperto}
              />
            </TabsContent>

            <TabsContent value="scadenzario">
              <ScadenzarioTab condizioni={condizioni} puoScrivere={puoScrivere} onCondizioniChanged={caricaCondizioni} />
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
                  <Input data-cerca className="max-w-xs mr-auto" placeholder="Cerca per codice, nome o colore" value={cercaArticoli} onChange={(e) => setCercaArticoli(e.target.value)} />
                  <span className="text-sm text-muted-foreground">{articoliMostrati.length} di {articoli.length} articoli</span>
                  {articoliMostrati.length > 0 && <Button size="sm" variant="ghost" onClick={() => setArticoliScelti(articoliMostrati.every((a) => articoliScelti.has(a.id)) ? new Set() : new Set(articoliMostrati.map((a) => a.id)))}>{articoliMostrati.every((a) => articoliScelti.has(a.id)) ? "Togli le spunte" : "Spunta tutti quelli mostrati"}</Button>}
                  {articoliScelti.size > 0 && <Button size="sm" onClick={() => setMassiva(true)}><Pencil className="w-4 h-4 mr-1" /> Modifica {articoliScelti.size} spuntati</Button>}
                  {articoliScelti.size > 0 && (archiviaScelti === "no"
                    ? <Button size="sm" variant="outline" onClick={() => setArchiviaScelti("chiedi")}><Archive className="w-4 h-4 mr-1" /> Archivia {articoliScelti.size} spuntati</Button>
                    : archiviaScelti === "chiedi"
                      ? <span className="flex items-center gap-1 text-sm">Archiviare {articoliScelti.size} articoli con le loro varianti? <Button size="sm" variant="destructive" onClick={archiviaArticoliScelti}>Sì, archivia</Button><Button size="sm" variant="ghost" onClick={() => setArchiviaScelti("no")}>No</Button></span>
                      : <span className="text-sm text-muted-foreground">Archivio… {archiviaScelti}</span>)}
                  <ImportaArticoliMexal articoli={articoli} varianti={varianti} onFatto={() => void caricaAnagrafiche()} />
                  <Button size="sm" data-nuovo onClick={() => setArticoloDialog(true)}><Plus className="w-4 h-4 mr-1" /> Nuovo articolo</Button>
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
                      </div>
                      {puoScrivere && (
                        <div className="flex items-center gap-1">
                          <Button size="sm" variant="outline" onClick={() => setRepartiDi(a)} title="Scegli in quali reparti di Vendite si può usare">Reparti</Button>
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
                            <TableRow key={v.id}>
                              <TableCell className="font-mono text-xs">{v.codice}</TableCell>
                              <TableCell>
                                <span className="inline-flex items-center gap-1.5">
                                  {v.ignifugo && <Flame className="w-3.5 h-3.5 text-orange-600" aria-label="Ignifugo" />}
                                  {descriviVariante(v) || "—"}
                                </span>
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
                          ))}
                        </TableBody>
                      </Table>
                    )}
                  </section>
                );
              })}
            </TabsContent>

            {/* ---------------- Bagni e pezze ---------------- */}
            <TabsContent value="pezze" className="space-y-4">
              {pezzaEvidenziata && (
                <p className="text-sm border-2 border-ink/20 bg-paper rounded-sm px-3 py-2">
                  Pezza <span className="font-mono font-semibold">{pezzaEvidenziata}</span> letta dall'etichetta: è la riga evidenziata qui sotto.
                </p>
              )}
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-[260px] flex-1 max-w-md">
                  <Label>Variante tessuto</Label>
                  <Select value={varianteSel} onValueChange={setVarianteSel}>
                    <SelectTrigger><SelectValue placeholder="Scegli una variante" /></SelectTrigger>
                    <SelectContent>
                      {variantiTessuto.map((v) => (
                        <SelectItem key={v.id} value={v.id}>{v.codice} — {articoloById.get(v.articolo_id)?.nome} {descriviVariante(v)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <div>
                    <Label>Formato etichette</Label>
                    <select
                      className="h-9 block rounded-md border border-input bg-background px-2 text-sm" value={formatoEtichette}
                      onChange={(e) => { const f = e.target.value as FormatoEtichette; setFormatoEtichette(f); try { localStorage.setItem("gestionale:formato-etichette", f); } catch { /* resta per questa sessione */ } }}
                    >
                      {FORMATI_ETICHETTE.map((f) => <option key={f.codice} value={f.codice}>{f.etichetta}</option>)}
                    </select>
                  </div>
                  <Button size="sm" variant="outline" disabled={!pezze.some((p) => p.stato === "disponibile")} onClick={() => stampaEtichette(pezze.filter((p) => p.stato === "disponibile"))}>
                    <QrCode className="w-4 h-4 mr-1" /> Etichette QR delle pezze disponibili
                  </Button>
                  {puoScrivere && (
                    <Button size="sm" data-nuovo disabled={!varianteCorrente} onClick={() => setCaricoDialog(true)}><Plus className="w-4 h-4 mr-1" /> Carica pezza</Button>
                  )}
                </div>
              </div>

              {variantiTessuto.length === 0 && (
                <p className="text-sm text-muted-foreground">Nessuna variante di tipo tessuto: creala nella scheda Articoli e varianti.</p>
              )}

              {varianteCorrente && (loadingPezze ? (
                <div className="grid place-items-center py-10"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
              ) : (
                <>
                  <section className="border-2 border-ink/20 bg-paper rounded-sm">
                    <h2 className="px-4 py-3 border-b border-ink/10 font-display text-lg font-semibold">Disponibilità per bagno</h2>
                    {bagni.length === 0 ? (
                      <p className="px-4 py-3 text-sm text-muted-foreground">Nessuna pezza disponibile.</p>
                    ) : (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Bagno</TableHead>
                            <TableHead className="text-right">Pezze</TableHead>
                            <TableHead className="text-right">Metri totali</TableHead>
                            <TableHead className="text-right">Pezza più lunga</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {bagni.map((b) => (
                            <TableRow key={b.bagno_id ?? "senza"}>
                              <TableCell>{b.codice_bagno ?? <span className="text-muted-foreground">Senza bagno</span>}</TableCell>
                              <TableCell className="text-right tabular-nums">{b.pezze}</TableCell>
                              <TableCell className="text-right tabular-nums">{fmtQta(b.metri)} m</TableCell>
                              <TableCell className="text-right tabular-nums">{b.pezza_piu_lunga_m != null ? `${fmtQta(b.pezza_piu_lunga_m)} m` : "—"}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    )}
                  </section>

                  <section className="border-2 border-ink/20 bg-paper rounded-sm">
                    <h2 className="px-4 py-3 border-b border-ink/10 font-display text-lg font-semibold">Pezze</h2>
                    {pezze.length === 0 ? (
                      <p className="px-4 py-3 text-sm text-muted-foreground">Nessuna pezza registrata per questa variante.</p>
                    ) : (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Codice</TableHead>
                            <TableHead>Bagno</TableHead>
                            <TableHead>Posizione</TableHead>
                            <TableHead className="text-right">Iniziale</TableHead>
                            <TableHead className="text-right">Residuo</TableHead>
                            <TableHead>Stato</TableHead>
                            <TableHead className="w-36" />
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {pezze.map((p) => (
                            <TableRow key={p.id} className={`${p.stato !== "disponibile" ? "opacity-60" : ""} ${p.codice === pezzaEvidenziata ? "bg-amber-100 dark:bg-amber-900/40" : ""}`}>
                              <TableCell className="font-mono text-xs">{p.codice}</TableCell>
                              <TableCell>{p.codice_bagno ?? "—"}</TableCell>
                              <TableCell>{p.posizione ?? "—"}</TableCell>
                              <TableCell className="text-right tabular-nums">{fmtQta(p.lunghezza_iniziale_m)} m</TableCell>
                              <TableCell className="text-right tabular-nums font-semibold">{fmtQta(p.residuo_m)} m</TableCell>
                              <TableCell><Badge variant={p.stato === "disponibile" ? "default" : "outline"}>{p.stato}</Badge></TableCell>
                              <TableCell className="whitespace-nowrap text-right">
                                <Button size="icon" variant="ghost" className="h-8 w-8" title="Etichetta QR di questa pezza" onClick={() => stampaEtichette([p])}><QrCode className="w-4 h-4" /></Button>
                                {puoScrivere && p.stato === "disponibile" && p.residuo_m > 0 && (
                                  <Button size="sm" variant="outline" onClick={() => setTaglioDi(p)}><Scissors className="w-4 h-4 mr-1" /> Taglia</Button>
                                )}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    )}
                  </section>
                </>
              ))}
            </TabsContent>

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
        )}
      </main>
      <DatiAziendaDialog open={datiAzienda} onOpenChange={setDatiAzienda} />
      <CopiaSicurezzaDialog open={copiaSicurezza} onOpenChange={setCopiaSicurezza} />
      <footer className="fixed bottom-0 inset-x-0 z-30 border-t-2 border-ink bg-paper/95 backdrop-blur px-3 py-1.5 text-[11px] text-muted-foreground flex flex-wrap gap-x-4 gap-y-0.5 justify-center">
        {[["F10", "salva / conferma"], ["Invio", "campo successivo"], ["↑ ↓ ← →", "campi, pulsanti, righe delle tabelle"], ["Pag↑ Pag↓", "10 righe"], ["Tab", "comando successivo"], ["F1 F2 F3 F4", "aree"], ["Maiusc+F1…", "schede dell'area"], ["F5", "nuovo"], ["F7", "cerca"], ["F6", "trasforma in"], ["F8", "email"], ["F9", "stampa PDF"], ["Ctrl+Invio", "nuova riga"], ["Ctrl+Canc", "togli riga"], ["Esc", "indietro"]].map(([t, d]) => (
          <span key={t}><kbd className="font-mono font-semibold text-foreground border border-ink/30 rounded-sm px-1">{t}</kbd> {d}</span>
        ))}
      </footer>

      <ModificaMassivaDialog articoli={articoliSpuntati} varianti={varianti} open={massiva} onClose={() => setMassiva(false)} onSaved={caricaAnagrafiche} />
      <ArticoloDialog open={articoloDialog} onOpenChange={setArticoloDialog} onSaved={caricaAnagrafiche} />
      <RepartiDialog articolo={repartiDi} onClose={() => setRepartiDi(null)} onSaved={caricaAnagrafiche} />
      <VariantiInBloccoDialog articolo={inBloccoDi} varianti={varianti} onClose={() => setInBloccoDi(null)} onSaved={caricaAnagrafiche} />
      <VarianteDialog articolo={varianteDi} onClose={() => setVarianteDi(null)} onSaved={caricaAnagrafiche} />
      <CaricoDialog variante={varianteCorrente} open={caricoDialog} onOpenChange={setCaricoDialog} onSaved={dopoMovimento} />
      <TaglioDialog pezza={taglioDi} onClose={() => setTaglioDi(null)} onSaved={dopoMovimento} />
    </div>
  );
};

export default Gestionale;
