import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import { impostaFornitoreArticolo } from "@/lib/gestionale/api";
import type { Articolo } from "@/lib/gestionale/types";

/** Di un articolo: da chi si compra di solito, e se sui documenti deve uscire col codice del fornitore al posto del nostro. */
export const FornitoreArticoloDialog = ({ articolo, fornitori, daAcquisti, onClose, onSaved }: {
  articolo: Articolo | null; fornitori: { id: string; ragione_sociale: string; usa_codice_fornitore?: boolean }[]; daAcquisti: string[];
  onClose: () => void; onSaved: () => void | Promise<void>;
}) => {
  const [fornitoreId, setFornitoreId] = useState("");
  const [usa, setUsa] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (articolo) { setFornitoreId(articolo.fornitore_id ?? ""); setUsa(Boolean(articolo.usa_codice_fornitore)); } }, [articolo]);
  if (!articolo) return null;
  const scelto = fornitori.find((f) => f.id === fornitoreId) ?? null;
  const obbligo = Boolean(scelto?.usa_codice_fornitore);
  const salva = async () => {
    setSaving(true);
    try { await impostaFornitoreArticolo(articolo.id, fornitoreId || null, usa); await onSaved(); toast({ title: "Fornitore salvato" }); onClose(); }
    catch (e) { toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" }); } finally { setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Fornitore · {articolo.nome}</DialogTitle></DialogHeader>
        <div className="grid gap-3">
          <div>
            <Label htmlFor="fa-forn">Fornitore abituale</Label>
            <select id="fa-forn" autoFocus className="h-10 w-full rounded-sm border border-input bg-background px-3 text-sm" value={fornitoreId} onChange={(e) => setFornitoreId(e.target.value)}>
              <option value="">— non indicato —</option>
              {fornitori.map((f) => <option key={f.id} value={f.id}>{f.ragione_sociale}</option>)}
            </select>
          </div>
          {daAcquisti.length > 0 && <p className="text-sm">Comprato finora da: <b>{daAcquisti.join(", ")}</b>.</p>}
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={usa || obbligo} disabled={obbligo} onChange={(e) => setUsa(e.target.checked)} />
            <span>Usa codice fornitore: sui documenti, anche quelli ai clienti, questo articolo esce col codice del fornitore al posto del nostro (per le varianti che ce l'hanno).
              {obbligo && <span className="block text-xs text-muted-foreground">Già deciso sulla scheda di {scelto?.ragione_sociale} per tutti i suoi articoli.</span>}</span>
          </label>
          <p className="text-xs text-muted-foreground">Vale per i documenti fatti da ora: quelli già confermati restano col codice che avevano.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={onClose}>Annulla</Button>
          <Button data-f10 disabled={saving} onClick={salva}>{saving && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}Salva</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
