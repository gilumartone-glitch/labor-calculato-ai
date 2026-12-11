// Campo di testo che, quando lo si usa, propone i valori già inseriti in passato (clic per sceglierli).
import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";

const normalizza = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

export const CampoSuggerito = ({
  value, onChange, suggerimenti, placeholder, autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  suggerimenti: string[];
  placeholder?: string;
  autoFocus?: boolean;
}) => {
  const [aperto, setAperto] = useState(false);
  const proposte = useMemo(() => {
    const q = normalizza(value);
    return suggerimenti.filter((s) => normalizza(s) !== q && (!q || normalizza(s).includes(q))).slice(0, 8);
  }, [value, suggerimenti]);

  return (
    <div className="relative">
      <Input
        value={value}
        onChange={(e) => { onChange(e.target.value); setAperto(true); }}
        onFocus={() => setAperto(true)}
        onBlur={() => setTimeout(() => setAperto(false), 150)}
        onKeyDown={(e) => { if (e.key === "Escape") setAperto(false); }}
        placeholder={placeholder}
        autoFocus={autoFocus}
        autoComplete="off"
      />
      {aperto && proposte.length > 0 && (
        <div className="absolute z-50 left-0 right-0 mt-1 rounded-sm border-2 border-ink/15 bg-background shadow-lg py-1 max-h-56 overflow-y-auto">
          <div className="px-2.5 pb-1 text-[10px] uppercase tracking-wider text-muted-foreground">Già usati</div>
          {proposte.map((s) => (
            <button
              key={s}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => { onChange(s); setAperto(false); }}
              className="block w-full text-left px-2.5 py-1.5 text-sm hover:bg-muted"
            >
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
