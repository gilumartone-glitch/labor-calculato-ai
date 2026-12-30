import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import { creaArticolo, creaVariante } from "@/lib/gestionale/api";
import { Plus } from "lucide-react";
import { attributiVisibili, baseDaAttributi, ignifugoDaAttributi, codiceAMano, codiceArticolo, codiceAutomatico, codiceLibero, codiceVariante, piatto, sigleProdotto, pulisciValori, trovaArticolo, trovaVariante, valoriInOrdine, type Attributo } from "@/lib/gestionale/attributi";
import { NuovoValoreAttributo } from "./NuovoValoreAttributo";
import { CATEGORIA_LABEL, REPARTI, REPARTO_LABEL, REPARTO_SIGLA, descriviVariante, numeroOppureNull, type Articolo, type Categoria, type Reparto, type UnitaMisura, type Variante } from "@/lib/gestionale/types";

const UM_DEFAULT: Record<Categoria, UnitaMisura> = { tessuto: "m", pannello: "pz", altro: "pz" };
const UM_NOME: Record<string, string> = { m: "metro", m2: "m²", pz: "pezzo" };
const BASE_VUOTA = { costo: "", prezzo: "", taglio: "" };
const selectCls = "h-10 w-full rounded-sm border border-input bg-background px-3 text-sm";

/**
 * Magazzino: si inserisce un prodotto con i suoi attributi. Se il nome è nuovo nasce l'articolo; se c'è già,
 * quello che si inserisce è una sua variante — nuova se gli attributi sono diversi, quella di prima se sono gli stessi.
 * Con `articoloFisso` il nome è bloccato («+ Variante» sulla scheda di un articolo).
 */
export const NuovoProdottoDialog = ({ open, articoloFisso, articoli, varianti, attributi, onClose, onSaved, onAttributi, fornitori }: {
  open: boolean; articoloFisso: Articolo | null; articoli: Articolo[]; varianti: Variante[]; attributi: Attributo[];
  onClose: () => void; onSaved: () => void | Promise<void>;
  /** ricarica gli attributi dopo che se n'è registrato un valore al volo */
  onAttributi: () => void | Promise<void>;
  /** le schede dei fornitori, per dire da chi si compra l'articolo */
  fornitori: { id: string; ragione_sociale: string; usa_codice_fornitore?: boolean }[];
}) => {
  const [nome, setNome] = useState("");
  const [categoria, setCategoria] = useState<Categoria>("tessuto");
  const [um, setUm] = useState<UnitaMisura>("m");
  const [reparti, setReparti] = useState<Reparto[]>([]);
  const [f, setF] = useState(BASE_VUOTA);
  /** per ogni attributo (codice) l'id del valore registrato scelto */
  const [extra, setExtra] = useState<Record<string, string>>({});
  /** l'attributo di cui si sta registrando un valore al volo */
  const [registra, setRegistra] = useState<string | null>(null);
  /** prodotto nuovo: gli attributi (codice) che restano una caratteristica del prodotto e non creano varianti */
  const [fisse, setFisse] = useState<string[]>([]);
  /** il codice scritto a mano; vuoto = quello che compone il programma */
  const [codiceMano, setCodiceMano] = useState("");
  const [codiceFornitore, setCodiceFornitore] = useState("");
  const [fornitoreId, setFornitoreId] = useState("");
  const [usaCodFor, setUsaCodFor] = useState(false);
  const [proposteAperte, setProposteAperte] = useState(false);
  const [attiva, setAttiva] = useState(0);
  const [saving, setSaving] = useState(false);
  /** le varianti create in questa finestra, finché l'elenco della pagina non si ricarica */
  const [appena, setAppena] = useState<Variante[]>([]);
  const [articoloAppena, setArticoloAppena] = useState<Articolo | null>(null);
  const primoCampo = useRef<HTMLSelectElement>(null);
  const set = (k: keyof typeof BASE_VUOTA, v: string | boolean) => setF((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    if (!open) return;
    setNome(articoloFisso?.nome ?? ""); setCategoria("tessuto"); setUm("m"); setReparti([]); setF(BASE_VUOTA); setExtra({}); setFisse([]); setAppena([]); setArticoloAppena(null); setProposteAperte(false); setRegistra(null); setCodiceMano(""); setCodiceFornitore(""); setFornitoreId(""); setUsaCodFor(false);
  }, [open, articoloFisso]);

  const tutteLeVarianti = useMemo(() => [...varianti, ...appena.filter((x) => !varianti.some((v) => v.id === x.id))], [varianti, appena]);
  const tuttiGliArticoli = useMemo(() => (articoloAppena && !articoli.some((a) => a.id === articoloAppena.id) ? [...articoli, articoloAppena] : articoli), [articoli, articoloAppena]);
  const articolo = articoloFisso ?? trovaArticolo(tuttiGliArticoli, nome);
  const cat = articolo?.categoria ?? categoria;
  const unita = articolo?.um ?? um;
  const miei = useMemo(() => attributiVisibili(attributi, cat, extra), [attributi, cat, extra]);
  const sue = articolo ? tutteLeVarianti.filter((v) => v.articolo_id === articolo.id && !v.archiviato_il) : [];
  // le caratteristiche valgono per tutto il prodotto: quelle di un prodotto che c'è già sono fisse, non si riscelgono
  const carArticolo: Record<string, string> = articolo?.caratteristiche ?? {};
  const codiciFissi = articolo ? Object.keys(carArticolo) : fisse;
  const valoriTutti = pulisciValori(extra, miei);
  const valoriExtra = Object.fromEntries(Object.entries(valoriTutti).filter(([k]) => !codiciFissi.includes(k)));
  const valoriCar = articolo ? carArticolo : Object.fromEntries(Object.entries(valoriTutti).filter(([k]) => fisse.includes(k)));
  // le colonne di sempre (colore, altezza…) si riempiono dagli attributi che per il programma le rappresentano
  const base = baseDaAttributi(valoriExtra, miei);
  // il codice proposto: sigla del reparto, tre lettere del nome, altezza, colore, essenza — solo i pezzi che ci sono
  const repartiProdotto = articolo ? articolo.reparti ?? [] : reparti;
  const siglaReparto = REPARTO_SIGLA[REPARTI.find((r) => repartiProdotto.includes(r)) ?? ""] ?? null;
  const nomeProdotto = articolo?.nome ?? nome;
  const codiciPresi = tutteLeVarianti.map((x) => x.codice);
  const proposto = codiceAutomatico({ siglaReparto, nome: nomeProdotto, valori: valoriExtra, attributi: miei });
  const codiceAuto = proposto ? codiceLibero(proposto, codiciPresi) : codiceVariante(articolo?.codice ?? (sigleProdotto(nomeProdotto) || "ART"), codiciPresi);
  // «usa codice fornitore»: deciso sul fornitore (vale per tutti i suoi articoli) oppure su questo articolo; allora il nostro codice è il suo
  const fornitore = fornitori.find((x) => x.id === (articolo ? articolo.fornitore_id ?? "" : fornitoreId)) ?? null;
  const obbligoFornitore = Boolean(fornitore?.usa_codice_fornitore);
  const comeFornitore = obbligoFornitore || (articolo ? Boolean(articolo.usa_codice_fornitore) : usaCodFor);
  const codiceScelto = comeFornitore ? codiceAMano(codiceFornitore) : codiceMano.trim() ? codiceAMano(codiceMano) : codiceAuto;
  const codicePreso = Boolean((comeFornitore || codiceMano.trim()) && codiceScelto && codiciPresi.some((c) => c.toUpperCase() === codiceScelto));
  // «Ignifugo» è un attributo dell'operatore: da lì si ricavano il sì/no e la classe che il resto del programma legge
  const ign = ignifugoDaAttributi({ ...valoriCar, ...valoriExtra }, miei);
  const giaPresente = articolo ? trovaVariante(tutteLeVarianti, articolo.id, base, ign.ignifugo, valoriExtra) : null;

  const proposte = useMemo(() => {
    const n = piatto(nome);
    if (articoloFisso || n.length < 2) return [];
    return tuttiGliArticoli.filter((a) => !a.archiviato_il && piatto(a.nome).includes(n) && piatto(a.nome) !== n).slice(0, 8);
  }, [nome, tuttiGliArticoli, articoloFisso]);
  const elencoAperto = proposteAperte && proposte.length > 0;

  const salva = async (ancora: boolean) => {
    if (!nome.trim()) { toast({ title: "Manca il nome del prodotto", variant: "destructive" }); return; }
    if (giaPresente) { toast({ title: "Questa variante c'è già", description: `${giaPresente.codice} — ${descriviVariante(giaPresente) || "senza attributi"}. Cambia almeno un attributo per crearne un'altra.`, variant: "destructive" }); return; }
    if (comeFornitore && !codiceFornitore.trim()) { toast({ title: "Manca il codice del fornitore", description: "Con «usa codice fornitore» il codice del prodotto è quello del fornitore: scrivilo.", variant: "destructive" }); return; }
    if (!codiceScelto) { toast({ title: "Codice non valido", description: "Lettere, numeri, punto, trattino o barra, al massimo 40 caratteri.", variant: "destructive" }); return; }
    if (codicePreso) { toast({ title: "Codice già usato", description: `${codiceScelto} è di un altro prodotto: scrivine un altro o torna a quello automatico.`, variant: "destructive" }); return; }
    setSaving(true);
    try {
      let a = articolo; let nuovoArticolo = false;
      if (!a) {
        const baseArticolo = [siglaReparto, sigleProdotto(nome)].filter(Boolean).join("-");
        a = await creaArticolo({ codice: baseArticolo ? codiceLibero(baseArticolo, tuttiGliArticoli.map((x) => x.codice)) : codiceArticolo(nome, tuttiGliArticoli.map((x) => x.codice)), nome: nome.replace(/\s+/g, " ").trim(), categoria, um, reparti, fornitore_id: fornitoreId || null, usa_codice_fornitore: usaCodFor && !obbligoFornitore, peso_gm2: baseDaAttributi(valoriCar, miei).peso_gm2, caratteristiche: valoriCar });
        setArticoloAppena(a); nuovoArticolo = true;
      }
      const v = await creaVariante({
        articolo_id: a.id, codice: codiceScelto, codice_fornitore: codiceFornitore.replace(/\s+/g, " ").trim() || null, ...base, ignifugo: ign.ignifugo,
        classe_reazione: ign.classe, certificato_rif: null,
        costo_um: numeroOppureNull(f.costo), prezzo_um: numeroOppureNull(f.prezzo), ...(cat === "tessuto" && numeroOppureNull(f.taglio) != null ? { prezzo_taglio_um: numeroOppureNull(f.taglio) } : {}), attributi: valoriExtra,
      });
      setAppena((p) => [...p, v]);
      const quante = sue.length + 1;
      toast({ title: nuovoArticolo ? `Prodotto «${a.nome}» creato` : `Nuova variante di «${a.nome}»`, description: `${v.codice}${descriviVariante(v) ? ` — ${descriviVariante(v)}` : ""}. ${nuovoArticolo ? "È la sua prima variante." : `Ora le varianti sono ${quante}.`}` });
      await onSaved();
      // per la prossima variante restano nome, prezzi e valori scelti: di solito ne cambia uno solo
      if (ancora) { setCodiceMano(""); setCodiceFornitore(""); setTimeout(() => primoCampo.current?.focus(), 50); }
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
            <legend className="font-semibold text-dept pr-2">Attributi e caratteristiche</legend>
            {miei.length === 0 && <p className="text-sm text-muted-foreground">Non ci sono ancora attributi per questi prodotti: si creano in Magazzino › Attributi. Il prodotto si può salvare lo stesso.</p>}
            <div className="grid grid-cols-2 gap-3">
              {miei.map((a, i) => (
                <div key={a.id} className={registra === a.codice ? "col-span-2" : ""}>
                  <Label htmlFor={`np-x-${a.codice}`}>{a.nome}{a.dipende_da ? <span className="text-xs text-muted-foreground font-normal"> · collegato</span> : null}</Label>
                  <div className="flex gap-1">
                    <select id={`np-x-${a.codice}`} ref={i === 0 ? primoCampo : undefined} className={selectCls} disabled={Boolean(articolo && a.codice in carArticolo)} value={articolo && a.codice in carArticolo ? carArticolo[a.codice] : extra[a.codice] ?? ""} onChange={(e) => setExtra((p) => ({ ...p, [a.codice]: e.target.value }))}>
                      <option value="">—</option>
                      {valoriInOrdine(a).map((v) => <option key={v.id} value={v.id}>{v.etichetta}</option>)}
                    </select>
                    <Button type="button" variant="outline" size="icon" className="shrink-0" title={`Registra un valore nuovo di ${a.nome}`} aria-label={`Registra un valore nuovo di ${a.nome}`} onClick={() => setRegistra(registra === a.codice ? null : a.codice)}><Plus className="w-4 h-4" /></Button>
                  </div>
                  {articolo
                    ? a.codice in carArticolo && <p className="mt-1 text-xs text-muted-foreground">Caratteristica del prodotto: vale per tutte le varianti.</p>
                    : <label className="mt-1 flex items-center gap-1.5 text-xs" title="Resta scritta sul prodotto e vale per tutte le varianti: non ne crea di nuove">
                        <input type="checkbox" data-solo-caratteristica checked={fisse.includes(a.codice)} onChange={(e) => setFisse((p) => (e.target.checked ? [...p, a.codice] : p.filter((x) => x !== a.codice)))} />
                        Solo caratteristica (non crea varianti)
                      </label>}
                  {registra === a.codice && (
                    <div className="mt-1">
                      <NuovoValoreAttributo attributo={a} onAnnulla={() => setRegistra(null)}
                        onFatto={async (v) => { await onAttributi(); setExtra((p) => ({ ...p, [a.codice]: v.id })); setRegistra(null); }} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </fieldset>
          <div className={`grid gap-3 ${cat === "tessuto" ? "grid-cols-3" : "grid-cols-2"}`}>
            <div><Label htmlFor="np-costo">Costo al {UM_NOME[unita] ?? unita} (€)</Label><Input id="np-costo" inputMode="decimal" value={f.costo} onChange={(e) => set("costo", e.target.value)} /></div>
            <div><Label htmlFor="np-prezzo">{cat === "tessuto" ? "Prezzo a pezza" : "Prezzo"} al {UM_NOME[unita] ?? unita} (€)</Label><Input id="np-prezzo" inputMode="decimal" value={f.prezzo} onChange={(e) => set("prezzo", e.target.value)} /></div>
            {cat === "tessuto" && <div><Label htmlFor="np-taglio">Prezzo al taglio al {UM_NOME[unita] ?? unita} (€)</Label><Input id="np-taglio" inputMode="decimal" value={f.taglio} onChange={(e) => set("taglio", e.target.value)} /></div>}
          </div>
          <div className="grid grid-cols-2 gap-3 border-t-2 border-dept pt-3">
            <div>
              <Label htmlFor="np-forn">Fornitore</Label>
              {articolo ? <p className="h-10 flex items-center text-sm font-medium">{fornitore?.ragione_sociale ?? <span className="text-muted-foreground font-normal">non indicato (si mette dall'articolo, pulsante «Fornitore»)</span>}</p> : (
                <select id="np-forn" className={selectCls} value={fornitoreId} onChange={(e) => setFornitoreId(e.target.value)}>
                  <option value="">— non indicato —</option>
                  {fornitori.map((x) => <option key={x.id} value={x.id}>{x.ragione_sociale}</option>)}
                </select>
              )}
            </div>
            <label className="flex items-center gap-2 text-sm pt-6">
              <input type="checkbox" checked={comeFornitore} disabled={obbligoFornitore || !!articolo} onChange={(e) => setUsaCodFor(e.target.checked)} />
              <span>Usa codice fornitore{obbligoFornitore ? <span className="text-xs text-muted-foreground"> · deciso sulla scheda del fornitore</span> : articolo ? <span className="text-xs text-muted-foreground"> · si cambia dall'articolo</span> : null}</span>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="np-codice">Codice</Label>
              <div className="flex gap-1">
                <Input id="np-codice" disabled={comeFornitore} className={`font-mono ${codiceMano.trim() ? "" : "bg-dept-soft/60"}`} value={comeFornitore ? codiceFornitore.trim().toUpperCase() : codiceMano.trim() ? codiceMano : codiceAuto} onChange={(e) => setCodiceMano(e.target.value)} />
                {!comeFornitore && codiceMano.trim() !== "" && <Button type="button" variant="outline" onClick={() => setCodiceMano("")} title="Torna al codice composto dal programma">Automatico</Button>}
              </div>
              <p className={`text-xs mt-1 ${codicePreso || !codiceScelto ? "text-destructive" : "text-muted-foreground"}`}>
                {codicePreso ? "Questo codice è già di un altro prodotto." : comeFornitore ? (codiceFornitore.trim() ? "È il codice del fornitore: esce così su tutti i documenti." : "Scrivi qui accanto il codice del fornitore.") : !codiceScelto ? "Codice non valido." : codiceMano.trim() ? "Scritto a mano." : "Composto dal programma: reparto, nome, altezza, colore, essenza. Puoi scriverne uno tuo."}
              </p>
            </div>
            <div>
              <Label htmlFor="np-cod-forn">Codice del fornitore {comeFornitore ? "(obbligatorio)" : "(facoltativo)"}</Label>
              <Input id="np-cod-forn" className="font-mono" value={codiceFornitore} onChange={(e) => setCodiceFornitore(e.target.value)} />
              <p className="text-xs text-muted-foreground mt-1">Serve a riconoscere il prodotto quando si carica la merce.</p>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">Bagni, pezze e tagli si caricano dopo, dentro l'articolo, sotto la variante.</p>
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
