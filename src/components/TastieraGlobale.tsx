import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { rendiRaggiungibili, tastoGlobale, TASTI_GUIDA } from "@/lib/tastiera-globale";

/**
 * La tastiera su tutte le pagine (il Gestionale ha la sua): frecce, Invio, Alt+numero, Alt+H, F1.
 * Sta una volta sola in App. Le regole sono in `lib/tastiera-globale.ts`.
 */
export function TastieraGlobale() {
  const naviga = useNavigate();
  const [guida, setGuida] = useState(false);

  useEffect(() => {
    // in fase di risalita: prima decide la pagina, e quello che ha già usato non si tocca
    const tasto = (e: KeyboardEvent) => {
      if (e.key === "Escape" && guida) { setGuida(false); return; }
      const esito = tastoGlobale(e);
      if (esito === "guida") setGuida((g) => !g);
      else if (esito === "hub") naviga("/hub");
    };
    document.addEventListener("keydown", tasto);
    return () => document.removeEventListener("keydown", tasto);
  }, [naviga, guida]);

  useEffect(() => {
    // i riquadri che si possono solo cliccare diventano raggiungibili col Tab, anche quelli che compaiono dopo
    let attesa: ReturnType<typeof setTimeout> | null = null;
    const sistema = () => { attesa = null; if (!document.querySelector("[data-gestionale]")) rendiRaggiungibili(); };
    const osservatore = new MutationObserver(() => { if (attesa === null) attesa = setTimeout(sistema, 250); });
    osservatore.observe(document.body, { childList: true, subtree: true });
    sistema();
    return () => { osservatore.disconnect(); if (attesa !== null) clearTimeout(attesa); };
  }, []);

  if (!guida) return null;
  return (
    <div role="dialog" aria-label="Tasti" className="fixed bottom-4 right-4 z-[100] w-[min(26rem,calc(100vw-2rem))] rounded-sm border-2 border-ink bg-paper p-4 shadow-xl text-sm">
      <p className="font-display text-base font-semibold mb-2">Lavorare senza mouse</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
        {TASTI_GUIDA.map(([tasto, cosa]) => (
          <div key={tasto} className="contents">
            <dt><kbd className="font-mono text-xs border border-ink/40 rounded-sm px-1.5 py-0.5 whitespace-nowrap">{tasto}</kbd></dt>
            <dd className="text-muted-foreground">{cosa}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-muted-foreground">Nel Gestionale i tasti sono quelli della striscia in basso.</p>
    </div>
  );
}
