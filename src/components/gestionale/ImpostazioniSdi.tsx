import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { leggiAzienda } from "@/lib/gestionale/azienda";
import type { DatiAzienda } from "@/lib/gestionale/fattura-pa";
import { aziendaSdi, registraAziendaSdi, salvaChiaveSdi, scegliAmbienteSdi, statoSdi, type AmbienteSdi, type AziendaSdi, type StatoSdi } from "@/lib/gestionale/sdi";

const errore = (e: unknown) => toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
const NOME: Record<AmbienteSdi, string> = { prova: "di prova", produzione: "vero" };

/** Impostazioni › Servizi: collegamento allo SDI tramite Openapi (chiavi, ambiente, registrazione dell'azienda). */
export const ImpostazioniSdi = () => {
  const { isAdmin } = usePermissions();
  const [stato, setStato] = useState<StatoSdi | null>(null);
  const [azienda, setAzienda] = useState<DatiAzienda | null>(null);
  const [presso, setPresso] = useState<AziendaSdi | null>(null);
  const [chiavi, setChiavi] = useState<Record<AmbienteSdi, string>>({ prova: "", produzione: "" });
  const [occupato, setOccupato] = useState(false);
  const [versoVero, setVersoVero] = useState(false);
  const [conservazione, setConservazione] = useState(false);
  const [firma, setFirma] = useState(false);

  const carica = useCallback(async () => {
    if (!isAdmin) return;
    const [s, a] = await Promise.all([statoSdi(), leggiAzienda().catch(() => null)]);
    setStato(s); setAzienda(a); setPresso(null);
  }, [isAdmin]);
  useEffect(() => { void carica(); }, [carica]);

  const fai = async (azione: () => Promise<void>) => { setOccupato(true); try { await azione(); } catch (e) { errore(e); } finally { setOccupato(false); } };
  const salvaChiave = (quale: AmbienteSdi) => fai(async () => {
    await salvaChiaveSdi(quale, chiavi[quale].trim());
    setChiavi((p) => ({ ...p, [quale]: "" })); await carica();
    toast({ title: "Chiave salvata", description: "Ora usa «Prova il collegamento»." });
  });
  const cambiaAmbiente = (quale: AmbienteSdi) => fai(async () => { await scegliAmbienteSdi(quale); setVersoVero(false); await carica(); });
  const prova = () => fai(async () => {
    if (!azienda) throw new Error("Compila prima Impostazioni › Dati azienda.");
    const r = await aziendaSdi(azienda); setPresso(r);
    toast({ title: "Collegamento riuscito", description: r.registrata ? "L'azienda è già registrata presso Openapi." : "La chiave funziona. L'azienda è ancora da registrare." });
  });
  const registra = () => fai(async () => {
    if (!azienda) throw new Error("Compila prima Impostazioni › Dati azienda.");
    await registraAziendaSdi(azienda, { firma, conservazione });
    setPresso(await aziendaSdi(azienda));
    toast({ title: "Azienda registrata presso Openapi" });
  });

  return (
    <div className="space-y-4 max-w-3xl">
      <h2 className="font-display text-lg font-semibold">Fatture elettroniche: invio allo SDI</h2>
      <p className="text-sm text-muted-foreground">
        Le fatture confermate partono per lo SDI tramite Openapi, intermediario accreditato. Ci sono due ambienti: quello di prova, dove si può inviare senza che nulla arrivi all'Agenzia delle Entrate,
        e quello vero. Ognuno ha la sua chiave. Ogni invio vero è una chiamata a pagamento sul conto Openapi.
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
              const salvata = q === "prova" ? stato.chiave_prova : stato.chiave_produzione;
              return (
                <div key={q} className="flex flex-wrap items-end gap-2">
                  <div className="grow max-w-xl">
                    <Label>Chiave (token) Openapi per lo SDI, ambiente {NOME[q]} {salvata ? "— salvata, qui la sostituisci" : "— mancante"}</Label>
                    <Input type="password" autoComplete="new-password" value={chiavi[q]} onChange={(e) => setChiavi((p) => ({ ...p, [q]: e.target.value }))} />
                  </div>
                  <Button disabled={occupato || !chiavi[q].trim()} onClick={() => salvaChiave(q)}>Salva chiave</Button>
                </div>
              );
            })}
            <p className="text-xs text-muted-foreground">
              Le chiavi si creano nella console di Openapi, sezione dei token, abilitate per l'API «SDI» (sdi.openapi.it per il vero, test.sdi.openapi.it per la prova).
              Vengono conservate cifrate sul server e non si possono più rileggere, solo sostituire.
            </p>
            <div className="border-2 border-ink/20 rounded-sm p-3 space-y-2 text-sm">
              <p className="font-semibold">Azienda presso Openapi (ambiente {NOME[stato.ambiente]})</p>
              <p className="text-muted-foreground">{azienda?.partita_iva ? `${azienda.denominazione} — partita IVA ${azienda.partita_iva} — ${azienda.email || "email mancante"}` : "Dati azienda non compilati."}</p>
              {presso && <p>{presso.registrata ? `Registrata${presso.firma ? ", con firma" : ", senza firma"}${presso.conservazione ? ", con conservazione a norma" : ", senza conservazione a norma"}.` : "Non ancora registrata."}</p>}
              <div className="flex flex-wrap items-center gap-3">
                <Button size="sm" variant="outline" disabled={occupato || !stato.pronto} onClick={prova}>{occupato && <Loader2 className="w-4 h-4 mr-1 animate-spin" />} Prova il collegamento</Button>
                {presso && !presso.registrata && (
                  <>
                    <label className="inline-flex items-center gap-2"><input type="checkbox" checked={firma} onChange={(e) => setFirma(e.target.checked)} /> Firma digitale di Openapi (costa di più a fattura)</label>
                    <label className="inline-flex items-center gap-2"><input type="checkbox" checked={conservazione} onChange={(e) => setConservazione(e.target.checked)} /> Conservazione a norma presso Openapi (costa di più a fattura)</label>
                    <span className="basis-full text-xs text-muted-foreground">Scegli bene prima di registrare nell'ambiente vero: cambiare queste due scelte dopo, presso Openapi, costa 30 €.</span>
                    <Button size="sm" disabled={occupato} onClick={registra}>Registra l'azienda</Button>
                  </>
                )}
              </div>
              {!stato.pronto && <p className="text-xs text-muted-foreground">Serve prima la chiave dell'ambiente {NOME[stato.ambiente]}.</p>}
            </div>
          </>
        )}
    </div>
  );
};
