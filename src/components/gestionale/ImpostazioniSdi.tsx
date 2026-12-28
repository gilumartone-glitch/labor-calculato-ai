import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { leggiAzienda } from "@/lib/gestionale/azienda";
import { automaticoSdi, ultimoControlloSdi, type ControlloSdi, provaSdi, simulaRicevutaSdi, creditoOpenapi, salvaContoOpenapi, creditoInEsaurimento, type CreditoOpenapi, registraAziendaSdi, salvaChiaveSdi, scegliAmbienteSdi, statoSdi, type AmbienteSdi, type StatoSdi, type UtenzaSdi } from "@/lib/gestionale/sdi";

const errore = (e: unknown) => toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
const NOME: Record<AmbienteSdi, string> = { prova: "di prova (DEMO)", produzione: "vero" };
const VUOTE = { utente: "", password: "" };

/** Impostazioni › Servizi: collegamento allo SDI tramite Openapi (chiavi, ambiente, prova del collegamento e della ricezione). */
export const ImpostazioniSdi = () => {
  const { isAdmin } = usePermissions();
  const [stato, setStato] = useState<StatoSdi | null>(null);
  const [utenza, setUtenza] = useState<UtenzaSdi | null>(null);
  const [erroreProva, setErroreProva] = useState<string | null>(null);
  const [campi, setCampi] = useState<Record<AmbienteSdi, typeof VUOTE>>({ prova: VUOTE, produzione: VUOTE });
  const [occupato, setOccupato] = useState(false);
  const [versoVero, setVersoVero] = useState(false);

  const [automatico, setAutomatico] = useState<boolean | null>(null);
  const [controllo, setControllo] = useState<ControlloSdi | null>(null);
  const carica = useCallback(async () => {
    if (!isAdmin) return;
    const [s, a, c] = await Promise.all([statoSdi(), automaticoSdi(), ultimoControlloSdi()]);
    setStato(s); setAutomatico(a); setControllo(c); setUtenza(null); setErroreProva(null);
  }, [isAdmin]);
  const cambiaAutomatico = (acceso: boolean) => fai(async () => { setAutomatico(await automaticoSdi(acceso)); });
  useEffect(() => { void carica(); }, [carica]);

  const fai = async (azione: () => Promise<void>) => { setOccupato(true); try { await azione(); } catch (e) { errore(e); } finally { setOccupato(false); } };
  const [firma, setFirma] = useState(false);
  const [conservazione, setConservazione] = useState(false);
  const registra = () => fai(async () => {
    const a = await leggiAzienda();
    const u = await registraAziendaSdi({ denominazione: a.denominazione, email: a.email }, { firma, conservazione });
    setUtenza(u); toast({ title: "Azienda registrata presso Openapi" });
  });
  const salva = (q: AmbienteSdi) => fai(async () => {
    await salvaChiaveSdi(q, campi[q].password.trim());
    setCampi((p) => ({ ...p, [q]: VUOTE })); await carica();
    toast({ title: "Credenziali salvate", description: "Ora usa «Prova il collegamento»." });
  });
  const cambiaAmbiente = (q: AmbienteSdi) => fai(async () => { await scegliAmbienteSdi(q); setVersoVero(false); await carica(); });
  const [credito, setCredito] = useState<CreditoOpenapi | null>(null);
  const [contoEmail, setContoEmail] = useState("");
  const [contoChiave, setContoChiave] = useState("");
  useEffect(() => { if (isAdmin) creditoOpenapi().then(setCredito).catch(() => setCredito(null)); }, [isAdmin]);
  const salvaConto = () => fai(async () => {
    const c = await salvaContoOpenapi(contoEmail.trim(), contoChiave.trim());
    setCredito(c); setContoChiave("");
    toast(c.errore ? { title: "Accesso salvato, ma il credito non si legge", description: c.errore, variant: "destructive" } : { title: "Accesso del conto salvato", description: c.credito !== null ? `Credito attuale: ${c.credito.toLocaleString("it-IT", { style: "currency", currency: "EUR" })}` : undefined });
  });
  const simula = () => fai(async () => {
    const r = await simulaRicevutaSdi();
    toast({ title: "Fattura finta richiesta", description: `Numero ${r.numero}. Tra un minuto premi «Scarica dallo SDI» in Importa da Mexal: deve comparire.` });
  });
  const prova = () => fai(async () => {
    setUtenza(null); setErroreProva(null);
    try {
      const u = await provaSdi(); setUtenza(u);
      toast({ title: "Collegamento riuscito", description: u.descrizione ?? undefined });
    } catch (e) {
      setErroreProva(e instanceof Error ? e.message : String(e));
    }
  });

  return (
    <div className="space-y-4 max-w-3xl">
      <h2 className="font-display text-lg font-semibold">Fatture elettroniche: invio allo SDI</h2>
      <p className="text-sm text-muted-foreground">
        Le fatture confermate partono per lo SDI tramite Openapi. Ci sono due ambienti: quello di prova, dove nulla arriva all'Agenzia delle Entrate, e quello vero. Ognuno ha le sue credenziali.
      </p>
      {!isAdmin ? <p className="text-sm text-muted-foreground">Questa impostazione la vede e la cambia solo l'amministratore.</p>
        : !stato ? <div className="grid place-items-center py-8"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
        : !stato.disponibile ? <p className="text-sm border-2 border-amber-600 bg-amber-50 text-amber-900 rounded-sm px-3 py-2">Il collegamento allo SDI non è ancora attivo sul server. {stato.motivo}</p>
        : (
          <>
            <div className="border-2 border-ink/20 rounded-sm p-3 space-y-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">Intermediario:</span>
                <Badge variant="outline">Openapi</Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Openapi: si paga a consumo per ogni fattura inviata, con una chiave (token) per ambiente. L'azienda va registrata una volta presso di loro.
              </p>
            </div>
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
                  <p className="text-sm font-semibold">Chiave Openapi per lo SDI, ambiente {NOME[q]} {salvate ? <span className="font-normal text-emerald-800">— salvate, qui le sostituisci</span> : <span className="font-normal text-amber-800">— mancanti</span>}</p>
                  <div className="flex flex-wrap items-end gap-2">

                    <div className="grow max-w-xl"><Label>Chiave (token)</Label><Input type="password" autoComplete="new-password" value={campi[q].password} onChange={(e) => setCampi((p) => ({ ...p, [q]: { ...p[q], password: e.target.value } }))} /></div>
                    <Button disabled={occupato || !campi[q].password.trim()} onClick={() => salva(q)}>Salva</Button>
                  </div>
                </div>
              );
            })}
            <p className="text-xs text-muted-foreground">
              Le chiavi si creano nella console di Openapi, sezione dei token, con i permessi dell'API SDI: test.sdi.openapi.it per la prova, sdi.openapi.it per il vero. Vengono conservate cifrate sul server e non si possono più rileggere, solo sostituire.
            </p>
            <div className="border-2 border-ink/20 rounded-sm p-3 space-y-2 text-sm">
              <div className="flex flex-wrap items-center gap-3">
                <Button size="sm" variant="outline" disabled={occupato || !stato.pronto} onClick={prova}>{occupato && <Loader2 className="w-4 h-4 mr-1 animate-spin" />} Prova il collegamento</Button>
                {stato.ambiente === "prova" && <Button size="sm" variant="outline" disabled={occupato || !stato.pronto} onClick={simula} title="Solo in ambiente di prova: Openapi fa arrivare la fattura finta di un fornitore">Prova la ricezione</Button>}
                {!stato.pronto && <span className="text-xs text-muted-foreground">Servono prima le credenziali dell'ambiente {NOME[stato.ambiente]}.</span>}
              </div>
              {utenza && (
                <p className={utenza.scaduta ? "text-destructive" : ""}>
                  {utenza.descrizione ?? "—"} — partita IVA {utenza.partita_iva ?? "—"}{utenza.pec ? ` — ${utenza.pec}` : ""}.
                  {utenza.scaduta ? " L'abbonamento risulta scaduto." : utenza.scadenza ? ` Abbonamento valido fino al ${new Date(utenza.scadenza).toLocaleDateString("it-IT")}.` : ""}
                </p>
              )}
              {utenza && utenza.registrata === false && (
                <div className="flex flex-wrap items-center gap-3 border-t border-ink/10 pt-2">
                  <label className="inline-flex items-center gap-2"><input type="checkbox" checked={firma} onChange={(e) => setFirma(e.target.checked)} /> Firma digitale di Openapi (costa di più a fattura)</label>
                  <label className="inline-flex items-center gap-2"><input type="checkbox" checked={conservazione} onChange={(e) => setConservazione(e.target.checked)} /> Conservazione a norma presso Openapi (costa di più a fattura)</label>
                  <Button size="sm" disabled={occupato} onClick={registra}>Registra l'azienda</Button>
                  <span className="basis-full text-xs text-muted-foreground">Scegli bene prima di registrare nell'ambiente vero: cambiare queste due scelte dopo, presso Openapi, costa 30 €.</span>
                </div>
              )}
              {erroreProva && <p role="alert" className="text-destructive">{erroreProva}</p>}

            </div>
            <div className="border-2 border-ink/20 rounded-sm p-3 space-y-2 text-sm">
              <p className="font-semibold">Credito del conto Openapi</p>
              {credito?.configurato && credito.credito !== null && (
                <p className={creditoInEsaurimento(credito) ? "text-destructive font-semibold" : "text-emerald-800"}>
                  Credito attuale: {credito.credito.toLocaleString("it-IT", { style: "currency", currency: "EUR" })}{creditoInEsaurimento(credito) ? " — sta per finire, ricaricalo." : ""}
                </p>
              )}
              {credito?.errore && <p role="alert" className="text-destructive">{credito.errore}</p>}
              <p className="text-xs text-muted-foreground">
                Sotto {(credito?.soglia ?? 10).toLocaleString("it-IT")} € compare un avviso rosso in alto nel Gestionale, a ogni apertura. Per leggere il credito servono l'email del conto Openapi e la «API Key Prod» (in alto nella pagina dei token della console): restano cifrate sul server.
                {credito?.configurato ? " Accesso salvato: qui lo sostituisci." : " Accesso non ancora inserito."}
              </p>
              <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (contoEmail.trim() && contoChiave.trim()) salvaConto(); }}>
                <div><Label htmlFor="conto-openapi-email">Email del conto</Label><Input id="conto-openapi-email" type="email" autoComplete="off" className="w-64" value={contoEmail} onChange={(e) => setContoEmail(e.target.value)} /></div>
                <div><Label htmlFor="conto-openapi-chiave">API Key Prod</Label><Input id="conto-openapi-chiave" type="password" autoComplete="off" className="w-72" value={contoChiave} onChange={(e) => setContoChiave(e.target.value)} /></div>
                <Button size="sm" type="submit" disabled={occupato || !contoEmail.trim() || !contoChiave.trim()}>Salva</Button>
              </form>
            </div>
            <div className="border-2 border-ink/20 rounded-sm p-3 space-y-2 text-sm">
              <p className="font-semibold">Fatture dei fornitori: scarico automatico</p>
              {automatico === null ? <p className="text-muted-foreground">Non ancora attivo sul server.</p> : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className={automatico ? "border-emerald-700 text-emerald-800" : "border-amber-600 text-amber-800"}>{automatico ? "Acceso: ogni ora dalle 7 alle 20" : "Spento"}</Badge>
                    <Button size="sm" variant="outline" disabled={occupato} onClick={() => cambiaAutomatico(!automatico)}>{automatico ? "Spegni" : "Accendi"}</Button>
                  </div>
                  <p className={controllo?.errore ? "text-destructive" : "text-muted-foreground"}>
                    {controllo
                      ? `Ultimo controllo: ${new Date(controllo.eseguito_il).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} — ${controllo.errore ? `non riuscito: ${controllo.errore}` : `${controllo.trovate} negli ultimi 15 giorni, ${controllo.nuove} nuove`}${controllo.ambiente === "prova" ? " (ambiente di prova)" : ""}.`
                      : "Nessun controllo eseguito finora: parte da solo all'ora successiva, una volta inserite le credenziali."}
                  </p>
                  <p className="text-xs text-muted-foreground">Il server scarica al massimo 8 fatture nuove all'ora; entrano in archivio alla prima apertura del Gestionale. Il pulsante «Scarica dallo SDI» resta per farlo subito.</p>
                </>
              )}
            </div>
          </>
        )}
    </div>
  );
};
