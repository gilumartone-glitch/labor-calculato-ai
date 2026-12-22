import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import {
  PAGAMENTO_PREDEFINITO, importoIt, leggiImpostazioniPagamento, salvaAvvisoStripe, salvaChiaveStripe, salvaImpostazioniPagamento, statoStripe,
  type ImpostazioniPagamento, type StatoStripe,
} from "@/lib/gestionale/pagamento-online";

const errore = (e: unknown) => toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" });

/**
 * Impostazioni › Servizi: pagamento online delle conferme d'ordine con Stripe.
 * La chiave la scrive l'amministratore qui: viene provata, cifrata sul server e non si rilegge più.
 */
export const ImpostazioniPagamentoOnline = () => {
  const { isAdmin } = usePermissions();
  const [stato, setStato] = useState<StatoStripe | null>(null);
  const [imp, setImp] = useState<ImpostazioniPagamento>({ ...PAGAMENTO_PREDEFINITO });
  const [salvate, setSalvate] = useState<ImpostazioniPagamento>({ ...PAGAMENTO_PREDEFINITO });
  const [soglia, setSoglia] = useState("1000");
  const [chiave, setChiave] = useState("");
  const [avviso, setAvviso] = useState("");
  const [occupato, setOccupato] = useState(false);

  const carica = useCallback(async () => {
    if (!isAdmin) { setStato({ disponibile: true, attivo: false, aggiornato_il: null, di_prova: false, avviso: false, indirizzo_avviso: "" }); return; }
    const [s, i] = await Promise.all([statoStripe(), leggiImpostazioniPagamento().catch(() => ({ ...PAGAMENTO_PREDEFINITO }))]);
    setStato(s); setImp(i); setSalvate(i); setSoglia(String(i.soglia).replace(".", ","));
  }, [isAdmin]);
  useEffect(() => { void carica(); }, [carica]);
  if (!stato) return <div className="grid place-items-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;

  const sogliaN = Number(soglia.replace(/\./g, "").replace(",", "."));
  const sogliaOk = soglia.trim() !== "" && Number.isFinite(sogliaN) && sogliaN >= 0;
  const daSalvare: ImpostazioniPagamento = { ...imp, soglia: sogliaOk ? sogliaN : imp.soglia };
  const cambiate = daSalvare.attivo !== salvate.attivo || daSalvare.paypal !== salvate.paypal || daSalvare.soglia !== salvate.soglia;

  const fai = async (cosa: () => Promise<void>) => { setOccupato(true); try { await cosa(); } catch (e) { errore(e); } finally { setOccupato(false); } };
  const salvaRegola = () => fai(async () => {
    await salvaImpostazioniPagamento(daSalvare);
    setSalvate(daSalvare); setImp(daSalvare);
    toast({ title: "Regola salvata", description: daSalvare.attivo ? `Il collegamento esce sulle conferme d'ordine fino a ${importoIt(daSalvare.soglia)} €.` : "Il pagamento online è spento: sui documenti esce solo l'IBAN." });
  });
  const salvaChiave = (valore: string) => fai(async () => {
    setStato(await salvaChiaveStripe(valore)); setChiave("");
    toast({ title: valore ? "Chiave salvata" : "Chiave tolta", description: valore ? "Stripe l'ha riconosciuta." : "Senza chiave il collegamento non apre più la pagina di pagamento." });
  });
  const salvaAvviso = (valore: string) => fai(async () => { setStato(await salvaAvvisoStripe(valore)); setAvviso(""); toast({ title: valore ? "Avviso salvato" : "Avviso tolto" }); });

  return (
    <div className="space-y-4 max-w-3xl">
      <h2 className="font-display text-lg font-semibold">Pagamento online delle conferme d'ordine (Stripe)</h2>
      <p className="text-sm text-muted-foreground">
        Sulla conferma d'ordine, sotto l'IBAN, compare un collegamento con codice QR per pagare con carta, Google Pay, Apple Pay e, se lo accendi, PayPal.
        Lo stesso collegamento va nell'email e nel messaggio WhatsApp. Ogni pagamento ha la commissione di Stripe: per questo sopra la soglia resta il solo bonifico,
        salvo che tu lo forzi sul singolo documento. Klarna non viene offerto.
      </p>
      {!isAdmin ? <p className="text-sm text-muted-foreground">Questa impostazione la vede e la cambia solo l'amministratore.</p> : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className={stato.attivo ? "border-emerald-700 text-emerald-800" : "border-amber-600 text-amber-800"}>
              {stato.attivo ? `Chiave di Stripe salvata il ${new Date(stato.aggiornato_il ?? "").toLocaleDateString("it-IT")}` : "Nessuna chiave di Stripe: il collegamento non funziona"}
            </Badge>
            {stato.attivo && stato.di_prova && <Badge variant="outline" className="border-amber-600 text-amber-800">Chiave di PROVA: i pagamenti non sono veri</Badge>}
            {stato.attivo && <Badge variant="outline" className={stato.avviso ? "border-emerald-700 text-emerald-800" : ""}>{stato.avviso ? "Avviso automatico attivo" : "Avviso automatico non configurato"}</Badge>}
          </div>
          {!stato.disponibile && <p className="text-sm border-2 border-amber-600 bg-amber-50 text-amber-900 rounded-sm px-3 py-2">{stato.motivo ?? "Il servizio non è ancora attivo sul server."}</p>}

          <div className="grid gap-3 border-2 border-ink/20 rounded-sm p-3">
            <label className="flex items-center gap-2 text-sm"><Switch checked={imp.attivo} disabled={occupato} onCheckedChange={(v) => setImp({ ...imp, attivo: v })} /> Mostra il collegamento sulle conferme d'ordine</label>
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <Label>Fino a quale importo (€)</Label>
                <Input className="w-40" inputMode="decimal" value={soglia} disabled={occupato} onChange={(e) => setSoglia(e.target.value)} />
              </div>
              <label className="flex items-center gap-2 text-sm pb-2"><Switch checked={imp.paypal} disabled={occupato} onCheckedChange={(v) => setImp({ ...imp, paypal: v })} /> Offri anche PayPal</label>
              <Button disabled={occupato || !cambiate || !sogliaOk} onClick={salvaRegola}>{occupato && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}Salva regola</Button>
            </div>
            <p className="text-xs text-muted-foreground">
              PayPal va prima attivato sul tuo account Stripe (Impostazioni › Metodi di pagamento › PayPal: è una richiesta che Stripe e PayPal approvano, può volerci del tempo).
              Finché non è attivo, il collegamento apre comunque la pagina con la sola carta.
            </p>
            {imp.attivo && !stato.attivo && <p className="text-xs font-semibold text-amber-700">Acceso ma senza chiave: il collegamento uscirebbe sui documenti senza poter aprire il pagamento. Inserisci prima la chiave.</p>}
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <div className="grow max-w-xl">
              <Label>{stato.attivo ? "Nuova chiave segreta (sostituisce quella salvata)" : "Chiave segreta di Stripe (comincia con sk_live_ o rk_live_)"}</Label>
              <Input type="password" autoComplete="new-password" value={chiave} disabled={!stato.disponibile} onChange={(e) => setChiave(e.target.value)} />
            </div>
            <Button disabled={occupato || !chiave.trim() || !stato.disponibile} onClick={() => salvaChiave(chiave)}>Salva chiave</Button>
            {stato.attivo && <Button variant="outline" disabled={occupato} onClick={() => salvaChiave("")}>Togli chiave</Button>}
          </div>
          <p className="text-xs text-muted-foreground">
            Si crea nel pannello di Stripe › Sviluppatori › Chiavi API. Meglio una chiave con restrizioni (rk_live_) che abbia solo «Checkout Sessions: scrittura» e «PaymentIntents: lettura»:
            se finisse in mani sbagliate non potrebbe fare altro. Viene conservata cifrata sul server e non si può più rileggere, solo sostituire o togliere.
          </p>

          {stato.attivo && (
            <div className="grid gap-2 border-2 border-ink/20 rounded-sm p-3">
              <p className="text-sm font-semibold">Avviso automatico di pagamento (facoltativo, consigliato)</p>
              <p className="text-xs text-muted-foreground">
                Senza avviso il documento si segna «pagato» quando il cliente torna dalla pagina di pagamento, o quando premi «Verifica pagamento» sul documento.
                Con l'avviso lo segna Stripe da solo anche se il cliente chiude la pagina. Nel pannello di Stripe › Sviluppatori › Webhook aggiungi una destinazione con questo indirizzo
                e l'evento <code>checkout.session.completed</code>, poi incolla qui il «segreto della firma» (comincia con whsec_).
              </p>
              {stato.indirizzo_avviso && <code className="text-xs break-all bg-muted px-2 py-1 rounded-sm">{stato.indirizzo_avviso}</code>}
              <div className="flex flex-wrap items-end gap-2">
                <div className="grow max-w-xl">
                  <Label>{stato.avviso ? "Nuovo segreto della firma" : "Segreto della firma (whsec_…)"}</Label>
                  <Input type="password" autoComplete="new-password" value={avviso} onChange={(e) => setAvviso(e.target.value)} />
                </div>
                <Button disabled={occupato || !avviso.trim()} onClick={() => salvaAvviso(avviso)}>Salva</Button>
                {stato.avviso && <Button variant="outline" disabled={occupato} onClick={() => salvaAvviso("")}>Togli</Button>}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
