import { useEffect, useMemo, useState } from "react";
import { Loader2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import { aggiornaVariantiInBlocco, impostaRepartiArticolo } from "@/lib/gestionale/api";
import { pianoMassivo, type ModoReparti } from "@/lib/gestionale/listino-reparti";
import { REPARTI, REPARTO_LABEL, type Articolo, type Reparto, type Variante } from "@/lib/gestionale/types";

const MODI: { valore: ModoReparti; nome: string }[] = [
  { valore: "lascia", nome: "Non toccare i reparti" },
  { valore: "aggiungi", nome: "Aggiungi questi reparti" },
  { valore: "togli", nome: "Togli questi reparti" },
  { valore: "imposta", nome: "Metti esattamente questi (sostituisce quelli che hanno)" },
];
const UM_NOME: Record<string, string> = { m: "al metro", m2: "al m²", pz: "al pezzo" };
const numero = (t: string) => { const n = Number(t.replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : null; };
const CAMPO_NOME: Record<string, string> = { altezza_cm: "altezza", spessore_mm: "spessore", prezzo_um: "prezzo di vendita", costo_um: "costo d'acquisto" };

/**
 * Magazzino › Articoli: le stesse modifiche che si fanno su un articolo (reparti, valori di «Tutte le varianti»)
 * su tutti gli articoli spuntati insieme. Prima si prepara, poi una seconda schermata dice che cosa cambia e chiede conferma.
 */
export const ModificaMassivaDialog = ({ articoli, varianti, open, onClose, onSaved }: {
  articoli: Articolo[]; varianti: Variante[]; open: boolean; onClose: () => void; onSaved: () => void;
}) => {
  const [modo, setModo] = useState<ModoReparti>("lascia");
  const [reparti, setReparti] = useState<Reparto[]>([]);
  const [altezza, setAltezza] = useState("");
  const [spessore, setSpessore] = useState("");
  const [prezzo, setPrezzo] = useState("");
  const [costo, setCosto] = useState("");
  const [soloVuoti, setSoloVuoti] = useState(true);
  const [passo, setPasso] = useState<"prepara" | "conferma">("prepara");
  const [lavoro, setLavoro] = useState<string | null>(null);
  useEffect(() => { if (open) { setModo("lascia"); setReparti([]); setAltezza(""); setSpessore(""); setPrezzo(""); setCosto(""); setSoloVuoti(true); setPasso("prepara"); setLavoro(null); } }, [open]);

  const campi = useMemo(() => ({ altezza_cm: numero(altezza), spessore_mm: numero(spessore), prezzo_um: numero(prezzo), costo_um: numero(costo) }), [altezza, spessore, prezzo, costo]);
  const piano = useMemo(() => pianoMassivo(articoli, varianti, { modoReparti: modo, reparti, campi, soloVuoti }), [articoli, varianti, modo, reparti, campi, soloVuoti]);
  const unita = useMemo(() => [...new Set(articoli.map((a) => a.um))], [articoli]);
  const toccaPrezzi = campi.prezzo_um != null || campi.costo_um != null;
  const niente = piano.reparti.length === 0 && piano.varianti.length === 0;
  const campiScelti = (Object.keys(campi) as (keyof typeof campi)[]).filter((k) => campi[k] != null);
  const serveReparto = modo !== "lascia" && modo !== "imposta" && reparti.length === 0;

  const applica = async () => {
    try {
      let fatti = 0;
      for (const r of piano.reparti) {
        setLavoro(`Reparti… ${++fatti} di ${piano.reparti.length}`);
        await impostaRepartiArticolo(r.id, r.dopo);
      }
      // le varianti con lo stesso identico cambiamento si scrivono insieme
      const gruppi = new Map<string, string[]>();
      for (const v of piano.varianti) { const k = JSON.stringify(v.patch); gruppi.set(k, [...(gruppi.get(k) ?? []), v.id]); }
      let scritte = 0;
      for (const [k, ids] of gruppi) {
        setLavoro(`Varianti… ${scritte} di ${piano.varianti.length}`);
        await aggiornaVariantiInBlocco(ids, JSON.parse(k));
        scritte += ids.length;
      }
      toast({ title: "Modifica fatta", description: [piano.reparti.length > 0 ? `reparti di ${piano.reparti.length} articoli` : "", piano.varianti.length > 0 ? `${piano.varianti.length} varianti` : ""].filter(Boolean).join(", ") + "." });
      onSaved(); onClose();
    } catch (e) {
      toast({ title: "Modifica interrotta", description: `${e instanceof Error ? e.message : String(e)} — una parte può essere già stata scritta: riapri la finestra per vedere che cosa resta da cambiare.`, variant: "destructive" });
      onSaved(); setLavoro(null); setPasso("prepara");
    }
  };

  if (!open) return null;
  return (
    <Dialog open onOpenChange={(a) => { if (!a && !lavoro) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{passo === "prepara" ? `Modifica in massa: ${articoli.length} articoli` : "Conferma la modifica"}</DialogTitle></DialogHeader>

        {passo === "prepara" ? (
          <div className="space-y-5">
            <fieldset className="space-y-2">
              <legend className="font-semibold">Reparti</legend>
              <div role="radiogroup" aria-label="Che cosa fare dei reparti" className="space-y-1">
                {MODI.map((m) => (
                  <label key={m.valore} className="flex items-center gap-2 text-sm">
                    <input type="radio" name="modo-reparti" checked={modo === m.valore} onChange={() => setModo(m.valore)} /> {m.nome}
                  </label>
                ))}
              </div>
              {modo !== "lascia" && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 pl-6">
                  {REPARTI.map((r) => (
                    <label key={r} className="flex items-center gap-1.5 text-sm">
                      <input type="checkbox" checked={reparti.includes(r)} onChange={(e) => setReparti((p) => (e.target.checked ? [...p, r] : p.filter((x) => x !== r)))} /> {REPARTO_LABEL[r]}
                    </label>
                  ))}
                </div>
              )}
              {modo === "imposta" && reparti.length === 0 && <p className="text-xs text-amber-800 pl-6">Senza nessun reparto scelto, gli articoli restano a listino ma nessun reparto li vede.</p>}
            </fieldset>

            <fieldset className="space-y-2">
              <legend className="font-semibold">Varianti degli articoli spuntati</legend>
              <p className="text-sm text-muted-foreground">Riempi solo i campi che vuoi mettere su tutte: quelli vuoti restano come sono.</p>
              <div className="grid grid-cols-2 gap-3">
                <div><Label>Altezza pezza (cm)</Label><Input inputMode="decimal" value={altezza} onChange={(e) => setAltezza(e.target.value)} /></div>
                <div><Label>Spessore (mm)</Label><Input inputMode="decimal" value={spessore} onChange={(e) => setSpessore(e.target.value)} /></div>
                <div><Label>Prezzo di vendita ({unita.length === 1 ? UM_NOME[unita[0]] ?? unita[0] : "per unità"})</Label><Input inputMode="decimal" value={prezzo} onChange={(e) => setPrezzo(e.target.value)} /></div>
                <div><Label>Costo d'acquisto</Label><Input inputMode="decimal" value={costo} onChange={(e) => setCosto(e.target.value)} /></div>
              </div>
              {toccaPrezzi && unita.length > 1 && (
                <p className="text-sm border-2 border-amber-600 bg-amber-50 text-amber-900 rounded-sm px-3 py-2"><TriangleAlert className="w-4 h-4 inline mr-1" /> Gli articoli spuntati si vendono in unità diverse ({unita.map((u) => UM_NOME[u] ?? u).join(", ")}): lo stesso prezzo varrebbe una volta al metro e una volta al pezzo.</p>
              )}
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={soloVuoti} onChange={(e) => setSoloVuoti(e.target.checked)} /> Riempi solo dove manca il valore (non sovrascrive quelli già messi)
              </label>
            </fieldset>

            <p className="text-sm font-medium" aria-live="polite">
              {niente ? "Così non cambierebbe niente." : [piano.reparti.length > 0 ? `Cambierebbero i reparti di ${piano.reparti.length} articoli` : "", piano.varianti.length > 0 ? `${piano.varianti.length} varianti in ${piano.articoliConVarianti} articoli` : ""].filter(Boolean).join(" e ") + "."}
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={onClose}>Annulla</Button>
              <Button disabled={niente || serveReparto} onClick={() => setPasso("conferma")}>Avanti: controlla e conferma</Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="border-2 border-amber-600 bg-amber-50 text-amber-950 rounded-sm px-3 py-2 text-sm space-y-1">
              <p className="font-semibold"><TriangleAlert className="w-4 h-4 inline mr-1" /> Stai per modificare:</p>
              <ul className="list-disc pl-5">
                {piano.reparti.length > 0 && <li>i reparti di <b>{piano.reparti.length}</b> articoli ({MODI.find((m) => m.valore === modo)?.nome.toLowerCase()}{reparti.length > 0 ? `: ${REPARTI.filter((r) => reparti.includes(r)).map((r) => REPARTO_LABEL[r]).join(", ")}` : ""})</li>}
                {piano.varianti.length > 0 && <li><b>{piano.varianti.length}</b> varianti in {piano.articoliConVarianti} articoli: {campiScelti.map((k) => `${CAMPO_NOME[k]} ${String(campi[k]).replace(".", ",")}`).join(", ")} — {soloVuoti ? "solo dove oggi manca il valore" : "SOVRASCRIVENDO i valori che ci sono"}</li>}
              </ul>
              <p>Non c'è un «annulla»: per tornare indietro bisogna rimettere i valori a mano.</p>
            </div>
            {piano.reparti.length > 0 && (
              <div className="text-sm">
                <p className="font-semibold mb-1">Reparti, prima → dopo{piano.reparti.length > 12 ? ` (i primi 12 di ${piano.reparti.length})` : ""}</p>
                <ul className="space-y-0.5 max-h-40 overflow-y-auto border border-ink/20 rounded-sm p-2">
                  {piano.reparti.slice(0, 12).map((r) => <li key={r.id}><span className="font-medium">{r.nome}</span>: {r.prima.map((x) => REPARTO_LABEL[x]).join(", ") || "nessuno"} → {r.dopo.map((x) => REPARTO_LABEL[x]).join(", ") || "nessuno"}</li>)}
                </ul>
              </div>
            )}
            {piano.varianti.length > 0 && (
              <div className="text-sm">
                <p className="font-semibold mb-1">Varianti{piano.varianti.length > 12 ? ` (le prime 12 di ${piano.varianti.length})` : ""}</p>
                <ul className="space-y-0.5 max-h-40 overflow-y-auto border border-ink/20 rounded-sm p-2">
                  {piano.varianti.slice(0, 12).map((v) => <li key={v.id}><span className="font-mono">{v.codice}</span>: {(Object.keys(v.patch) as (keyof typeof v.patch)[]).map((k) => `${CAMPO_NOME[k]} → ${String(v.patch[k]).replace(".", ",")}`).join(", ")}</li>)}
                </ul>
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" disabled={lavoro !== null} onClick={() => setPasso("prepara")}>Indietro</Button>
              <Button variant="outline" disabled={lavoro !== null} onClick={onClose}>Annulla</Button>
              <Button data-f10 disabled={lavoro !== null} onClick={applica}>{lavoro ? <><Loader2 className="w-4 h-4 mr-1 animate-spin" /> {lavoro}</> : "Sì, modifica"}</Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
