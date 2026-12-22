import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { capPerComune, cercaComuni, comuniItaliani, comuniPerCap, type Comune } from "@/lib/gestionale/comuni";

type Valori = { cap: string | null; citta: string | null; provincia: string | null };

/**
 * CAP, città e provincia di un indirizzo italiano, che si compilano l'uno dall'altro:
 * scritto il CAP esce la città (se quel CAP serve più comuni si sceglie dall'elenco); scritte tre lettere
 * della città esce l'elenco dei comuni in ordine alfabetico, e scegliendone uno si compilano provincia e CAP.
 * L'elenco si usa da tastiera: frecce su e giù per scorrere, Invio per scegliere, Esc per chiuderlo.
 * Per gli indirizzi esteri (`italia` falso) restano tre campi liberi. Quello che si scrive a mano non viene mai impedito.
 */
export const CampiCitta = ({ cap, citta, provincia, italia, onChange }: Valori & { italia: boolean; onChange: (patch: Partial<Valori>) => void }) => {
  const [comuni, setComuni] = useState<Comune[]>([]);
  const [proposte, setProposte] = useState<Comune[]>([]);
  const [nota, setNota] = useState("");
  /** la voce dell'elenco su cui si è con le frecce */
  const [attiva, setAttiva] = useState(0);
  const elencoRef = useRef<HTMLUListElement>(null);
  useEffect(() => { setAttiva(0); }, [proposte]);
  useEffect(() => { elencoRef.current?.querySelector<HTMLElement>(`[data-voce="${attiva}"]`)?.scrollIntoView({ block: "nearest" }); }, [attiva]);
  const chiusura = useRef<number | null>(null);
  const cittaRef = useRef<HTMLInputElement>(null);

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
    else if (trovati.length > 1) { setProposte(trovati); setNota(`Il CAP ${v.trim()} serve ${trovati.length} comuni: scegli quello giusto (frecce e Invio).`); cittaRef.current?.focus(); }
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
          <Input ref={cittaRef} value={citta ?? ""} autoComplete="off" placeholder={italia ? "scrivi 3 lettere…" : undefined}
            onChange={(e) => void cambiaCitta(e.target.value)}
            onFocus={() => { if (chiusura.current) window.clearTimeout(chiusura.current); }}
            // l'elenco si chiude uscendo dal campo, ma dopo un attimo: il clic su una voce deve arrivare
            onBlur={() => { chiusura.current = window.setTimeout(() => setProposte([]), 180); }}
            role="combobox" aria-expanded={proposte.length > 0} aria-controls="elenco-comuni" aria-autocomplete="list"
            onKeyDown={(e) => {
              if (proposte.length === 0) return;
              // con l'elenco aperto frecce, Invio ed Esc sono dell'elenco: non devono spostare il fuoco o chiudere la finestra
              if (e.key === "ArrowDown") { e.preventDefault(); e.stopPropagation(); setAttiva((i) => Math.min(proposte.length - 1, i + 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); setAttiva((i) => Math.max(0, i - 1)); }
              else if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); scegli(proposte[Math.min(attiva, proposte.length - 1)], cap); }
              else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setProposte([]); }
            }} />
          {proposte.length > 0 && (
            <ul ref={elencoRef} id="elenco-comuni" role="listbox" aria-label="Comuni" className="absolute z-50 left-0 right-0 mt-1 max-h-60 overflow-y-auto rounded-sm border-2 border-ink/25 bg-background shadow-lg text-sm">
              {proposte.map((c, i) => (
                <li key={`${c.nome}|${c.provincia}`} role="option" aria-selected={i === attiva} data-voce={i}>
                  <button type="button" tabIndex={-1} onMouseEnter={() => setAttiva(i)}
                    className={`w-full flex items-baseline justify-between gap-3 px-2.5 py-1.5 text-left focus:outline-none ${i === attiva ? "bg-primary/15" : "hover:bg-muted"}`}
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
