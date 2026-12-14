import { useState } from "react";
import { Loader2, Wand2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { elencoAnagrafiche } from "@/lib/gestionale/documenti";
import { elencoArticoli, elencoVarianti } from "@/lib/gestionale/api";
import { daMexal, leggiExportMexal } from "@/lib/gestionale/import-mexal";
import { leggiArticoliMexal, proponiArticoli } from "@/lib/gestionale/import-articoli-mexal";
import { testoFileMexal } from "@/lib/gestionale/mexal-export";
import { confronta, eRotto, riassuntoCorrezioni, type Correzione, type EsitoConfronto } from "@/lib/gestionale/correggi-accenti";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

type Quale = "anagrafiche" | "articoli";

const TABELLA: Record<Quale, string> = { anagrafiche: "gest_anagrafiche", articoli: "gest_articoli" };

/** Un gruppo di correzioni e la tabella su cui vanno scritte. */
type Gruppo = { tabella: string; titolo: string; esito: EsitoConfronto };

/**
 * Rimette gli accenti ai dati importati da Mexal quando i file venivano letti come UTF-8.
 *
 * Il carattere di sostituzione non si può riconvertire — il byte di partenza è perduto — quindi
 * il testo giusto si riprende dal file originale, letto adesso nel modo corretto. Si tocca solo
 * quello che è rotto, e solo se il testo del file somiglia a quello in archivio: un nome corretto
 * a mano dopo l'importazione non viene sovrascritto.
 */
export const CorreggiAccenti = () => {
  const [quale, setQuale] = useState<Quale>("anagrafiche");
  const [gruppi, setGruppi] = useState<Gruppo[] | null>(null);
  const [lavoro, setLavoro] = useState<string | null>(null);
  const [fatto, setFatto] = useState<{ corrette: number; falliti: number } | null>(null);
  const [rottiInTutto, setRottiInTutto] = useState<number | null>(null);

  /** Quante righe hanno almeno un campo rotto, prima ancora di scegliere il file. */
  const conta = async () => {
    setLavoro("Conto quante righe sono rovinate…");
    try {
      const [ana, art, varianti] = await Promise.all([elencoAnagrafiche(), elencoArticoli(), elencoVarianti()]);
      const rotte =
        ana.filter((a) => eRotto(a.ragione_sociale) || eRotto(a.indirizzo) || eRotto(a.citta)).length +
        art.filter((a) => eRotto(a.nome)).length +
        varianti.filter((v) => eRotto(v.colore) || eRotto(v.note)).length;
      setRottiInTutto(rotte);
    } catch { toast({ title: "Non riesco a leggere l'archivio", variant: "destructive" }); } finally { setLavoro(null); }
  };

  const leggiFile = async (file: File) => {
    setLavoro("Leggo il file e confronto…");
    setGruppi(null);
    setFatto(null);
    try {
      const testo = await testoFileMexal(file);
      if (quale === "anagrafiche") {
        const lettura = leggiExportMexal(testo);
        const adesso = new Date().toISOString();
        const dalFile = new Map<string, Record<string, string | null>>();
        for (const riga of lettura.righe) {
          const sc = daMexal(riga, adesso) as Record<string, unknown>;
          const codice = String(sc.codice_mexal ?? "");
          if (codice) dalFile.set(codice, {
            ragione_sociale: (sc.ragione_sociale as string) ?? null,
            indirizzo: (sc.indirizzo as string) ?? null,
            citta: (sc.citta as string) ?? null,
          });
        }
        const righe = (await elencoAnagrafiche())
          .filter((a) => eRotto(a.ragione_sociale) || eRotto(a.indirizzo) || eRotto(a.citta))
          .map((a) => ({ id: a.id, codice: a.codice_mexal ?? "", campi: { ragione_sociale: a.ragione_sociale, indirizzo: a.indirizzo, citta: a.citta } }));
        setGruppi([{ tabella: "gest_anagrafiche", titolo: "Clienti e fornitori", esito: confronta(righe, dalFile) }]);
      } else {
        const mexal = leggiArticoliMexal(testo);
        // i nomi degli articoli
        const nomiDalFile = new Map<string, Record<string, string | null>>(
          mexal.map((a) => [a.codice, { nome: a.descrizione ?? null }]),
        );
        const righeArticoli = (await elencoArticoli())
          .filter((a) => eRotto(a.nome))
          .map((a) => ({ id: a.id, codice: a.codice, campi: { nome: a.nome } }));

        // colore e note delle varianti, come li ricava l'import dallo stesso file
        const varDalFile = new Map<string, Record<string, string | null>>();
        for (const proposto of proponiArticoli(mexal)) {
          for (const v of proposto.varianti) varDalFile.set(v.codice, { colore: v.colore ?? null, note: v.note ?? null });
        }
        const righeVarianti = (await elencoVarianti())
          .filter((v) => !v.archiviato_il && (eRotto(v.colore) || eRotto(v.note)))
          .map((v) => ({ id: v.id, codice: v.codice, campi: { colore: v.colore, note: v.note } }));

        setGruppi([
          { tabella: "gest_articoli", titolo: "Nomi degli articoli", esito: confronta(righeArticoli, nomiDalFile) },
          { tabella: "gest_varianti", titolo: "Colori e note delle varianti", esito: confronta(righeVarianti, varDalFile) },
        ]);
      }
    } catch (e) {
      toast({ title: "Non riesco a leggere il file", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    } finally { setLavoro(null); }
  };

  const correggi = async () => {
    if (!gruppi) return;
    setLavoro("Correggo…");
    let corrette = 0;
    let falliti = 0;
    for (const g of gruppi) {
      // le correzioni della stessa riga si scrivono insieme
      const perRiga = new Map<string, Record<string, string>>();
      for (const c of g.esito.correzioni) perRiga.set(c.id, { ...(perRiga.get(c.id) ?? {}), [c.campo]: c.a });
      for (const [id, patch] of perRiga) {
        const res = await db.from(g.tabella).update(patch).eq("id", id);
        if (res.error) falliti += 1; else corrette += 1;
      }
    }
    setFatto({ corrette, falliti });
    setGruppi(null);
    setRottiInTutto(null);
    setLavoro(null);
  };

  return (
    <section className="space-y-3 max-w-4xl">
      <div>
        <h3 className="font-display text-lg font-semibold flex items-center gap-2"><Wand2 className="w-4 h-4" /> Correggi gli accenti</h3>
        <p className="text-sm text-muted-foreground">
          I file di Mexal sono in windows-1252 e per un periodo sono stati letti come UTF-8: le lettere accentate
          sono diventate il segno «&#xFFFD;». Quel segno non si può riconvertire, perché il carattere di partenza è perduto:
          il testo giusto si riprende dal file originale, che ora viene letto nel modo corretto.
          Si tocca solo quello che è rotto, e solo se il testo del file è lo stesso: un nome corretto a mano non viene sovrascritto.
        </p>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <Button size="sm" variant="outline" disabled={lavoro !== null} onClick={conta}>Quante righe sono rovinate?</Button>
        {rottiInTutto != null && (
          <span className="text-sm">{rottiInTutto === 0 ? "Nessuna riga rovinata." : <><b>{rottiInTutto}</b> righe hanno almeno un campo rovinato.</>}</span>
        )}
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        {(["anagrafiche", "articoli"] as Quale[]).map((q) => (
          <Button key={q} size="sm" variant={quale === q ? "default" : "outline"} onClick={() => { setQuale(q); setGruppi(null); setFatto(null); }}>
            {q === "anagrafiche" ? "Clienti e fornitori" : "Articoli"}
          </Button>
        ))}
        <label className="inline-flex">
          <input type="file" accept=".xml,.xls,.xlsx" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void leggiFile(f); e.target.value = ""; }} />
          <span className="inline-flex items-center gap-1 px-3 py-1.5 border rounded-md text-sm cursor-pointer hover:bg-muted/40">
            <Upload className="w-3.5 h-3.5" /> Scegli il file di Mexal
          </span>
        </label>
      </div>

      {lavoro && <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> {lavoro}</p>}

      {gruppi && (
        <div className="space-y-4">
          {gruppi.map((g) => (
            <div key={g.tabella} className="space-y-1">
              <p className="text-sm font-medium">{g.titolo}: {riassuntoCorrezioni(g.esito)}</p>
              {g.esito.correzioni.length > 0 && (
                <div className="max-h-[30vh] overflow-auto border rounded-md divide-y text-[12px]">
                  {g.esito.correzioni.map((c: Correzione) => (
                    <div key={`${c.id}-${c.campo}`} className="flex gap-2 p-2">
                      <span className="font-mono text-[10px] text-muted-foreground w-24 shrink-0">{c.codice}</span>
                      <span className="flex-1 min-w-0 truncate text-destructive">{c.da}</span>
                      <span className="text-muted-foreground">→</span>
                      <span className="flex-1 min-w-0 truncate">{c.a}</span>
                    </div>
                  ))}
                </div>
              )}
              {g.esito.senzaRiscontro.length > 0 && (
                <p className="text-[12px] text-muted-foreground">
                  {g.esito.senzaRiscontro.length} righe restano rotte: nel file non c'è il loro codice, oppure il testo del file è un'altra cosa.
                </p>
              )}
            </div>
          ))}
          <Button disabled={lavoro !== null || gruppi.every((g) => g.esito.correzioni.length === 0)} onClick={correggi}>
            <Wand2 className="w-4 h-4 mr-1" /> Correggi {gruppi.reduce((s2, g) => s2 + g.esito.correzioni.length, 0)} righe
          </Button>
        </div>
      )}

      {fatto && (
        <p className="text-sm">
          Corrette <b>{fatto.corrette}</b> righe.{fatto.falliti > 0 ? ` ${fatto.falliti} non sono riuscite: riprova.` : ""}
        </p>
      )}
    </section>
  );
};
