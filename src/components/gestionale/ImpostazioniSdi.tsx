import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { provaSdi, salvaCredenzialiSdi, scegliAmbienteSdi, statoSdi, type AmbienteSdi, type StatoSdi, type UtenzaSdi } from "@/lib/gestionale/sdi";

const errore = (e: unknown) => toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
const NOME: Record<AmbienteSdi, string> = { prova: "di prova (DEMO)", produzione: "vero" };
const VUOTE = { utente: "", password: "" };

/** Impostazioni › Servizi: collegamento allo SDI tramite Aruba Fatturazione Elettronica (credenziali, ambiente, prova di accesso). */
export const ImpostazioniSdi = () => {
  const { isAdmin } = usePermissions();
  const [stato, setStato] = useState<StatoSdi | null>(null);
  const [utenza, setUtenza] = useState<UtenzaSdi | null>(null);
  const [campi, setCampi] = useState<Record<AmbienteSdi, typeof VUOTE>>({ prova: VUOTE, produzione: VUOTE });
  const [occupato, setOccupato] = useState(false);
  const [versoVero, setVersoVero] = useState(false);

  const carica = useCallback(async () => { if (isAdmin) { setStato(await statoSdi()); setUtenza(null); } }, [isAdmin]);
  useEffect(() => { void carica(); }, [carica]);

  const fai = async (azione: () => Promise<void>) => { setOccupato(true); try { await azione(); } catch (e) { errore(e); } finally { setOccupato(false); } };
  const salva = (q: AmbienteSdi) => fai(async () => {
    await salvaCredenzialiSdi(q, campi[q].utente.trim(), campi[q].password);
    setCampi((p) => ({ ...p, [q]: VUOTE })); await carica();
    toast({ title: "Credenziali salvate", description: "Ora usa «Prova il collegamento»." });
  });
  const cambiaAmbiente = (q: AmbienteSdi) => fai(async () => { await scegliAmbienteSdi(q); setVersoVero(false); await carica(); });
  const prova = () => fai(async () => { const u = await provaSdi(); setUtenza(u); toast({ title: "Collegamento riuscito", description: u.descrizione ?? undefined }); });

  return (
    <div className="space-y-4 max-w-3xl">
      <h2 className="font-display text-lg font-semibold">Fatture elettroniche: invio allo SDI</h2>
      <p className="text-sm text-muted-foreground">
        Le fatture confermate partono per lo SDI tramite Aruba Fatturazione Elettronica, che le firma e le conserva a norma. Ci sono due ambienti: quello di prova (DEMO), dove nulla arriva all'Agenzia delle Entrate,
        e quello vero. Ognuno ha le sue credenziali. Nel file inviato il trasmittente diventa Aruba, come richiede il loro servizio.
      </p>
      {!isAdmin ? <p className="text-sm text-muted-foreground">Questa impostazione la vede e la cambia solo l'amministratore.</p>
        : !stato ? <div className="grid place-items-center py-8"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
        : !stato.disponibile ? <p className="text-sm border-2 border-amber-600 bg-amber-50 text-amber-900 rounded-sm px-3 py-2">Il collegamento allo SDI non è ancora attivo sul server. {stato.motivo}</p>
        : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className={stato.ambiente === "produzione" ? "border-emerald-700 text-emerald-800" : "border-amber-600 text-amber-800"}>
                {stato.ambiente === "produzione" ? "Ambiente vero: le fatture arrivano all'Agenzia" : "Ambiente di prova: niente arriva all'Agenzia"}
              </Badge>
              {stato.ambiente === "prova"
                ? (versoVero
                  ? <span className="inline-flex flex-wrap items-center gap-2 text-sm">Da ora gli invii saranno veri. Confermi?<Button size="sm" disabled={occupato} onClick={() => cambiaAmbiente("produzione")}>Sì, passa al vero</Button><Button size="sm" variant="outline" onClick={() => setVersoVero(false)}>No</Button></span>
                  : <Button size="sm" variant="outline" disabled={occupato || !stato.chiave_produzione} onClick={() => setVersoVero(true)}>Passa all'ambiente vero</Button>)
                : <Button size="sm" variant="outline" disabled={occupato} onClick={() => cambiaAmbiente("prova")}>Torna all'ambiente di prova</Button>}
            </div>
            {(["prova", "produzione"] as AmbienteSdi[]).map((q) => {
              const salvate = q === "prova" ? stato.chiave_prova : stato.chiave_produzione;
              return (
                <div key={q} className="border-2 border-ink/20 rounded-sm p-3 space-y-2">
                  <p className="text-sm font-semibold">Credenziali Aruba, ambiente {NOME[q]} {salvate ? <span className="font-normal text-emerald-800">— salvate, qui le sostituisci</span> : <span className="font-normal text-amber-800">— mancanti</span>}</p>
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="w-56"><Label>Nome utente</Label><Input autoComplete="off" value={campi[q].utente} onChange={(e) => setCampi((p) => ({ ...p, [q]: { ...p[q], utente: e.target.value } }))} /></div>
                    <div className="w-56"><Label>Password</Label><Input type="password" autoComplete="new-password" value={campi[q].password} onChange={(e) => setCampi((p) => ({ ...p, [q]: { ...p[q], password: e.target.value } }))} /></div>
                    <Button disabled={occupato || !campi[q].utente.trim() || !campi[q].password} onClick={() => salva(q)}>Salva</Button>
                  </div>
                </div>
              );
            })}
            <p className="text-xs text-muted-foreground">
              Sono il nome utente e la password del pannello Aruba Fatturazione Elettronica; quelle di prova le fornisce Aruba a parte, per l'ambiente DEMO.
              Vengono conservate cifrate sul server e non si possono più rileggere, solo sostituire. Se cambi la password su Aruba, va reinserita qui.
            </p>
            <div className="border-2 border-ink/20 rounded-sm p-3 space-y-2 text-sm">
              <div className="flex flex-wrap items-center gap-3">
                <Button size="sm" variant="outline" disabled={occupato || !stato.pronto} onClick={prova}>{occupato && <Loader2 className="w-4 h-4 mr-1 animate-spin" />} Prova il collegamento</Button>
                {!stato.pronto && <span className="text-xs text-muted-foreground">Servono prima le credenziali dell'ambiente {NOME[stato.ambiente]}.</span>}
              </div>
              {utenza && (
                <p className={utenza.scaduta ? "text-destructive" : ""}>
                  Utenza Aruba: {utenza.descrizione ?? "—"} — partita IVA {utenza.partita_iva ?? "—"}{utenza.pec ? ` — ${utenza.pec}` : ""}.
                  {utenza.scaduta ? " L'abbonamento risulta scaduto." : utenza.scadenza ? ` Abbonamento valido fino al ${new Date(utenza.scadenza).toLocaleDateString("it-IT")}.` : ""}
                </p>
              )}
              <p className="text-xs text-muted-foreground">Aruba accetta un solo accesso al minuto: se la prova fallisce, aspetta un minuto prima di riprovare.</p>
            </div>
          </>
        )}
    </div>
  );
};
