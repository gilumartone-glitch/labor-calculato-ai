import { useState } from "react";
import { MapPin, Pencil, Plus, Star, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CampiLuogo } from "./CampiLuogo";
import { LUOGO_VUOTO, testoLuogo, type Luogo } from "@/lib/gestionale/destinazioni";

/** Un indirizzo di spedizione mentre si compila la scheda del cliente: si salva insieme alla scheda. */
export type VoceSpedizione = { id?: string; luogo: Luogo; predefinita: boolean; cambiata?: boolean; tolta?: boolean };

/**
 * Gli indirizzi di spedizione nella scheda del cliente: dove mandare la merce quando non è la sede (teatri,
 * magazzini, cantieri). Uno può essere il predefinito, proposto per primo quando il lavoro va al Flow.
 * Qui non si scrive nel database: l'elenco torna alla scheda, che lo salva col resto.
 */
export const IndirizziSpedizione = ({ voci, onChange }: { voci: VoceSpedizione[]; onChange: (v: VoceSpedizione[]) => void }) => {
  const [aperta, setAperta] = useState<number | null>(null);
  const cambia = (i: number, patch: Partial<VoceSpedizione>) => onChange(voci.map((v, j) => (j === i ? { ...v, ...patch, cambiata: true } : v)));
  const predefinita = (i: number) => onChange(voci.map((v, j) => ({ ...v, predefinita: j === i ? !v.predefinita : false, cambiata: v.cambiata || j === i || v.predefinita })));
  const togli = (i: number) => { onChange(voci[i].id ? voci.map((v, j) => (j === i ? { ...v, tolta: true, predefinita: false } : v)) : voci.filter((_, j) => j !== i)); setAperta(null); };
  const aggiungi = () => { onChange([...voci, { luogo: { ...LUOGO_VUOTO }, predefinita: voci.every((v) => v.tolta), cambiata: true }]); setAperta(voci.length); };

  return (
    <div className="grid gap-2 border-2 border-ink/15 rounded-sm p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold inline-flex items-center gap-1.5"><MapPin className="w-4 h-4" /> Indirizzi di spedizione</span>
        <Button type="button" size="sm" variant="outline" onClick={aggiungi}><Plus className="w-4 h-4 mr-1" /> Aggiungi indirizzo</Button>
      </div>
      {voci.every((v) => v.tolta) && <p className="text-xs text-muted-foreground">Nessuno: la merce va alla sede qui sopra. Aggiungili se il cliente riceve altrove (teatro, magazzino, cantiere): verranno proposti quando il lavoro va al Flow e compariranno in Logistica.</p>}
      {voci.map((v, i) => v.tolta ? null : (
        <div key={v.id ?? `nuovo-${i}`} className="grid gap-2 border border-ink/15 rounded-sm px-2.5 py-2">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="min-w-0 flex-1">
              <span className="font-semibold">{v.luogo.indirizzo.trim() ? testoLuogo(v.luogo) : "Indirizzo nuovo"}</span>
              {v.predefinita && <span className="ml-2 text-xs text-primary font-semibold">predefinito</span>}
            </span>
            <Button type="button" size="sm" variant="ghost" title={v.predefinita ? "Non è più il predefinito" : "Proponilo per primo"} aria-pressed={v.predefinita} onClick={() => predefinita(i)}><Star className={`w-4 h-4 ${v.predefinita ? "fill-current text-primary" : ""}`} /></Button>
            <Button type="button" size="sm" variant="ghost" title="Modifica" onClick={() => setAperta(aperta === i ? null : i)}><Pencil className="w-4 h-4" /></Button>
            <Button type="button" size="sm" variant="ghost" title="Togli dall'elenco" onClick={() => togli(i)}><X className="w-4 h-4" /></Button>
          </div>
          {aperta === i && <CampiLuogo luogo={v.luogo} onChange={(l) => cambia(i, { luogo: l })} />}
        </div>
      ))}
    </div>
  );
};
