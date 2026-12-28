import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import { creaArticolo, creaVariante } from "@/lib/gestionale/api";
import { attributiPer, codiceArticolo, codiceVariante, piatto, pulisciValori, trovaArticolo, trovaVariante, type Attributo, type CombinazioneBase } from "@/lib/gestionale/attributi";
import { CATEGORIA_LABEL, REPARTI, REPARTO_LABEL, descriviVariante, numeroOppureNull, type Articolo, type Categoria, type Reparto, type UnitaMisura, type Variante } from "@/lib/gestionale/types";

const UM_DEFAULT: Record<Categoria, UnitaMisura> = { tessuto: "m", pannello: "pz", altro: "pz" };
const UM_NOME: Record<string, string> = { m: "metro", m2: "m²", pz: "pezzo" };
const BASE_VUOTA = { colore: "", ignifugo: false, classe: "", certificato: "", altezza: "", peso: "", spessore: "", finitura: "", formatoL: "", formatoH: "", costo: "", prezzo: "" };
const selectCls = "h-10 w-full rounded-sm border border-input bg-background px-3 text-sm";

/**
 * Magazzino: si inserisce un prodotto con i suoi attributi. Se il nome è nuovo nasce l'articolo; se c'è già,
 * quello che si inserisce è una sua variante — nuova se gli attributi sono diversi, quella di prima se sono gli stessi.
 * Con `articoloFisso` il nome è bloccato («+ Variante» sulla scheda di un articolo).
 */
export const NuovoProdottoDialog = ({ open, articoloFisso, articoli, varianti, attributi, onClose, onSaved }: {
  open: boolean; articoloFisso: Articolo | null; articoli: Articolo[]; varianti: Variante[]; attributi: Attributo[];
  onClose: () => void; onSaved: () => void | Promise<void>;
}) => {
  const [nome, setNome] = useState("");
  const [categoria, setCategoria] = useState<Categoria>("tessuto");
  const [um, setUm] = useState<UnitaMisura>("m");
  const [reparti, setReparti] = useState<Reparto[]>([]);
  const [f, setF] = useState(BASE_VUOTA);
  const [extra, setExtra] = useState<Record<string, string | boolean>>({});
  const [proposteAperte, setProposteAperte] = useState(false);
  const [attiva, setAttiva] = useState(0);
  const [saving, setSaving] = useState(false);
  /** le varianti create in questa finestra, finché l'elenco della pagina non si ricarica */
  const [appena, setAppena] = useState<Variante[]>([]);
  const [articoloAppena, setArticoloAppena] = useState<Articolo | null>(null);
  const primoCampo = useRef<HTMLInputElement>(null);
  const set = (k: keyof typeof BASE_VUOTA, v: string | boolean) => setF((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    if (!open) return;
    setNome(articoloFisso?.nome ?? ""); setCategoria("tessuto"); setUm("m"); setReparti([]); setF(BASE_VUOTA); setExtra({}); setAppena([]); setArticoloAppena(null); setProposteAperte(false);
  }, [open, articoloFisso]);

  const tutteLeVarianti = useMemo(() => [...varianti, ...appena.filter((x) => !varianti.some((v) => v.id === x.id))], [varianti, appena]);
  const tuttiGliArticoli = useMemo(() => (articoloAppena && !articoli.some((a) => a.id === articoloAppena.id) ? [...articoli, articoloAppena] : articoli), [articoli, articoloAppena]);
  const articolo = articoloFisso ?? trovaArticolo(tuttiGliArticoli, nome);
  const cat = articolo?.categoria ?? categoria;
  const unita = articolo?.um ?? um;
  const tessuto = cat === "tessuto"; const pannello = cat === "pannello";
  const miei = useMemo(() => attributiPer(attributi, cat), [attributi, cat]);
  const sue = articolo ? tutteLeVarianti.filter((v) => v.articolo_id === articolo.id && !v.archiviato_il) : [];

  const base: CombinazioneBase = {
    colore: f.colore.replace(/\s+/g, " ").trim() || null, ignifugo: f.ignifugo,
    altezza_cm: tessuto ? numeroOppureNull(f.altezza) : null, peso_gm2: tessuto ? numeroOppureNull(f.peso) : null,
    spessore_mm: pannello ? numeroOppureNull(f.spessore) : null, finitura: pannello ? f.finitura.trim() || null : null,
    formato_larghezza_mm: pannello ? numeroOppureNull(f.formatoL) : null, formato_altezza_mm: pannello ? numeroOppureNull(f.formatoH) : null,
  };
  const valoriExtra = pulisciValori(extra, miei);
  const giaPresente = articolo ? trovaVariante(tutteLeVarianti, articolo.id, base, valoriExtra) : null;

  const proposte = useMemo(() => {
    const n = piatto(nome);
    if (articoloFisso || n.length < 2) return [];
    return tuttiGliArticoli.filter((a) => !a.archiviato_il && piatto(a.nome).includes(n) && piatto(a.nome) !== n).slice(0, 8);
  }, [nome, tuttiGliArticoli, articoloFisso]);
  const elencoAperto = proposteAperte && proposte.length > 0;

  const salva = async (ancora: boolean) => {
    if (!nome.trim()) { toast({ title: "Manca il nome del prodotto", variant: "destructive" }); return; }
    if (giaPresente) { toast({ title: "Questa variante c'è già", description: `${giaPresente.codice} — ${descriviVariante(giaPresente) || "senza attributi"}. Cambia almeno un attributo per crearne un'altra.`, variant: "destructive" }); return; }
    setSaving(true);
    try {
      let a = articolo; let nuovoArticolo = false;
      if (!a) {
        a = await creaArticolo({ codice: codiceArticolo(nome, tuttiGliArticoli.map((x) => x.codice)), nome: nome.replace(/\s+/g, " ").trim(), categoria, um, reparti });
        setArticoloAppena(a); nuovoArticolo = true;
      }
      const v = await creaVariante({
        articolo_id: a.id, codice: codiceVariante(a.codice, tutteLeVarianti.map((x) => x.codice)), ...base,
        classe_reazione: f.ignifugo ? f.classe.trim() || null : null, certificato_rif: f.ignifugo ? f.certificato.trim() || null : null,
        costo_um: numeroOppureNull(f.costo), prezzo_um: numeroOppureNull(f.prezzo), attributi: valoriExtra,
      });
      setAppena((p) => [...p, v]);
      const quante = sue.length + 1;
      toast({ title: nuovoArticolo ? `Prodotto «${a.nome}» creato` : `Nuova variante di «${a.nome}»`, description: `${v.codice}${descriviVariante(v) ? ` — ${descriviVariante(v)}` : ""}. ${nuovoArticolo ? "È la sua prima variante." : `Ora le varianti sono ${quante}.`}` });
      await onSaved();
      if (ancora) { setF((p) => ({ ...BASE_VUOTA, costo: p.costo, prezzo: p.prezzo, classe: p.classe, certificato: p.certificato, ignifugo: p.ignifugo, altezza: p.altezza, peso: p.peso, spessore: p.spessore, finitura: p.finitura, formatoL: p.formatoL, formatoH: p.formatoH })); setTimeout(() => primoCampo.current?.focus(), 50); }
      else onClose();
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      toast({ title: "Non salvato", description: /combinazione_unica|duplicate/i.test(m) ? "Una variante con questi stessi attributi esiste già (forse archiviata)." : m, variant: "destructive" });
    } finally { setSaving(false); }
  };

  if (!open) return null;
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[92vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{articoloFisso ? `Nuova variante · ${articoloFisso.nome}` : "Inserisci un prodotto"}</DialogTitle></DialogHeader>
        <div className="grid gap-3">
          {!articoloFisso && (
            <div className="relative">
              <Label htmlFor="np-nome">Nome del prodotto</Label>
              <Input id="np-nome" autoFocus autoComplete="off" value={nome} placeholder="es. Telo gigi"
                role="combobox" aria-expanded={elencoAperto} aria-controls="np-proposte" aria-autocomplete="list"
                onChange={(e) => { setNome(e.target.value); setProposteAperte(true); setAttiva(0); }}
                onBlur={() => setTimeout(() => setProposteAperte(false), 150)}
                onKeyDown={(e) => {
                  if (!elencoAperto) return;
                  if (e.key === "ArrowDown") { e.preventDefault(); e.stopPropagation(); setAttiva((i) => Math.min(proposte.length - 1, i + 1)); }
                  else if (e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); setAttiva((i) => Math.max(0, i - 1)); }
                  else if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); setNome(proposte[Math.min(attiva, proposte.length - 1)].nome); setProposteAperte(false); }
                  else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setProposteAperte(false); }
                }} />
              {elencoAperto && (
                <ul id="np-proposte" role="listbox" aria-label="Prodotti che ci sono già" className="absolute z-50 left-0 right-0 mt-1 max-h-60 overflow-y-auto rounded-sm border-2 border-dept bg-background shadow-lg text-sm">
                  {proposte.map((a, i) => (
                    <li key={a.id} role="option" aria-selected={i === attiva}
                      className={`px-3 py-1.5 cursor-pointer ${i === attiva ? "bg-dept text-dept-foreground" : "hover:bg-dept-soft"}`}
                      onMouseDown={(e) => { e.preventDefault(); setNome(a.nome); setProposteAperte(false); }}>
                      {a.nome} <span className="opacity-70 text-xs">· {CATEGORIA_LABEL[a.categoria]}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <p className={`text-sm rounded-sm px-3 py-2 border-2 ${giaPresente ? "border-amber-600 bg-amber-50 text-amber-900" : "border-dept bg-dept-soft"}`} aria-live="polite">
            {!nome.trim() ? "Scrivi il nome: se il prodotto c'è già, quello che inserisci diventa una sua variante."
              : !articolo ? <>«{nome.trim()}» è un <b>prodotto nuovo</b>: nasce l'articolo con la sua prima variante.</>
              : giaPresente ? <>Questa variante di «{articolo.nome}» <b>c'è già</b>: {giaPresente.codice}{descriviVariante(giaPresente) ? ` — ${descriviVariante(giaPresente)}` : ""}. Cambia almeno un attributo.</>
              : <>«{articolo.nome}» c'è già con {sue.length} {sue.length === 1 ? "variante" : "varianti"}: questa sarà una <b>variante nuova</b>.</>}
          </p>

          {!articolo && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div><Label htmlFor="np-cat">Categoria</Label>
                  <select id="np-cat" className={selectCls} value={categoria} onChange={(e) => { const c = e.target.value as Categoria; setCategoria(c); setUm(UM_DEFAULT[c]); }}>
                    {(Object.keys(CATEGORIA_LABEL) as Categoria[]).map((c) => <option key={c} value={c}>{CATEGORIA_LABEL[c]}</option>)}
                  </select></div>
                <div><Label htmlFor="np-um">Si vende a</Label>
                  <select id="np-um" className={selectCls} value={um} onChange={(e) => setUm(e.target.value as UnitaMisura)}>
                    <option value="m">Metri</option><option value="m2">Metri quadri</option><option value="pz">Pezzi</option>
                  </select></div>
              </div>
              <fieldset>
                <legend className="text-sm font-medium">Reparti che possono usarlo</legend>
                <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1">
                  {REPARTI.map((r) => <label key={r} className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={reparti.includes(r)} onChange={(e) => setReparti((p) => (e.target.checked ? [...p, r] : p.filter((x) => x !== r)))} /> {REPARTO_LABEL[r]}</label>)}
                </div>
              </fieldset>
            </>
          )}

          <fieldset className="border-t-2 border-dept pt-3 grid gap-3">
            <legend className="font-semibold text-dept pr-2">Attributi</legend>
            <div className="grid grid-cols-2 gap-3">
              <div><Label htmlFor="np-colore">Colore</Label><Input id="np-colore" ref={primoCampo} value={f.colore} onChange={(e) => set("colore", e.target.value)} /></div>
              {tessuto && <div><Label htmlFor="np-h">Altezza (cm)</Label><Input id="np-h" inputMode="decimal" value={f.altezza} onChange={(e) => set("altezza", e.target.value)} /></div>}
              {tessuto && <div><Label htmlFor="np-peso">Peso (g/m²)</Label><Input id="np-peso" inputMode="decimal" value={f.peso} onChange={(e) => set("peso", e.target.value)} /></div>}
              {pannello && <div><Label htmlFor="np-sp">Spessore (mm)</Label><Input id="np-sp" inputMode="decimal" value={f.spessore} onChange={(e) => set("spessore", e.target.value)} /></div>}
              {pannello && <div><Label htmlFor="np-fin">Finitura</Label><Input id="np-fin" value={f.finitura} onChange={(e) => set("finitura", e.target.value)} /></div>}
              {pannello && <div><Label htmlFor="np-fl">Formato lastra · larghezza (mm)</Label><Input id="np-fl" inputMode="numeric" value={f.formatoL} onChange={(e) => set("formatoL", e.target.value)} /></div>}
              {pannello && <div><Label htmlFor="np-fh">Formato lastra · altezza (mm)</Label><Input id="np-fh" inputMode="numeric" value={f.formatoH} onChange={(e) => set("formatoH", e.target.value)} /></div>}
              {miei.map((a) => (
                <div key={a.id}>
                  {a.tipo === "si_no" ? (
                    <label className="flex items-center gap-2 text-sm h-full pt-6"><input type="checkbox" checked={extra[a.codice] === true} onChange={(e) => setExtra((p) => ({ ...p, [a.codice]: e.target.checked }))} /> {a.nome}</label>
                  ) : (
                    <>
                      <Label htmlFor={`np-x-${a.codice}`}>{a.nome}{a.unita ? ` (${a.unita})` : ""}</Label>
                      {a.tipo === "lista" ? (
                        <select id={`np-x-${a.codice}`} className={selectCls} value={String(extra[a.codice] ?? "")} onChange={(e) => setExtra((p) => ({ ...p, [a.codice]: e.target.value }))}>
                          <option value="">—</option>{a.valori.map((v) => <option key={v} value={v}>{v}</option>)}
                        </select>
                      ) : <Input id={`np-x-${a.codice}`} inputMode={a.tipo === "numero" ? "decimal" : undefined} value={String(extra[a.codice] ?? "")} onChange={(e) => setExtra((p) => ({ ...p, [a.codice]: e.target.value }))} />}
                    </>
                  )}
                </div>
              ))}
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.ignifugo} onChange={(e) => set("ignifugo", e.target.checked)} /> Ignifugo</label>
            {f.ignifugo && (
              <div className="grid grid-cols-2 gap-3">
                <div><Label htmlFor="np-cl">Classe di reazione al fuoco</Label><Input id="np-cl" value={f.classe} onChange={(e) => set("classe", e.target.value)} placeholder="Classe 1" /></div>
                <div><Label htmlFor="np-cert">Rif. certificato / omologazione</Label><Input id="np-cert" value={f.certificato} onChange={(e) => set("certificato", e.target.value)} /></div>
              </div>
            )}
          </fieldset>
          <div className="grid grid-cols-2 gap-3">
            <div><Label htmlFor="np-costo">Costo al {UM_NOME[unita] ?? unita} (€)</Label><Input id="np-costo" inputMode="decimal" value={f.costo} onChange={(e) => set("costo", e.target.value)} /></div>
            <div><Label htmlFor="np-prezzo">Prezzo al {UM_NOME[unita] ?? unita} (€)</Label><Input id="np-prezzo" inputMode="decimal" value={f.prezzo} onChange={(e) => set("prezzo", e.target.value)} /></div>
          </div>
          <p className="text-xs text-muted-foreground">Il codice lo dà il programma. Pezze, bagni e tagli si caricano dopo, sulla variante.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={onClose}>Chiudi</Button>
          <Button variant="outline" disabled={saving || !!giaPresente} onClick={() => salva(true)}>Salva e inserisci un'altra variante</Button>
          <Button data-f10 disabled={saving || !!giaPresente} onClick={() => salva(false)}>{saving && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}Salva</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
