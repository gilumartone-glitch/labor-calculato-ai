import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import {
  allarmeCopia, attivaCopiaNotturna, avanzaCopia, copiaAdesso, pesoLeggibile, provaCopiaNotturna, salvaCopiaNotturna, statoCopiaNotturna,
  type StatoCopiaNotturna,
} from "@/lib/gestionale/copia-notturna";

const errore = (e: unknown) => toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
const quando = (iso: string | null) => (iso ? new Date(iso).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");

/** In alto nel Gestionale: compare solo se la copia notturna è accesa e non sta riuscendo. */
export function AvvisoCopiaNotturna() {
  const [testo, setTesto] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    statoCopiaNotturna().then((s) => { if (vivo) setTesto(allarmeCopia(s, new Date())); }).catch(() => { /* senza risposta non si avvisa */ });
    return () => { vivo = false; };
  }, []);
  if (!testo) return null;
  return (
    <div role="alert" className="mb-4 flex items-start gap-2 rounded-sm border-2 border-destructive bg-destructive/10 px-3 py-2 text-sm text-destructive">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <p><strong>{testo}</strong> Controlla in Impostazioni › Copia di sicurezza.</p>
    </div>
  );
}

/**
 * Impostazioni › Copia di sicurezza: la copia automatica di tutto il database, ogni notte, in uno spazio esterno.
 * Chiavi e parola le scrive l'amministratore qui: vengono cifrate sul server e non si rileggono più.
 */
export const CopiaNotturna = () => {
  const { isAdmin } = usePermissions();
  const [stato, setStato] = useState<StatoCopiaNotturna | null>(null);
  const [manca, setManca] = useState<string | null>(null);
  const [indirizzo, setIndirizzo] = useState("");
  const [bucket, setBucket] = useState("");
  const [regione, setRegione] = useState("auto");
  const [chiaveId, setChiaveId] = useState("");
  const [chiaveSegreta, setChiaveSegreta] = useState("");
  const [parola, setParola] = useState("");
  const [parola2, setParola2] = useState("");
  const [cambiaParola, setCambiaParola] = useState(false);
  const [occupato, setOccupato] = useState(false);

  const mostra = useCallback((s: StatoCopiaNotturna) => { setStato(s); setIndirizzo(s.indirizzo); setBucket(s.bucket); setRegione(s.regione || "auto"); }, []);
  const carica = useCallback(async () => {
    try { mostra(await statoCopiaNotturna()); setManca(null); }
    catch (e) { setManca(e instanceof Error ? e.message : "La copia notturna non è ancora attiva sul server."); }
  }, [mostra]);
  useEffect(() => { void carica(); }, [carica]);
  // finché una copia è in corso la pagina la porta avanti, un giro per volta (chi non è amministratore la guarda soltanto)
  const inCorso = Boolean(stato?.ultime.some((c) => c.stato === "in_corso"));
  useEffect(() => {
    if (!inCorso) return;
    let vivo = true; let t: ReturnType<typeof setTimeout>;
    const giro = async () => {
      try { const s = await (isAdmin ? avanzaCopia() : statoCopiaNotturna()); if (vivo) setStato(s); } catch { /* si riprova al giro dopo */ }
      if (vivo) t = setTimeout(giro, 2500);
    };
    t = setTimeout(giro, 1500);
    return () => { vivo = false; clearTimeout(t); };
  }, [inCorso, isAdmin]);

  if (manca) return <p className="text-sm border-2 border-amber-600 bg-amber-50 text-amber-900 rounded-sm px-3 py-2"><AlertTriangle className="w-4 h-4 inline mr-1" /> La copia notturna automatica non è ancora attiva sul server ({manca}).</p>;
  if (!stato) return <div className="grid place-items-center py-10"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;

  const fai = async (cosa: () => Promise<void>) => { setOccupato(true); try { await cosa(); } catch (e) { errore(e); } finally { setOccupato(false); } };
  const parolaNuova = !stato.parola_presente || cambiaParola;
  const parolaOk = !parolaNuova || (parola === "" && stato.parola_presente) || (parola.length >= 12 && parola === parola2);
  const salva = () => fai(async () => {
    mostra(await salvaCopiaNotturna({
      indirizzo, bucket, regione,
      ...(chiaveId.trim() && chiaveSegreta.trim() ? { chiave_id: chiaveId.trim(), chiave_segreta: chiaveSegreta.trim() } : {}),
      ...(parolaNuova && parola ? { parola, cambia_parola: stato.parola_presente } : {}),
    }));
    setChiaveId(""); setChiaveSegreta(""); setParola(""); setParola2(""); setCambiaParola(false);
    toast({ title: "Impostazioni salvate", description: "Ora premi «Prova il collegamento»." });
  });
  const prova = () => fai(async () => {
    const r = await provaCopiaNotturna();
    if (r.ok) toast({ title: "Collegamento riuscito", description: "Lo spazio esterno accetta i file." });
    else toast({ title: "Collegamento non riuscito", description: r.error ?? "Controlla indirizzo, contenitore e chiavi.", variant: "destructive" });
  });
  const allarme = allarmeCopia(stato, new Date());

  return (
    <section className="space-y-4" aria-label="Copia notturna automatica">
      <h2 className="font-display text-lg font-semibold">Copia notturna automatica</h2>
      <p className="text-sm text-muted-foreground">
        Ogni notte alle 2 il programma copia TUTTO il database (non solo il Gestionale: anche Flow, Produzione, Contabilità, Progettazione) in uno spazio esterno tuo, fuori da Lovable.
        I file sono compressi e cifrati con una parola che scegli tu. Si tengono le copie degli ultimi 30 giorni, più la prima di ogni mese per 12 mesi.
        Dentro ci sono anche gli utenti con le loro password (illeggibili, come le tiene il sistema). Restano fuori le chiavi e le password dei servizi e i file caricati (PDF, foto): quelli si rimettono a mano.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline" className={stato.attiva ? "border-emerald-700 text-emerald-800" : "border-amber-600 text-amber-800"}>{stato.attiva ? "Accesa: parte ogni notte alle 2" : "Spenta"}</Badge>
        <Badge variant="outline" className={stato.chiave_presente ? "border-emerald-700 text-emerald-800" : ""}>{stato.chiave_presente ? "Chiavi dello spazio salvate" : "Chiavi dello spazio mancanti"}</Badge>
        <Badge variant="outline" className={stato.parola_presente ? "border-emerald-700 text-emerald-800" : ""}>{stato.parola_presente ? "Parola della copia salvata" : "Parola della copia mancante"}</Badge>
      </div>
      {allarme && <p role="alert" className="text-sm border-2 border-destructive bg-destructive/10 text-destructive rounded-sm px-3 py-2"><AlertTriangle className="w-4 h-4 inline mr-1" /> {allarme}</p>}

      {!isAdmin ? <p className="text-sm text-muted-foreground">Spazio, chiavi e parola li vede e li cambia solo l'amministratore.</p> : (
        <>
          <div className="grid gap-3 border-2 border-ink/20 rounded-sm p-3">
            <p className="text-sm font-semibold">1 · Lo spazio esterno</p>
            <p className="text-xs text-muted-foreground">
              Uno spazio compatibile S3 (Cloudflare R2, Backblaze B2 o simili). Crea un contenitore (bucket) privato solo per le copie e una chiave che possa scrivere solo lì.
              Per Cloudflare R2 l'indirizzo è <code>https://IDCONTO.r2.cloudflarestorage.com</code> e la regione <code>auto</code>.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label htmlFor="cn-indirizzo">Indirizzo (endpoint)</Label><Input id="cn-indirizzo" placeholder="https://…" value={indirizzo} disabled={occupato} onChange={(e) => setIndirizzo(e.target.value)} /></div>
              <div><Label htmlFor="cn-bucket">Contenitore (bucket)</Label><Input id="cn-bucket" value={bucket} disabled={occupato} onChange={(e) => setBucket(e.target.value)} /></div>
              <div><Label htmlFor="cn-regione">Regione</Label><Input id="cn-regione" value={regione} disabled={occupato} onChange={(e) => setRegione(e.target.value)} /></div>
              <div />
              <div><Label htmlFor="cn-id">{stato.chiave_presente ? "Nuovo ID della chiave (sostituisce quello salvato)" : "ID della chiave (Access Key ID)"}</Label><Input id="cn-id" type="password" autoComplete="new-password" value={chiaveId} disabled={occupato} onChange={(e) => setChiaveId(e.target.value)} /></div>
              <div><Label htmlFor="cn-segreta">{stato.chiave_presente ? "Nuova chiave segreta" : "Chiave segreta (Secret Access Key)"}</Label><Input id="cn-segreta" type="password" autoComplete="new-password" value={chiaveSegreta} disabled={occupato} onChange={(e) => setChiaveSegreta(e.target.value)} /></div>
            </div>
          </div>

          <div className="grid gap-3 border-2 border-ink/20 rounded-sm p-3">
            <p className="text-sm font-semibold">2 · La parola della copia</p>
            <p className="text-sm border-2 border-amber-600 bg-amber-50 text-amber-900 rounded-sm px-3 py-2">
              <AlertTriangle className="w-4 h-4 inline mr-1" /> Con questa parola si cifrano i file. <strong>Scrivila e conservala fuori dal programma</strong> (su carta in cassaforte, o nel tuo gestore di password):
              qui non si può più rileggere, e senza di lei nessuna copia si apre. Nemmeno noi possiamo recuperarla.
            </p>
            {stato.parola_presente && !cambiaParola ? (
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={cambiaParola} onChange={(e) => setCambiaParola(e.target.checked)} /> Voglio cambiare la parola (le copie già fatte si aprono solo con quella di prima)</label>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <div><Label htmlFor="cn-parola">Parola (almeno 12 caratteri)</Label><Input id="cn-parola" type="password" autoComplete="new-password" value={parola} disabled={occupato} onChange={(e) => setParola(e.target.value)} /></div>
                <div><Label htmlFor="cn-parola2">Ripetila</Label><Input id="cn-parola2" type="password" autoComplete="new-password" value={parola2} disabled={occupato} onChange={(e) => setParola2(e.target.value)} /></div>
                {parola !== "" && parola.length < 12 && <p className="text-xs text-amber-700 sm:col-span-2">Ancora troppo corta.</p>}
                {parola.length >= 12 && parola2 !== "" && parola !== parola2 && <p className="text-xs text-amber-700 sm:col-span-2">Le due parole non sono uguali.</p>}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button data-f10 disabled={occupato || !indirizzo.trim() || !bucket.trim() || !parolaOk} onClick={salva}>{occupato && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}Salva</Button>
            <Button variant="outline" disabled={occupato || !stato.chiave_presente} onClick={prova}>Prova il collegamento</Button>
          </div>

          <div className="grid gap-3 border-2 border-ink/20 rounded-sm p-3">
            <p className="text-sm font-semibold">3 · Accendi</p>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={stato.attiva} disabled={occupato || (!stato.pronta && !stato.attiva)} onCheckedChange={(v) => fai(async () => { setStato(await attivaCopiaNotturna(v)); toast({ title: v ? "Copia notturna accesa" : "Copia notturna spenta" }); })} />
              Fai la copia da sola ogni notte alle 2
            </label>
            {!stato.pronta && <p className="text-xs text-muted-foreground">Si può accendere dopo aver salvato spazio, chiavi e parola.</p>}
            <div><Button variant="outline" disabled={occupato || !stato.pronta || inCorso} onClick={() => fai(async () => { setStato(await copiaAdesso()); toast({ title: "Copia avviata", description: "Va avanti da sola: l'esito compare qui sotto." }); })}>{inCorso && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}Fai una copia adesso</Button></div>
          </div>
        </>
      )}

      <div>
        <p className="text-sm font-semibold mb-1">Ultime copie</p>
        {stato.ultime.length === 0 ? <p className="text-sm text-muted-foreground">Ancora nessuna copia.</p> : (
          <div className="border-2 border-ink/20 rounded-sm bg-paper overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left border-b border-ink/20"><th className="px-2 py-1.5">Quando</th><th className="px-2 py-1.5">Come</th><th className="px-2 py-1.5">Esito</th><th className="px-2 py-1.5 text-right">Tabelle</th><th className="px-2 py-1.5 text-right">Righe</th><th className="px-2 py-1.5 text-right">Peso</th><th className="px-2 py-1.5">Note</th></tr></thead>
              <tbody>
                {stato.ultime.map((c) => (
                  <tr key={c.id} className="border-b border-ink/10 last:border-0">
                    <td className="px-2 py-1.5 whitespace-nowrap">{quando(c.avviata_il)}</td>
                    <td className="px-2 py-1.5">{c.origine === "automatica" ? "Da sola" : "A mano"}</td>
                    <td className="px-2 py-1.5">{c.stato === "ok" ? "Riuscita" : c.stato === "errore" ? <strong className="text-destructive">Non riuscita</strong> : "In corso…"}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{c.tabelle}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{Number(c.righe).toLocaleString("it-IT")}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums whitespace-nowrap">{pesoLeggibile(Number(c.byte))}</td>
                    <td className="px-2 py-1.5 text-xs">{c.errore ?? (c.tolte > 0 ? `Tolte ${c.tolte} copie vecchie` : "")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
