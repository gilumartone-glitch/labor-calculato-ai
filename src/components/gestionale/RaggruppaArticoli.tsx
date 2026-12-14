import { useEffect, useMemo, useState } from "react";
import { Loader2, Layers, RefreshCw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { elencoArticoli, elencoVarianti, archiviaArticolo } from "@/lib/gestionale/api";
import {
  attributiDi, descriviAttributi, pianoUnione, proponiGruppi, riassuntoUnione,
  type GruppoProposto,
} from "@/lib/gestionale/raggruppa-articoli";
import type { Articolo, Variante } from "@/lib/gestionale/types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

/**
 * Raggruppa i prodotti dello stesso tipo sotto un articolo solo.
 *
 * Nel Gestionale il prodotto è l'articolo, e le sue versioni sono le varianti, che si distinguono
 * per colore, altezza (rotolo) o misure (lastra), peso g/m², spessore e ignifugo o no.
 * L'importazione da Mexal ha creato un articolo per ogni codice: qui si rimettono insieme.
 *
 * Le varianti non si toccano nel contenuto: cambiano articolo, e portano con sé giacenze e
 * movimenti. Gli articoli rimasti vuoti si archiviano, non si cancellano.
 */
export const RaggruppaArticoli = () => {
  const [articoli, setArticoli] = useState<Articolo[]>([]);
  const [varianti, setVarianti] = useState<Variante[]>([]);
  const [stato, setStato] = useState<"carico" | "pronto" | "errore">("carico");
  const [cerca, setCerca] = useState("");
  const [aperto, setAperto] = useState<string | null>(null);
  const [destinazione, setDestinazione] = useState<string>("");
  const [occupato, setOccupato] = useState(false);

  const carica = () => {
    setStato("carico");
    Promise.all([elencoArticoli(), elencoVarianti()])
      .then(([a, v]) => { setArticoli(a); setVarianti(v); setStato("pronto"); })
      .catch(() => setStato("errore"));
  };
  useEffect(carica, []);

  const gruppi = useMemo(() => proponiGruppi(articoli, varianti), [articoli, varianti]);
  const q = cerca.trim().toLowerCase();
  const mostrati = q ? gruppi.filter((g) => g.nome.toLowerCase().includes(q) || g.articoli.some((a) => a.codice.toLowerCase().includes(q))) : gruppi;

  const gruppoAperto = gruppi.find((g) => g.radice === aperto) ?? null;
  const perId = new Map(articoli.map((a) => [a.id, a]));
  const daUnire = gruppoAperto ? gruppoAperto.articoli.map((a) => perId.get(a.id)).filter((a): a is Articolo => !!a) : [];
  const piano = gruppoAperto && destinazione ? pianoUnione(destinazione, daUnire, varianti) : null;

  const apri = (g: GruppoProposto) => {
    setAperto(g.radice);
    // di partenza, l'articolo con più varianti: è quello che si porta dietro meno lavoro
    const migliore = [...g.articoli].sort((x, y) => y.varianti - x.varianti)[0];
    setDestinazione(migliore?.id ?? "");
  };

  const unisci = async () => {
    if (!piano || !destinazione) return;
    setOccupato(true);
    let spostate = 0;
    const falliti: string[] = [];
    for (const v of piano.daSpostare) {
      const res = await db.from("gest_varianti").update({ articolo_id: destinazione, codice: v.codiceNuovo }).eq("id", v.varianteId);
      if (res.error) falliti.push(v.codice); else spostate += 1;
    }
    // solo gli articoli davvero svuotati: se una variante non si è spostata, l'articolo resta
    for (const a of piano.daArchiviare) {
      const restano = piano.daSpostare.some((v) => v.daArticolo === a.id && falliti.includes(v.codice));
      if (restano) continue;
      try { await archiviaArticolo(a.id); } catch { falliti.push(a.codice); }
    }
    toast({
      title: `${spostate} varianti sotto un articolo solo`,
      description: falliti.length ? `Non sono riuscito con: ${falliti.join(", ")}.` : "Gli articoli rimasti vuoti sono stati archiviati.",
      variant: falliti.length ? "destructive" : undefined,
    });
    setAperto(null);
    setOccupato(false);
    carica();
  };

  if (stato === "carico") return <div className="p-6 grid place-items-center text-muted-foreground"><Loader2 className="w-5 h-5 animate-spin" /></div>;
  if (stato === "errore") return <p className="text-sm text-destructive">Non riesco a leggere il listino. <button className="underline" onClick={carica}>Riprova</button></p>;

  return (
    <section className="space-y-3 max-w-5xl">
      <div>
        <h3 className="font-display text-lg font-semibold flex items-center gap-2"><Layers className="w-4 h-4" /> Raggruppa i prodotti dello stesso tipo</h3>
        <p className="text-sm text-muted-foreground">
          Un prodotto è un articolo con le sue varianti, e le varianti si distinguono per cinque cose:
          colore, altezza se è un rotolo o misure se è una lastra, peso in g/m², spessore, ignifugo o no.
          L'importazione da Mexal ha creato un articolo per ogni codice: qui si rimettono insieme quelli
          che sono lo stesso prodotto. Le varianti conservano giacenze e movimenti; gli articoli che
          restano vuoti vengono archiviati, non cancellati.
        </p>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <p className="text-sm font-medium">{gruppi.length} gruppi proposti</p>
        <Button size="sm" variant="ghost" onClick={carica}><RefreshCw className="w-3.5 h-3.5 mr-1" /> Rileggi</Button>
      </div>

      <div className="relative max-w-md">
        <Search className="w-4 h-4 absolute left-2 top-2.5 text-muted-foreground" />
        <Input value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder="Cerca per nome o codice…" className="h-9 pl-8 text-[13px]" />
      </div>

      {gruppi.length === 0 && <p className="text-sm text-muted-foreground">Nessun gruppo: non ci sono articoli con lo stesso nome a meno delle misure.</p>}

      <div className="space-y-2">
        {mostrati.slice(0, 60).map((g) => (
          <div key={g.radice} className="border rounded-md">
            <button className="w-full text-left p-2 hover:bg-muted/40 flex items-center gap-2" onClick={() => (aperto === g.radice ? setAperto(null) : apri(g))}>
              <span className="text-[13px] font-medium flex-1">{g.nome}</span>
              <span className="text-[11px] text-muted-foreground">{g.articoli.length} articoli · {g.articoli.reduce((s, a) => s + a.varianti, 0)} varianti</span>
            </button>

            {aperto === g.radice && (
              <div className="border-t p-3 space-y-3">
                <div>
                  <p className="text-[11px] uppercase tracking-wider font-mono text-muted-foreground mb-1">Quale articolo resta</p>
                  <div className="space-y-1">
                    {g.articoli.map((a) => (
                      <label key={a.id} className="flex items-center gap-2 text-[12px] cursor-pointer">
                        <input type="radio" checked={destinazione === a.id} onChange={() => setDestinazione(a.id)} />
                        <span className="font-mono text-[10px] text-muted-foreground w-24 shrink-0">{a.codice}</span>
                        <span className="flex-1 truncate">{a.nome}</span>
                        <span className="text-muted-foreground">{a.varianti} var.</span>
                      </label>
                    ))}
                  </div>
                </div>

                {piano && (
                  <>
                    <div>
                      <p className="text-[11px] uppercase tracking-wider font-mono text-muted-foreground mb-1">Come resterebbero le varianti</p>
                      <div className="max-h-[30vh] overflow-auto border rounded-md divide-y text-[12px]">
                        {varianti.filter((v) => !v.archiviato_il && v.articolo_id === destinazione).map((v) => (
                          <div key={v.id} className="flex gap-2 p-1.5">
                            <span className="font-mono text-[10px] text-muted-foreground w-20 shrink-0">{v.codice}</span>
                            <span className="flex-1">{descriviAttributi(attributiDi(v))}</span>
                            <span className="text-muted-foreground text-[11px]">già qui</span>
                          </div>
                        ))}
                        {piano.daSpostare.map((v) => (
                          <div key={v.varianteId} className="flex gap-2 p-1.5">
                            <span className="font-mono text-[10px] text-muted-foreground w-20 shrink-0">
                              {v.codiceNuovo}{v.codiceNuovo !== v.codice ? <span className="text-amber-700"> ←{v.codice}</span> : null}
                            </span>
                            <span className="flex-1">{v.descrizione}</span>
                            <span className="text-muted-foreground text-[11px]">si sposta</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {piano.doppioni.length > 0 && (
                      <p className="text-[12px] text-amber-700">
                        {piano.doppioni.length} varianti non si distinguono da un'altra del gruppo: dopo l'unione vanno
                        distinte riempiendo colore, altezza o misure, peso, spessore o ignifugo. Si uniscono lo stesso.
                      </p>
                    )}

                    <div className="flex items-center gap-3 flex-wrap">
                      <Button size="sm" disabled={occupato || piano.daSpostare.length === 0} onClick={unisci}>
                        {occupato ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Layers className="w-3.5 h-3.5 mr-1" />}
                        Unisci sotto «{perId.get(destinazione)?.nome ?? "?"}»
                      </Button>
                      <span className="text-[12px] text-muted-foreground">{riassuntoUnione(piano)}</span>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        ))}
        {mostrati.length > 60 && <p className="text-[11px] text-muted-foreground">Mostro i primi 60 di {mostrati.length}: restringi la ricerca.</p>}
      </div>
    </section>
  );
};
