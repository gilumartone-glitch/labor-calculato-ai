import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { piatto } from "@/lib/gestionale/attributi";
import { descriviVariante, type Articolo, type Variante } from "@/lib/gestionale/types";

/**
 * La scelta dell'articolo in una riga di documento: si scrive un pezzo del NOSTRO codice, del codice del FORNITORE,
 * del nome o di un attributo, e si sceglie dall'elenco con le frecce e Invio. Un codice scritto per intero (nostro o
 * del fornitore) si sceglie con Invio anche senza guardare l'elenco. Il codice del fornitore serve solo a trovare:
 * sulla riga finisce sempre il nostro.
 */
export const SceltaVariante = ({ valore, varianti, articoloById, disabled, onScelta }: {
  valore: string | null; varianti: Variante[]; articoloById: Map<string, Articolo>; disabled?: boolean; onScelta: (id: string) => void;
}) => {
  const [testo, setTesto] = useState<string | null>(null);
  const [attiva, setAttiva] = useState(0);
  const scelta = valore ? varianti.find((v) => v.id === valore) ?? null : null;
  const indice = useMemo(() => varianti.map((v) => {
    const a = articoloById.get(v.articolo_id);
    return { v, nome: a?.nome ?? "", cerca: piatto(`${v.codice} ${v.codice_fornitore ?? ""} ${a?.nome ?? ""} ${descriviVariante(v)}`), codice: piatto(v.codice), fornitore: piatto(v.codice_fornitore) };
  }), [varianti, articoloById]);
  const proposte = useMemo(() => {
    if (testo == null) return [];
    const parole = piatto(testo).split(" ").filter(Boolean);
    if (parole.length === 0) return indice.slice(0, 30);
    const t = piatto(testo);
    return indice.filter((x) => parole.every((p) => x.cerca.includes(p)))
      .sort((x, y) => Number(y.codice === t || y.fornitore === t) - Number(x.codice === t || x.fornitore === t) || Number(y.codice.startsWith(t) || y.fornitore.startsWith(t)) - Number(x.codice.startsWith(t) || x.fornitore.startsWith(t)))
      .slice(0, 30);
  }, [testo, indice]);
  const aperto = testo != null && !disabled;
  const scegli = (id: string) => { onScelta(id); setTesto(null); };

  return (
    <div className="relative">
      <Input
        role="combobox" aria-expanded={aperto && proposte.length > 0} aria-autocomplete="list" aria-label="Articolo: codice nostro, codice del fornitore o nome"
        disabled={disabled} autoComplete="off" className="font-mono text-xs"
        placeholder="Codice o nome…" title={scelta ? `${scelta.codice} — ${articoloById.get(scelta.articolo_id)?.nome ?? ""}` : undefined}
        value={testo ?? (scelta ? scelta.codice : "")}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => { setTesto(e.target.value); setAttiva(0); }}
        onBlur={() => {
          // un codice scritto per intero (nostro o del fornitore) che è di un articolo solo si abbina da sé, anche uscendo con Tab
          const t = piatto(testo ?? "");
          const esatti = t ? indice.filter((x) => x.codice === t || x.fornitore === t) : [];
          if (esatti.length === 1 && esatti[0].v.id !== valore) onScelta(esatti[0].v.id);
          setTimeout(() => setTesto(null), 150);
        }}
        onKeyDown={(e) => {
          if (!aperto || proposte.length === 0) return;
          if (e.key === "ArrowDown") { e.preventDefault(); e.stopPropagation(); setAttiva((i) => Math.min(proposte.length - 1, i + 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); setAttiva((i) => Math.max(0, i - 1)); }
          else if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); scegli(proposte[Math.min(attiva, proposte.length - 1)].v.id); }
          else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setTesto(null); }
        }}
      />
      {aperto && proposte.length > 0 && (
        <ul role="listbox" aria-label="Articoli trovati" className="absolute z-50 left-0 mt-1 w-[34rem] max-w-[90vw] max-h-72 overflow-y-auto rounded-sm border-2 border-dept bg-background shadow-lg text-sm">
          {proposte.map((x, i) => (
            <li key={x.v.id} role="option" aria-selected={i === attiva}
              className={`px-3 py-1.5 cursor-pointer ${i === attiva ? "bg-dept text-dept-foreground" : "hover:bg-dept-soft"}`}
              onMouseDown={(e) => { e.preventDefault(); scegli(x.v.id); }}>
              <span className="font-mono text-xs">{x.v.codice}</span>
              {x.v.codice_fornitore && <span className="font-mono text-xs opacity-80"> · forn. {x.v.codice_fornitore}</span>}
              <span> — {x.nome}</span>
              {descriviVariante(x.v) && <span className="opacity-80"> · {descriviVariante(x.v)}</span>}
            </li>
          ))}
        </ul>
      )}
      {aperto && proposte.length === 0 && testo.trim() !== "" && (
        <p className="absolute z-50 left-0 mt-1 w-72 rounded-sm border-2 border-amber-600 bg-amber-50 text-amber-900 px-3 py-1.5 text-xs shadow-lg">Nessun articolo con questo codice o nome.</p>
      )}
    </div>
  );
};
