import { useState } from "react";
import { Archive, ArrowDown, ArrowUp, Check, Loader2, Pencil, Plus, TriangleAlert, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { aggiornaReparto, creaReparto } from "@/lib/gestionale/api";
import { codiceDaNome, piatto } from "@/lib/gestionale/attributi";
import type { Articolo, RepartoScheda } from "@/lib/gestionale/types";

const errore = (e: unknown) => toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
const siglaDa = (nome: string) => piatto(nome).replace(/[^a-z0-9]/g, "").slice(0, 3).toUpperCase();
/** I sei reparti che hanno una pagina in Vendite. */
const CON_PAGINA = new Set(["danza", "pavimenti", "ignifugo", "stampa", "tessuti", "nastri"]);

/** Magazzino › Reparti: i reparti a cui si assegnano i prodotti. Si aggiungono, si rinominano, si riordinano, si archiviano (mai cancellati). */
export const RepartiTab = ({ reparti, articoli, puoScrivere, onChanged }: { reparti: RepartoScheda[] | null; articoli: Articolo[]; puoScrivere: boolean; onChanged: () => void | Promise<void> }) => {
  const [inModifica, setInModifica] = useState<string | "nuovo" | null>(null);
  const [nome, setNome] = useState("");
  const [sigla, setSigla] = useState("");
  const [siglaToccata, setSiglaToccata] = useState(false);
  const [occupato, setOccupato] = useState(false);

  if (reparti === null) {
    return <p className="text-sm border-2 border-amber-600 bg-amber-50 text-amber-900 rounded-sm px-3 py-2 max-w-3xl"><TriangleAlert className="w-4 h-4 inline mr-1" /> I reparti modificabili non sono ancora attivi sul server: serve applicare la modifica al database. Per ora valgono i sei di sempre.</p>;
  }
  const attivi = reparti.filter((r) => !r.archiviato_il);
  const apri = (r: RepartoScheda | "nuovo") => {
    setInModifica(r === "nuovo" ? "nuovo" : r.codice); setNome(r === "nuovo" ? "" : r.nome); setSigla(r === "nuovo" ? "" : r.sigla); setSiglaToccata(r !== "nuovo");
  };
  const siglaFinale = (siglaToccata ? sigla : siglaDa(nome)).trim().toUpperCase();
  const salva = async () => {
    const n = nome.replace(/\s+/g, " ").trim();
    if (!n) { toast({ title: "Manca il nome del reparto", variant: "destructive" }); return; }
    if (!/^[A-Z0-9]{2,4}$/.test(siglaFinale)) { toast({ title: "Sigla da correggere", description: "Da 2 a 4 lettere o numeri, senza spazi (es. TES).", variant: "destructive" }); return; }
    if (reparti.some((r) => r.codice !== inModifica && !r.archiviato_il && piatto(r.nome) === piatto(n))) { toast({ title: `Il reparto «${n}» c'è già`, variant: "destructive" }); return; }
    const stessa = reparti.find((r) => r.codice !== inModifica && !r.archiviato_il && r.sigla === siglaFinale);
    if (stessa) { toast({ title: "Sigla già usata", description: `${siglaFinale} è la sigla di «${stessa.nome}»: i codici dei prodotti si confonderebbero.`, variant: "destructive" }); return; }
    setOccupato(true);
    try {
      if (inModifica === "nuovo") await creaReparto({ codice: codiceDaNome(n, reparti.map((r) => r.codice)), nome: n, sigla: siglaFinale, ordine: reparti.reduce((m, r) => Math.max(m, r.ordine), 0) + 1 });
      else if (inModifica) await aggiornaReparto(inModifica, { nome: n, sigla: siglaFinale });
      await onChanged(); setInModifica(null);
      toast({ title: inModifica === "nuovo" ? `Reparto «${n}» creato` : "Reparto salvato" });
    } catch (e) { errore(e); } finally { setOccupato(false); }
  };
  const archivia = async (r: RepartoScheda, si: boolean) => {
    try { await aggiornaReparto(r.codice, { archiviato_il: si ? new Date().toISOString() : null }); await onChanged(); toast({ title: si ? `«${r.nome}» archiviato` : `«${r.nome}» ripristinato`, description: si ? "Non si propone più; i prodotti che lo avevano lo tengono scritto." : undefined }); } catch (e) { errore(e); }
  };
  const sposta = async (r: RepartoScheda, passo: 1 | -1) => {
    const i = attivi.indexOf(r); const altro = attivi[i + passo];
    if (!altro) return;
    try {
      const nuovi = [...attivi]; nuovi[i] = altro; nuovi[i + passo] = r;
      await Promise.all(nuovi.map((x, n) => (x.ordine === n + 1 ? null : aggiornaReparto(x.codice, { ordine: n + 1 }))));
      await onChanged();
    } catch (e) { errore(e); }
  };
  const quanti = (codice: string) => articoli.filter((a) => !a.archiviato_il && (a.reparti ?? []).includes(codice)).length;

  return (
    <div className="space-y-4 max-w-4xl">
      <p className="text-sm text-muted-foreground">
        I reparti a cui si assegnano i prodotti. La sigla è l'inizio del codice dei prodotti del reparto (TES per Tessuti). Per assegnare o togliere un reparto a tanti prodotti insieme: Articoli e varianti › «Modifica in massa».
      </p>
      {puoScrivere && <Button data-nuovo onClick={() => apri("nuovo")}><Plus className="w-4 h-4 mr-1" /> Nuovo reparto</Button>}
      {puoScrivere && inModifica && (
        <div className="border-2 border-dashed border-dept bg-dept-soft/40 rounded-sm p-4 space-y-3">
          <h2 className="font-display text-lg font-semibold">{inModifica === "nuovo" ? "Nuovo reparto" : "Modifica reparto"}</h2>
          <div className="grid md:grid-cols-[1fr_10rem] gap-3">
            <div><Label htmlFor="rep-nome">Nome</Label><Input id="rep-nome" autoFocus value={nome} onChange={(e) => setNome(e.target.value)} placeholder="es. Scenotecnica" /></div>
            <div><Label htmlFor="rep-sigla">Sigla per i codici</Label><Input id="rep-sigla" className="font-mono uppercase" maxLength={4} value={siglaToccata ? sigla : siglaDa(nome)} onChange={(e) => { setSigla(e.target.value.toUpperCase()); setSiglaToccata(true); }} placeholder="SCE" /></div>
          </div>
          {inModifica !== "nuovo" && <p className="text-xs text-muted-foreground">Cambiare la sigla vale per i codici dei prodotti nuovi: quelli già dati restano.</p>}
          <div className="flex gap-2">
            <Button data-f10 disabled={occupato} onClick={salva}>{occupato ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Check className="w-4 h-4 mr-1" />} Salva</Button>
            <Button variant="outline" data-esc onClick={() => setInModifica(null)}><X className="w-4 h-4 mr-1" /> Annulla</Button>
          </div>
        </div>
      )}
      <div className="border-2 border-ink/20 rounded-sm bg-paper overflow-x-auto">
        <Table>
          <TableHeader><TableRow><TableHead>Reparto</TableHead><TableHead>Sigla</TableHead><TableHead className="text-right">Prodotti</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {reparti.map((r) => (
              <TableRow key={r.codice} className={r.archiviato_il ? "opacity-60" : ""}>
                <TableCell className="font-semibold">{r.nome}{r.archiviato_il && <Badge variant="outline" className="ml-2">archiviato</Badge>}{CON_PAGINA.has(r.codice) && <span className="ml-2 text-xs font-normal text-muted-foreground">ha la sua pagina in Vendite</span>}</TableCell>
                <TableCell className="font-mono">{r.sigla}</TableCell>
                <TableCell className="text-right tabular-nums">{quanti(r.codice)}</TableCell>
                <TableCell className="text-right whitespace-nowrap space-x-1">
                  {puoScrivere && !r.archiviato_il && <Button size="icon" variant="outline" className="h-8 w-8" title="Più su" aria-label={`Sposta ${r.nome} più su`} onClick={() => sposta(r, -1)}><ArrowUp className="w-3.5 h-3.5" /></Button>}
                  {puoScrivere && !r.archiviato_il && <Button size="icon" variant="outline" className="h-8 w-8" title="Più giù" aria-label={`Sposta ${r.nome} più giù`} onClick={() => sposta(r, 1)}><ArrowDown className="w-3.5 h-3.5" /></Button>}
                  {puoScrivere && !r.archiviato_il && <Button size="sm" variant="outline" onClick={() => apri(r)}><Pencil className="w-3.5 h-3.5 mr-1" /> Modifica</Button>}
                  {puoScrivere && (r.archiviato_il
                    ? <Button size="sm" variant="outline" onClick={() => archivia(r, false)}><Undo2 className="w-3.5 h-3.5 mr-1" /> Ripristina</Button>
                    : <Button size="sm" variant="outline" onClick={() => archivia(r, true)}><Archive className="w-3.5 h-3.5 mr-1" /> Archivia</Button>)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">Un reparto nuovo serve a ordinare il magazzino e a comporre i codici; in Vendite hanno una pagina propria solo i sei di partenza.</p>
    </div>
  );
};
