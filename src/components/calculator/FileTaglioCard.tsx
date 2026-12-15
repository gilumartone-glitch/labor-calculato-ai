import { X } from "lucide-react";
import { tracciatoSvg, type FileTaglio } from "@/lib/taglio-sim";

type Dati = Pick<FileTaglio, "nome" | "pezzi" | "larghezzaMm" | "altezzaMm" | "linee">;
const it = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 1 });

/**
 * Un file di taglio: il disegno in piccolo, il nome e quanti pezzi. Con `onPezzi` il numero si
 * cambia, con `onTogli` compare la crocetta: senza, si consulta soltanto (documenti del Gestionale).
 */
export const FileTaglioCard = ({ file, onPezzi, onTogli }: { file: Dati; onPezzi?: (n: number) => void; onTogli?: () => void }) => {
  const w = Math.max(file.larghezzaMm, 1), h = Math.max(file.altezzaMm, 1);
  return (
    <div className="relative border border-ink/20 rounded-sm bg-paper w-[150px] text-[11px]">
      {onTogli && (
        <button type="button" onClick={onTogli} title="Togli il file dal pezzo" className="absolute top-0.5 right-0.5 p-0.5 text-muted-foreground hover:text-destructive">
          <X className="w-3 h-3" />
        </button>
      )}
      <div className="h-[88px] p-2 grid place-items-center border-b border-ink/10">
        <svg viewBox={`${-w * 0.02} ${-h * 0.02} ${w * 1.04} ${h * 1.04}`} className="w-full h-full">
          <path d={tracciatoSvg(file.linee)} fill="none" stroke="currentColor" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
      <div className="p-1.5 space-y-0.5">
        <div className="flex items-center gap-1 font-semibold">
          {onPezzi ? (
            <input
              type="number" min={1} value={file.pezzi}
              onChange={(e) => onPezzi(Math.max(1, Math.floor(Number(e.target.value)) || 1))}
              className="w-12 h-6 border border-ink/30 rounded-sm px-1 bg-background"
            />
          ) : <span>{file.pezzi}</span>}
          <span>{file.pezzi === 1 ? "pezzo" : "pezzi"}</span>
        </div>
        <div className="text-muted-foreground">{it(file.larghezzaMm)} × {it(file.altezzaMm)} mm</div>
        <div className="truncate text-muted-foreground" title={file.nome}>{file.nome}</div>
      </div>
    </div>
  );
};
