import { useState } from "react";
import { Archive, Loader2, Pencil, Plus, TriangleAlert, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { aggiornaAttributo, archiviaAttributo, creaAttributo } from "@/lib/gestionale/api";
import { ATTRIBUTI_BASE, controllaAttributo, TIPO_ATTRIBUTO_LABEL, type Attributo, type AttributoBozza, type TipoAttributo } from "@/lib/gestionale/attributi";
import { CATEGORIA_LABEL, type Categoria } from "@/lib/gestionale/types";

const errore = (e: unknown) => toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
const CATEGORIE = Object.keys(CATEGORIA_LABEL) as Categoria[];
const perChi = (c: Categoria[]) => (c.length === 0 ? "tutti i prodotti" : c.map((x) => CATEGORIA_LABEL[x]).join(", "));
const VUOTO: AttributoBozza = { nome: "", tipo: "testo", unita: "", valori: [], categorie: [] };

/**
 * Magazzino › Attributi: le caratteristiche con cui si distinguono le varianti di un prodotto.
 * Quelle di base ci sono da sempre; qui si creano le altre. Non si cancellano: si archiviano.
 */
export const AttributiTab = ({ attributi, puoScrivere, onChanged }: { attributi: Attributo[] | null; puoScrivere: boolean; onChanged: () => void | Promise<void> }) => {
  const [inModifica, setInModifica] = useState<Attributo | "nuovo" | null>(null);
  const [bozza, setBozza] = useState<AttributoBozza>(VUOTO);
  const [valoriTesto, setValoriTesto] = useState("");
  const [occupato, setOccupato] = useState(false);
  const [ancheArchiviati, setAncheArchiviati] = useState(false);

  if (attributi === null) {
    return <p className="text-sm border-2 border-amber-600 bg-amber-50 text-amber-900 rounded-sm px-3 py-2 max-w-3xl"><TriangleAlert className="w-4 h-4 inline mr-1" /> Il modulo degli attributi non è ancora attivo sul server: serve applicare la modifica al database.</p>;
  }
  const esistente = inModifica && inModifica !== "nuovo" ? inModifica : null;
  const apri = (a: Attributo | "nuovo") => {
    setInModifica(a);
    if (a === "nuovo") { setBozza(VUOTO); setValoriTesto(""); }
    else { setBozza({ nome: a.nome, tipo: a.tipo, unita: a.unita ?? "", valori: a.valori, categorie: a.categorie }); setValoriTesto(a.valori.join(", ")); }
  };
  const completa = (): AttributoBozza => ({ ...bozza, valori: valoriTesto.split(/[,;\n]/).map((v) => v.trim()).filter(Boolean) });
  const salva = async () => {
    const b = completa();
    const errori = controllaAttributo(b, attributi, esistente?.id);
    if (errori.length > 0) { toast({ title: "Attributo da correggere", description: errori.join(" "), variant: "destructive" }); return; }
    setOccupato(true);
    try {
      if (esistente) await aggiornaAttributo(esistente.id, b);
      else await creaAttributo(b, attributi.map((a) => a.codice), attributi.reduce((m, a) => Math.max(m, a.ordine), 0) + 1);
      await onChanged(); setInModifica(null);
      toast({ title: esistente ? "Attributo salvato" : "Attributo creato", description: esistente ? undefined : `Da ora «${b.nome.trim()}» si può compilare sui prodotti.` });
    } catch (e) { errore(e); } finally { setOccupato(false); }
  };
  const archivia = async (a: Attributo, si: boolean) => {
    try { await archiviaAttributo(a.id, si); await onChanged(); toast({ title: si ? `«${a.nome}» archiviato` : `«${a.nome}» ripristinato`, description: si ? "Non si propone più sui prodotti nuovi; i valori già scritti restano." : undefined }); } catch (e) { errore(e); }
  };
  const mostrati = attributi.filter((a) => ancheArchiviati || !a.archiviato_il);
  const archiviati = attributi.filter((a) => a.archiviato_il).length;

  return (
    <div className="space-y-4 max-w-4xl">
      <p className="text-sm text-muted-foreground">
        Gli attributi sono le caratteristiche che distinguono le varianti di un prodotto. Inserendo lo stesso prodotto con un attributo diverso (un altro colore, un'altra altezza) nasce da sola una variante nuova; con gli stessi attributi si ritrova quella che c'è già.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {puoScrivere && <Button data-nuovo onClick={() => apri("nuovo")}><Plus className="w-4 h-4 mr-1" /> Nuovo attributo</Button>}
        {archiviati > 0 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={ancheArchiviati} onChange={(e) => setAncheArchiviati(e.target.checked)} /> Mostra anche i {archiviati} archiviati</label>}
      </div>

      {puoScrivere && inModifica && (
        <div className="border-2 border-dashed border-dept rounded-sm p-4 space-y-3 bg-dept-soft/40">
          <h2 className="font-display text-lg font-semibold">{esistente ? `Modifica «${esistente.nome}»` : "Nuovo attributo"}</h2>
          <div className="grid md:grid-cols-[1fr_14rem] gap-3">
            <div><Label htmlFor="att-nome">Nome</Label><Input id="att-nome" autoFocus value={bozza.nome} onChange={(e) => setBozza((p) => ({ ...p, nome: e.target.value }))} placeholder="es. Composizione, Larghezza utile, Tipo di orlo" /></div>
            <div>
              <Label htmlFor="att-tipo">Che cosa ci si scrive</Label>
              <select id="att-tipo" disabled={!!esistente} value={bozza.tipo} onChange={(e) => setBozza((p) => ({ ...p, tipo: e.target.value as TipoAttributo }))}
                className="h-10 w-full rounded-sm border border-input bg-background px-3 text-sm disabled:opacity-60">
                {(Object.keys(TIPO_ATTRIBUTO_LABEL) as TipoAttributo[]).map((t) => <option key={t} value={t}>{TIPO_ATTRIBUTO_LABEL[t]}</option>)}
              </select>
            </div>
          </div>
          {bozza.tipo === "numero" && <div className="max-w-xs"><Label htmlFor="att-unita">Unità di misura (facoltativa)</Label><Input id="att-unita" value={bozza.unita} onChange={(e) => setBozza((p) => ({ ...p, unita: e.target.value }))} placeholder="cm, mm, g/m², kg…" /></div>}
          {bozza.tipo === "lista" && <div><Label htmlFor="att-valori">Valori tra cui scegliere, separati da virgola</Label><Input id="att-valori" value={valoriTesto} onChange={(e) => setValoriTesto(e.target.value)} placeholder="Semplice, Doppio, Piombato" /></div>}
          <fieldset>
            <legend className="text-sm font-medium">Su quali prodotti si propone</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1">
              {CATEGORIE.map((c) => (
                <label key={c} className="flex items-center gap-1.5 text-sm">
                  <input type="checkbox" checked={bozza.categorie.includes(c)} onChange={(e) => setBozza((p) => ({ ...p, categorie: e.target.checked ? [...p.categorie, c] : p.categorie.filter((x) => x !== c) }))} /> {CATEGORIA_LABEL[c]}
                </label>
              ))}
            </div>
            <p className="text-xs text-muted-foreground mt-1">Nessuna spunta = su tutti.</p>
          </fieldset>
          {esistente && <p className="text-xs text-muted-foreground">Il tipo non si cambia: le varianti già fatte lo usano. Se serve diverso, archivia questo e creane uno nuovo.</p>}
          <div className="flex gap-2">
            <Button data-f10 disabled={occupato} onClick={salva}>{occupato && <Loader2 className="w-4 h-4 mr-1 animate-spin" />} Salva</Button>
            <Button variant="outline" data-esc onClick={() => setInModifica(null)}>Annulla</Button>
          </div>
        </div>
      )}

      <div className="border-2 border-ink/20 rounded-sm bg-paper overflow-x-auto">
        <Table>
          <TableHeader><TableRow><TableHead>Attributo</TableHead><TableHead>Che cosa ci si scrive</TableHead><TableHead>Si propone su</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {mostrati.map((a) => (
              <TableRow key={a.id} className={a.archiviato_il ? "opacity-60" : ""}>
                <TableCell className="font-semibold">{a.nome}{a.archiviato_il && <Badge variant="outline" className="ml-2">archiviato</Badge>}</TableCell>
                <TableCell>{TIPO_ATTRIBUTO_LABEL[a.tipo]}{a.tipo === "numero" && a.unita ? ` (${a.unita})` : ""}{a.tipo === "lista" ? `: ${a.valori.join(", ")}` : ""}</TableCell>
                <TableCell>{perChi(a.categorie)}</TableCell>
                <TableCell className="text-right whitespace-nowrap space-x-1">
                  {puoScrivere && !a.archiviato_il && <Button size="sm" variant="outline" onClick={() => apri(a)}><Pencil className="w-3.5 h-3.5 mr-1" /> Modifica</Button>}
                  {puoScrivere && (a.archiviato_il
                    ? <Button size="sm" variant="outline" onClick={() => archivia(a, false)}><Undo2 className="w-3.5 h-3.5 mr-1" /> Ripristina</Button>
                    : <Button size="sm" variant="outline" onClick={() => archivia(a, true)}><Archive className="w-3.5 h-3.5 mr-1" /> Archivia</Button>)}
                </TableCell>
              </TableRow>
            ))}
            {mostrati.length === 0 && <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground py-4">Nessun attributo creato: per ora ci sono solo quelli di base qui sotto.</TableCell></TableRow>}
            {ATTRIBUTI_BASE.map((b) => (
              <TableRow key={b.nome} className="bg-muted/40">
                <TableCell className="font-semibold">{b.nome} <Badge variant="outline" className="ml-2">di base</Badge></TableCell>
                <TableCell>{TIPO_ATTRIBUTO_LABEL[b.tipo]}{b.unita ? ` (${b.unita})` : ""}</TableCell>
                <TableCell>{perChi(b.categorie)}</TableCell>
                <TableCell className="text-right text-xs text-muted-foreground">sempre presente</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
};
