import { useCallback, useEffect, useState } from "react";
import { Check, Copy, CreditCard, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import {
  PAGAMENTO_PREDEFINITO, importoDaChiedere, importoIt, indirizzoPagamento, leggiImpostazioniPagamento, leggiPagamento, metodiOfferti, nomeMetodo,
  offreCollegamento, scegliOfferta, verificaPagamento,
  type ImpostazioniPagamento, type Offerta, type RigaPagamento,
} from "@/lib/gestionale/pagamento-online";
import type { TipoDocumento } from "@/lib/gestionale/documenti";

const euro = (n: number) => `${importoIt(n)} €`;
const errore = (e: unknown) => toast({ title: "Errore", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
const numero = (t: string): number | null => { const n = Number(t.replace(/\./g, "").replace(",", ".")); return t.trim() && Number.isFinite(n) && n > 0 ? n : null; };

type Props = {
  documentoId: string; tipo: TipoDocumento; numero: number | null; daPagare: number; readOnly?: boolean;
  /** cambia ogni volta che il documento viene stampato o preparato per l'invio: il collegamento può essere appena nato */
  aggiorna?: number;
};

/**
 * Conferma d'ordine: se e per quanto offrire al cliente il collegamento per pagare online, e se ha già pagato.
 * La regola generale (soglia, PayPal) sta in Impostazioni › Servizi; qui si decide solo per questo documento.
 * Il collegamento finisce sul PDF, sull'email e sul messaggio WhatsApp quando si stampa o si invia.
 */
export const PagamentoOnlineDocumento = ({ documentoId, tipo, numero: numeroDoc, daPagare, readOnly, aggiorna = 0 }: Props) => {
  const [imp, setImp] = useState<ImpostazioniPagamento | null>(null);
  const [riga, setRiga] = useState<RigaPagamento | null>(null);
  const [offerta, setOfferta] = useState<Offerta>("auto");
  const [fisso, setFisso] = useState("");
  const [occupato, setOccupato] = useState(false);

  const carica = useCallback(async () => {
    const [i, r] = await Promise.all([leggiImpostazioniPagamento().catch(() => ({ ...PAGAMENTO_PREDEFINITO })), leggiPagamento(documentoId)]);
    setImp(i); setRiga(r);
    setOfferta(r?.offerta ?? "auto");
    setFisso(r?.importo_fisso ? String(r.importo_fisso).replace(".", ",") : "");
  }, [documentoId]);
  useEffect(() => { if (tipo === "ordine") void carica(); }, [tipo, numeroDoc, carica]);
  // dopo una stampa o un invio si rilegge solo la riga (collegamento, importo, pagato): la scelta che si sta scrivendo non si tocca
  useEffect(() => {
    if (aggiorna === 0 || tipo !== "ordine" || numeroDoc == null) return;
    let vivo = true;
    void leggiPagamento(documentoId).then((r) => { if (vivo && r) setRiga(r); });
    return () => { vivo = false; };
  }, [aggiorna, documentoId, tipo, numeroDoc]);

  // compare solo sulle conferme d'ordine numerate, e solo se il pagamento online è acceso (o c'è già qualcosa da mostrare)
  if (tipo !== "ordine" || !imp || (!imp.attivo && !riga)) return null;
  // in bozza il documento non ha ancora il numero: il collegamento non c'è, e va detto, altrimenti sembra che manchi
  if (numeroDoc == null) {
    const uscira = offreCollegamento({ tipo, numero: 0 }, daPagare, imp, "auto");
    return (
      <section className="border-2 border-dashed border-ink/25 bg-paper rounded-sm px-3 py-2 text-sm flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-semibold inline-flex items-center gap-1.5"><CreditCard className="w-4 h-4" /> Pagamento online</span>
        <span className="text-muted-foreground">
          {uscira
            ? <>Questa è una bozza: il collegamento e il QR per pagare con {metodiOfferti(imp)} compaiono sul PDF <b>dopo la conferma</b>, quando il documento prende il numero.</>
            : `Questa è una bozza. Dopo la conferma il collegamento non uscirà da solo perché il documento supera la soglia di ${euro(imp.soglia)}: potrai aggiungerlo a mano da qui.`}
        </span>
      </section>
    );
  }

  const pagato = riga?.stato === "pagato";
  const fissoN = numero(fisso);
  const siOffre = offreCollegamento({ tipo, numero: numeroDoc }, daPagare, imp, offerta);
  const importo = importoDaChiedere(daPagare, fissoN);
  const cambiato = offerta !== (riga?.offerta ?? "auto") || (fissoN ?? null) !== (riga?.importo_fisso ?? null);

  const salva = async () => {
    setOccupato(true);
    try { setRiga(await scegliOfferta(documentoId, { offerta, importoFisso: fissoN })); toast({ title: "Scelta salvata", description: "Vale dalla prossima stampa o dal prossimo invio del documento." }); }
    catch (e) { errore(e); } finally { setOccupato(false); }
  };
  const verifica = async () => {
    if (!riga) return;
    setOccupato(true);
    try {
      const esito = await verificaPagamento(riga.codice);
      await carica();
      toast(esito.pagato
        ? { title: "Pagato", description: "Stripe conferma il pagamento: l'ho registrato sul documento." }
        : { title: "Non ancora pagato", description: esito.mai_aperto ? "Il cliente non ha ancora aperto il collegamento." : "Il cliente ha aperto la pagina di pagamento ma non risulta un pagamento concluso." });
    } catch (e) { errore(e); } finally { setOccupato(false); }
  };
  const copia = async () => {
    if (!riga) return;
    try { await navigator.clipboard.writeText(indirizzoPagamento(riga.codice)); toast({ title: "Collegamento copiato" }); }
    catch { toast({ title: "Non riesco a copiare", description: indirizzoPagamento(riga.codice) }); }
  };

  return (
    <section className={`border-2 rounded-sm px-3 py-2 grid gap-2 text-sm ${pagato ? "border-emerald-700 bg-emerald-50" : "border-ink/20 bg-paper"}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-semibold inline-flex items-center gap-1.5">{pagato ? <Check className="w-4 h-4 text-emerald-700" /> : <CreditCard className="w-4 h-4" />} Pagamento online</span>
        {pagato ? (
          <span className="text-emerald-900 font-semibold">
            Pagato il {new Date(riga!.pagato_il ?? "").toLocaleDateString("it-IT")}: {euro(riga!.importo_pagato ?? 0)}{riga!.metodo ? ` con ${nomeMetodo(riga!.metodo)}` : ""}
            {(riga!.importo_pagato ?? 0) < Math.round(daPagare * 100) / 100 - 0.005 ? ` (acconto: restano ${euro(daPagare - (riga!.importo_pagato ?? 0))})` : ""}
          </span>
        ) : !imp.attivo ? (
          <span className="text-muted-foreground">Spento in Impostazioni › Servizi: sul documento esce solo l'IBAN.</span>
        ) : siOffre ? (
          <span>Sul documento esce il collegamento per pagare <b>{euro(importo)}</b>{importo < Math.round(daPagare * 100) / 100 ? " (acconto)" : ""} con {metodiOfferti(imp)}.</span>
        ) : (
          <span className="text-muted-foreground">
            {offerta === "no" ? "Tolto a mano: sul documento esce solo l'IBAN." : !(daPagare > 0) ? "Niente da pagare." : `Non esce: il documento supera la soglia di ${euro(imp.soglia)}. Sul documento resta l'IBAN.`}
          </span>
        )}
      </div>
      {!pagato && imp.attivo && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-0.5">
            <span className="text-[11px] text-muted-foreground">Su questo documento</span>
            <Select value={offerta} disabled={readOnly || occupato} onValueChange={(v) => setOfferta(v as Offerta)}>
              <SelectTrigger className="h-8 w-56"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">Come da regola (fino a {euro(imp.soglia)})</SelectItem>
                <SelectItem value="si">Sempre, anche sopra la soglia</SelectItem>
                <SelectItem value="no">Mai: solo bonifico</SelectItem>
              </SelectContent>
            </Select>
          </label>
          <label className="grid gap-0.5">
            <span className="text-[11px] text-muted-foreground">Importo da far pagare (vuoto = tutto)</span>
            <Input className="h-8 w-40" inputMode="decimal" placeholder={euro(Math.round(daPagare * 100) / 100)} value={fisso} disabled={readOnly || occupato || offerta === "no"} onChange={(e) => setFisso(e.target.value)} />
          </label>
          <Button size="sm" disabled={readOnly || occupato || !cambiato} onClick={salva}>{occupato && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}Salva</Button>
          {riga && riga.importo != null && siOffre && !cambiato && <Button size="sm" variant="outline" onClick={copia}><Copy className="w-4 h-4 mr-1" />Copia collegamento</Button>}
          {riga && riga.importo != null && <Button size="sm" variant="outline" disabled={occupato} onClick={verifica} title="Chiede a Stripe se il cliente ha pagato"><RefreshCw className="w-4 h-4 mr-1" />Verifica pagamento</Button>}
        </div>
      )}
      {!pagato && fissoN != null && fissoN >= Math.round(daPagare * 100) / 100 && offerta !== "no" && (
        <p className="text-[11px] text-amber-700">L'importo scritto non è più basso del documento: il collegamento fa pagare tutto ({euro(Math.round(daPagare * 100) / 100)}).</p>
      )}
    </section>
  );
};
