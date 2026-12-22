import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { CheckCircle2, Loader2 } from "lucide-react";
import { apriPagamento, esitoPagamento, importoIt, type EsitoPubblico } from "@/lib/gestionale/pagamento-online";

const euro = (n: number) => `${importoIt(n)} €`;

/**
 * La pagina che si apre dal collegamento di pagamento sul documento (flow.tecnofra.it/paga/<codice>).
 * Non serve il login: chiede alla funzione di aprire la pagina di pagamento di Stripe e ci porta subito.
 * Al ritorno da Stripe (`?esito=ok&s=…`) chiede conferma alla funzione, che lo legge da Stripe: qui non si decide niente.
 */
const PagaOnline = () => {
  const { codice = "" } = useParams<{ codice: string }>();
  const [parametri] = useSearchParams();
  const esito = parametri.get("esito");
  const sessione = parametri.get("s") ?? "";
  const [stato, setStato] = useState<EsitoPubblico | null>(null);
  const [errore, setErrore] = useState<string | null>(null);
  const [giro, setGiro] = useState(0);

  useEffect(() => {
    let vivo = true;
    setErrore(null);
    (async () => {
      try {
        // tornato da Stripe dopo aver pagato: si conferma; altrimenti (primo arrivo, o «riprova») si apre la pagina di pagamento
        const dati = esito === "ok" && sessione ? await esitoPagamento(codice, sessione) : esito === "annullato" && giro === 0 ? null : await apriPagamento(codice);
        if (!vivo) return;
        if (!dati) { setStato({ descrizione: null, importo: 0, pagato: false, pagato_il: null, importo_pagato: null }); return; }
        setStato(dati);
        if (!dati.pagato && dati.url) window.location.replace(dati.url);
      } catch (e) {
        if (vivo) setErrore(e instanceof Error ? e.message : "Non riesco ad aprire il pagamento. Riprova fra poco.");
      }
    })();
    return () => { vivo = false; };
  }, [codice, esito, sessione, giro]);

  const annullato = esito === "annullato" && giro === 0;
  return (
    <div className="min-h-screen grid place-items-center p-6 text-center">
      <div className="max-w-md space-y-3">
        {errore ? (
          <>
            <h1 className="text-xl font-semibold">Pagamento non disponibile</h1>
            <p className="text-muted-foreground">{errore}</p>
          </>
        ) : stato?.pagato ? (
          <>
            <CheckCircle2 className="w-10 h-10 mx-auto text-emerald-700" />
            <h1 className="text-xl font-semibold">Pagamento ricevuto</h1>
            <p className="text-muted-foreground">
              {stato.descrizione ? `${stato.descrizione}: ` : ""}{euro(stato.importo_pagato ?? stato.importo)}
              {stato.pagato_il ? `, il ${new Date(stato.pagato_il).toLocaleDateString("it-IT")}` : ""}. Grazie.
            </p>
          </>
        ) : annullato || (stato && esito === "ok") ? (
          <>
            <h1 className="text-xl font-semibold">{annullato ? "Pagamento non completato" : "Pagamento in attesa di conferma"}</h1>
            <p className="text-muted-foreground">
              {annullato ? "Non è stato addebitato nulla. Puoi riprovare quando vuoi, oppure pagare con il bonifico indicato sul documento."
                : "Il pagamento non risulta ancora confermato. Se hai appena pagato, ricarica questa pagina fra un minuto."}
            </p>
            {annullato && <button type="button" className="underline text-sm" onClick={() => setGiro((g) => g + 1)}>Riprova a pagare</button>}
          </>
        ) : (
          <>
            <Loader2 className="w-6 h-6 animate-spin mx-auto text-muted-foreground" />
            <p className="text-muted-foreground">Apro la pagina di pagamento…</p>
            {stato?.url && <p className="text-sm">Se non parte da sola, <a className="underline" href={stato.url}>aprila da qui</a>.</p>}
          </>
        )}
      </div>
    </div>
  );
};

export default PagaOnline;
