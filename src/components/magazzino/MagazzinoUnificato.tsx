import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, RefreshCw, Search, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { elencoArticoli, elencoVarianti } from "@/lib/gestionale/api";
import { tuttiIMovimenti } from "@/lib/gestionale/inventario";
import {
  cercaVociMagazzino, perReparto, riepilogo, uniscoMagazzino,
  type GiacenzaOfficina, type VoceMagazzino,
} from "@/lib/gestionale/magazzino-unico";
import type { Articolo, Variante } from "@/lib/gestionale/types";

/**
 * Il magazzino in un elenco solo: quello portato da Mexal (articoli e varianti del Gestionale,
 * con la giacenza che viene dai movimenti) insieme a quello che c'era già in officina.
 * Dove le due parti sono collegate fanno una riga sola. Diviso per reparto, tutti i reparti.
 *
 * Qui non si scrive niente: è la fotografia. Carico e scarico restano dove sono.
 */
export const MagazzinoUnificato = () => {
  const [articoli, setArticoli] = useState<Articolo[]>([]);
  const [varianti, setVarianti] = useState<Variante[]>([]);
  const [giacenze, setGiacenze] = useState<Map<string, number>>(new Map());
  const [officina, setOfficina] = useState<GiacenzaOfficina[]>([]);
  const [stato, setStato] = useState<"carico" | "pronto" | "errore">("carico");
  const [reparto, setReparto] = useState<string>("tutti");
  const [cerca, setCerca] = useState("");

  const carica = () => {
    setStato("carico");
    Promise.all([
      elencoArticoli(),
      elencoVarianti(),
      tuttiIMovimenti(),
      supabase.from("inventory_items").select("id, code, nome, um, reparto, material_name, material_color, qty_intera, qty_sfrido, posizione, soglia_minima"),
    ])
      .then(([a, v, movimenti, inv]) => {
        if (inv.error) throw new Error(inv.error.message);
        const somma = new Map<string, number>();
        for (const m of movimenti) somma.set(m.variante_id, (somma.get(m.variante_id) ?? 0) + m.quantita);
        setArticoli(a);
        setVarianti(v);
        setGiacenze(somma);
        setOfficina((inv.data ?? []) as GiacenzaOfficina[]);
        setStato("pronto");
      })
      .catch(() => setStato("errore"));
  };
  useEffect(carica, []);

  const voci = useMemo(() => uniscoMagazzino(articoli, varianti, giacenze, officina), [articoli, varianti, giacenze, officina]);
  const gruppi = useMemo(() => perReparto(voci), [voci]);
  const delReparto = reparto === "tutti" ? voci : (gruppi.find((g) => g.chiave === reparto)?.voci ?? []);
  const mostrate = cercaVociMagazzino(delReparto, cerca);
  const r = riepilogo(voci);

  const numero = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 3 });
  const euro = (n: number | null) => (n == null ? "—" : `€ ${n.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

  const ORIGINE: Record<VoceMagazzino["origine"], { testo: string; classe: string }> = {
    collegata: { testo: "collegata", classe: "text-muted-foreground" },
    gestionale: { testo: "solo Gestionale", classe: "text-amber-700" },
    officina: { testo: "solo officina", classe: "text-amber-700" },
  };

  if (stato === "carico") return <div className="p-10 grid place-items-center text-muted-foreground"><Loader2 className="w-5 h-5 animate-spin" /></div>;
  if (stato === "errore") {
    return <p className="text-sm text-destructive p-4">Non riesco a leggere il magazzino. <button className="underline" onClick={carica}>Riprova</button></p>;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
        <span><b>{r.voci}</b> voci</span>
        <span className="text-muted-foreground">{r.collegate} collegate · {r.soloGestionale} solo Gestionale · {r.soloOfficina} solo officina</span>
        <span>Valore <b>{euro(r.valore)}</b></span>
        {r.senzaCosto > 0 && <span className="text-muted-foreground">({r.senzaCosto} senza costo)</span>}
        <Button size="sm" variant="ghost" onClick={carica}><RefreshCw className="w-3.5 h-3.5 mr-1" /> Rileggi</Button>
      </div>

      {(r.soloGestionale > 0 || r.soloOfficina > 0) && (
        <p className="text-xs text-amber-700 flex items-start gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <span>
            {r.soloGestionale + r.soloOfficina} voci non sono ancora collegate fra i due magazzini, quindi possono essere la stessa cosa contata due volte.
            Si abbinano da <Link to="/gestionale?tab=imp-magazzino" className="underline">Gestionale › Impostazioni › Magazzino unico</Link>.
          </span>
        </p>
      )}

      <div className="flex gap-1 border-b-2 border-ink/15 overflow-x-auto">
        <button
          onClick={() => setReparto("tutti")}
          className={`px-4 py-2 text-xs uppercase tracking-wider font-bold border-b-2 -mb-[2px] whitespace-nowrap ${reparto === "tutti" ? "border-primary text-primary" : "border-transparent text-ink/50 hover:text-ink"}`}
        >
          Tutti <span className="opacity-60">{voci.length}</span>
        </button>
        {gruppi.map((g) => (
          <button
            key={g.chiave}
            onClick={() => setReparto(g.chiave)}
            className={`px-4 py-2 text-xs uppercase tracking-wider font-bold border-b-2 -mb-[2px] whitespace-nowrap ${reparto === g.chiave ? "border-primary text-primary" : "border-transparent text-ink/50 hover:text-ink"} ${g.voci.length === 0 ? "opacity-40" : ""}`}
          >
            {g.nome} <span className="opacity-60">{g.voci.length}</span>
          </button>
        ))}
      </div>

      <div className="relative max-w-md">
        <Search className="w-4 h-4 absolute left-2 top-2.5 text-muted-foreground" />
        <Input value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder="Cerca per nome, codice o posizione…" className="h-9 pl-8 text-[13px]" />
      </div>

      <div className="border rounded-md overflow-auto max-h-[65vh]">
        <table className="w-full text-[12px]">
          <thead className="sticky top-0 bg-muted/80 backdrop-blur">
            <tr className="text-left">
              <th className="px-2 py-1.5 font-mono text-[10px] uppercase tracking-wider">Codice</th>
              <th className="px-2 py-1.5 font-mono text-[10px] uppercase tracking-wider">Articolo</th>
              <th className="px-2 py-1.5 font-mono text-[10px] uppercase tracking-wider text-right">Giacenza</th>
              <th className="px-2 py-1.5 font-mono text-[10px] uppercase tracking-wider text-right">Sfrido</th>
              <th className="px-2 py-1.5 font-mono text-[10px] uppercase tracking-wider">Posizione</th>
              <th className="px-2 py-1.5 font-mono text-[10px] uppercase tracking-wider text-right">Valore</th>
              <th className="px-2 py-1.5 font-mono text-[10px] uppercase tracking-wider">Stato</th>
            </tr>
          </thead>
          <tbody>
            {mostrate.slice(0, 500).map((v) => {
              const sottoSoglia = v.sogliaMinima != null && v.giacenza < v.sogliaMinima;
              return (
                <tr key={v.id} className="border-t hover:bg-muted/30">
                  <td className="px-2 py-1 font-mono text-[10px] text-muted-foreground whitespace-nowrap">{v.codice}</td>
                  <td className="px-2 py-1">
                    {v.nome}
                    {v.reparti.length > 0 && <span className="text-muted-foreground"> · {v.reparti.join(", ")}</span>}
                  </td>
                  <td className={`px-2 py-1 text-right tabular-nums ${v.giacenza < 0 ? "text-destructive font-medium" : sottoSoglia ? "text-amber-700" : ""}`}>
                    {numero(v.giacenza)} {v.um}
                  </td>
                  <td className="px-2 py-1 text-right tabular-nums text-muted-foreground">{v.sfrido ? numero(v.sfrido) : "—"}</td>
                  <td className="px-2 py-1 text-muted-foreground">{v.posizione ?? "—"}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{euro(v.valore)}</td>
                  <td className={`px-2 py-1 text-[11px] ${ORIGINE[v.origine].classe}`}>{ORIGINE[v.origine].testo}</td>
                </tr>
              );
            })}
            {mostrate.length === 0 && (
              <tr><td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">Niente in questo reparto.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {mostrate.length > 500 && <p className="text-[11px] text-muted-foreground">Mostro le prime 500 di {mostrate.length}: restringi la ricerca.</p>}
    </div>
  );
};
