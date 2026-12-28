import { useState } from "react";
import { Check, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/hooks/use-toast";
import { aggiornaValoreAttributo, archiviaValoreAttributo, creaValoreAttributo, impostaUnitaAttributo } from "@/lib/gestionale/api";
import { componiValore, piatto, pulisciUnita, valoreUguale, type Attributo, type ValoreAttributo } from "@/lib/gestionale/attributi";

const ALTRA = "__altra__";
const selectCls = "h-10 rounded-sm border border-input bg-background px-2 text-sm";
const num = (n: number | null) => (n == null ? "" : String(n).replace(".", ","));

/**
 * Registra al volo un valore di un attributo (o ne corregge uno, con `esistente`). L'operatore scrive solo il testo o i numeri
 * e sceglie l'unità: la scritta finale la compone il programma, ed è mostrata prima di salvare.
 * Se il valore c'è già non lo raddoppia: restituisce quello. «Altra unità…» la aggiunge a quelle dell'attributo.
 */
export const NuovoValoreAttributo = ({ attributo, esistente, onFatto, onAnnulla }: {
  attributo: Attributo; esistente?: ValoreAttributo; onFatto: (v: ValoreAttributo, unitaNuove?: string[]) => void | Promise<void>; onAnnulla: () => void;
}) => {
  const [testo, setTesto] = useState(esistente?.etichetta ?? "");
  const [n1, setN1] = useState(num(esistente?.numero ?? null));
  const [n2, setN2] = useState(num(esistente?.numero2 ?? null));
  const [unita, setUnita] = useState(esistente?.unita ?? attributo.unita_ammesse[0] ?? ALTRA);
  const [altra, setAltra] = useState("");
  const [occupato, setOccupato] = useState(false);
  const conUnita = attributo.tipo !== "testo";
  const unitaScelta = unita === ALTRA ? altra.replace(/\s+/g, " ").trim() : unita;
  const unitaAmmesse = unita === ALTRA && unitaScelta ? pulisciUnita([...attributo.unita_ammesse, unitaScelta]) : attributo.unita_ammesse;
  const pronto = componiValore({ tipo: attributo.tipo, unita_ammesse: unitaAmmesse }, { testo, numero: n1, numero2: n2, unita: unitaScelta });
  const anteprima = typeof pronto === "string" ? null : pronto.etichetta;

  const salva = async () => {
    if (typeof pronto === "string") { toast({ title: "Valore da completare", description: pronto, variant: "destructive" }); return; }
    const gia = valoreUguale(attributo, pronto);
    if (gia && gia.id !== esistente?.id) {
      if (esistente) { toast({ title: "Questo valore c'è già", description: `«${gia.etichetta}» è già registrato.`, variant: "destructive" }); return; }
      setOccupato(true);
      try {
        if (gia.archiviato_il) await archiviaValoreAttributo(gia.id, false);
        await onFatto({ ...gia, archiviato_il: null });
      } catch (e) { toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" }); } finally { setOccupato(false); }
      return;
    }
    setOccupato(true);
    try {
      const nuove = conUnita && !attributo.unita_ammesse.some((u) => piatto(u) === piatto(pronto.unita)) ? unitaAmmesse : undefined;
      if (nuove) await impostaUnitaAttributo(attributo.id, nuove);
      if (esistente) { await aggiornaValoreAttributo(esistente.id, pronto); await onFatto({ ...esistente, ...pronto }, nuove); }
      else {
        // se i valori sono stati messi in ordine a mano, quello nuovo va in fondo; altrimenti si ordina da solo
        const massimo = attributo.valori.reduce((m, x) => Math.max(m, x.ordine), 0);
        await onFatto(await creaValoreAttributo(attributo.id, pronto, massimo > 0 ? massimo + 1 : 0), nuove);
      }
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      toast({ title: "Non registrato", description: /duplicate|unique/i.test(m) ? "Questo valore c'è già." : m, variant: "destructive" });
    } finally { setOccupato(false); }
  };
  const tasti = (e: React.KeyboardEvent) => {
    // Invio registra (il gestore dei tasti del Gestionale si fa da parte: data-tasti-propri); sui pulsanti e sulla tendina resta il loro
    if (e.key === "Enter" && e.target instanceof HTMLInputElement) { e.preventDefault(); e.stopPropagation(); void salva(); }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 border-2 border-dashed border-dept bg-dept-soft/50 rounded-sm p-2" data-tasti-propri onKeyDown={tasti}>
      {attributo.tipo === "testo" ? (
        <Input autoFocus aria-label={`Nuovo valore di ${attributo.nome}`} className="w-56" value={testo} onChange={(e) => setTesto(e.target.value)} placeholder={`es. ${attributo.nome === "Colore" ? "Rosso" : "valore"}`} />
      ) : (
        <>
          <Input autoFocus aria-label={attributo.tipo === "dimensioni" ? "Prima misura" : "Numero"} inputMode="decimal" className="w-24" value={n1} onChange={(e) => setN1(e.target.value)} placeholder="520" />
          {attributo.tipo === "dimensioni" && <><span aria-hidden>×</span><Input aria-label="Seconda misura" inputMode="decimal" className="w-24" value={n2} onChange={(e) => setN2(e.target.value)} placeholder="2050" /></>}
          <select aria-label="Unità di misura" className={selectCls} value={unita} onChange={(e) => setUnita(e.target.value)}>
            {attributo.unita_ammesse.map((u) => <option key={u} value={u}>{u}</option>)}
            <option value={ALTRA}>altra unità…</option>
          </select>
          {unita === ALTRA && <Input aria-label="Nuova unità di misura" className="w-24" value={altra} onChange={(e) => setAltra(e.target.value)} placeholder="es. Mt" />}
        </>
      )}
      <span className="text-sm" aria-live="polite">{anteprima ? <>si registra come <b className="font-mono">{anteprima}</b></> : <span className="text-muted-foreground">{typeof pronto === "string" ? pronto : ""}</span>}</span>
      <span className="ml-auto flex gap-1">
        <Button type="button" size="sm" disabled={occupato || !anteprima} onClick={salva}>{occupato ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Check className="w-4 h-4 mr-1" />}{esistente ? "Salva" : "Registra"}</Button>
        <Button type="button" size="sm" variant="outline" onClick={onAnnulla}><X className="w-4 h-4 mr-1" />Annulla</Button>
      </span>
    </div>
  );
};
