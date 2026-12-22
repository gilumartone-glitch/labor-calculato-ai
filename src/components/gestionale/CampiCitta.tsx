import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { capPerComune, cercaComuni, comuniItaliani, comuniPerCap, type Comune } from "@/lib/gestionale/comuni";

type Valori = { cap: string | null; citta: string | null; provincia: string | null };

/**
 * CAP, città e provincia di un indirizzo italiano, che si compilano l'uno dall'altro:
 * scritto il CAP esce la città (se quel CAP serve più comuni si sceglie dall'elenco); scritte tre lettere
 * della città esce l'elenco dei comuni in ordine alfabetico, e scegliendone uno si compilano provincia e CAP.
 * Per gli indirizzi esteri (`italia` falso) restano tre campi liberi. Quello che si scrive a mano non viene mai impedito.
 */
export const CampiCitta = ({ cap, citta, provincia, italia, onChange }: Valori & { italia: boolean; onChange: (patch: Partial<Valori>) => void }) => {
  const [comuni, setComuni] = useState<Comune[]>([]);
  const [proposte, setProposte] = useState<Comune[]>([]);
  const [nota, setNota] = useState("");
  const chiusura = useRef<number | null>(null);

  useEffect(() => {
    if (!italia) { setProposte([]); setNota(""); return; }
    let vivo = true;
    void comuniItaliani().then((c) => { if (vivo) setComuni(c); });
    return () => { vivo = false; };
  }, [italia]);
  useEffect(() => () => { if (chiusura.current) window.clearTimeout(chiusura.current); }, []);

  const vuoto = (v: string) => (v.trim() === "" ? null : v);
  const scegli = (c: Comune, capScritto: string | null) => {
    const capNuovo = capPerComune(c, capScritto);
    onChange({ citta: c.nome, provincia: c.provincia, cap: capNuovo });
    setProposte([]);
    setNota(capNuovo ? "" : `${c.nome} ha più CAP (${c.cap.replace(/-/g, " – ")}): scrivi quello della via.`);
  };

  /** l'elenco, anche se chi scrive è più veloce dello scaricamento */
  const elenco = async () => (comuni.length > 0 ? comuni : comuniItaliani());

  const cambiaCap = async (v: string) => {
    onChange({ cap: vuoto(v) });
    setNota("");
    if (!italia || !/^\d{5}$/.test(v.trim())) { setProposte([]); return; }
    const tutti = await elenco();
    const trovati = comuniPerCap(tutti, v.trim());
    if (trovati.length === 1) { onChange({ cap: v.trim(), citta: trovati[0].nome, provincia: trovati[0].provincia }); setProposte([]); }
    else if (trovati.length > 1) { setProposte(trovati); setNota(`Il CAP ${v.trim()} serve ${trovati.length} comuni: scegli quello giusto.`); }
    else { setProposte([]); if (tutti.length > 0) setNota(`Non trovo comuni italiani con il CAP ${v.trim()}: controlla che sia giusto.`); }
  };
  const ultimaCitta = useRef("");
  const cambiaCitta = async (v: string) => {
    onChange({ citta: vuoto(v) });
    setNota("");
    ultimaCitta.current = v;
    if (!italia) { setProposte([]); return; }
    const tutti = await elenco();
    if (ultimaCitta.current === v) setProposte(cercaComuni(tutti, v));   // nel frattempo può essere stato scritto altro
  };

  return (
    <div className="grid gap-1">
      <div className="grid grid-cols-4 gap-3">
        <div>
          <Label>CAP</Label>
          <Input value={cap ?? ""} inputMode={italia ? "numeric" : undefined} autoComplete="off" onChange={(e) => void cambiaCap(e.target.value)} />
        </div>
        <div className="col-span-2 relative">
          <Label>Città</Label>
          <Input value={citta ?? ""} autoComplete="off" placeholder={italia ? "scrivi 3 lettere…" : undefined}
            onChange={(e) => void cambiaCitta(e.target.value)}
            onFocus={() => { if (chiusura.current) window.clearTimeout(chiusura.current); }}
            // l'elenco si chiude uscendo dal campo, ma dopo un attimo: il clic su una voce deve arrivare
            onBlur={() => { chiusura.current = window.setTimeout(() => setProposte([]), 180); }}
            onKeyDown={(e) => { if (e.key === "Escape" && proposte.length > 0) { e.stopPropagation(); setProposte([]); } }} />
          {proposte.length > 0 && (
            <ul role="listbox" aria-label="Comuni" className="absolute z-50 left-0 right-0 mt-1 max-h-60 overflow-y-auto rounded-sm border-2 border-ink/25 bg-background shadow-lg text-sm">
              {proposte.map((c) => (
                <li key={`${c.nome}|${c.provincia}`} role="option" aria-selected={false}>
                  <button type="button" className="w-full flex items-baseline justify-between gap-3 px-2.5 py-1.5 text-left hover:bg-muted focus:bg-muted focus:outline-none"
                    // mousedown, non click: così il campo non perde il fuoco prima della scelta
                    onMouseDown={(e) => { e.preventDefault(); scegli(c, cap); }}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); scegli(c, cap); } }}>
                    <span className="truncate">{c.nome} <span className="text-muted-foreground">({c.provincia})</span></span>
                    <span className="font-mono text-xs text-muted-foreground shrink-0">{/^\d{5}$/.test(c.cap) ? c.cap : "più CAP"}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <Label>Prov.</Label>
          <Input value={provincia ?? ""} maxLength={italia ? 2 : undefined} autoComplete="off" onChange={(e) => onChange({ provincia: vuoto(e.target.value) })} />
        </div>
      </div>
      {nota && <p className="text-xs text-amber-700">{nota}</p>}
    </div>
  );
};
