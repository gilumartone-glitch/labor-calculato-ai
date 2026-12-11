import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

/**
 * La pagina che si apre dal collegamento mandato al cliente (flow.tecnofra.it/d/<codice>).
 * Non serve il login: chiede alla funzione l'indirizzo del file e ci porta subito.
 */
const DocumentoPubblico = () => {
  const { codice } = useParams<{ codice: string }>();
  const [errore, setErrore] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const { data, error } = await supabase.functions.invoke("gestionale-documento", { body: { codice } });
        if (!vivo) return;
        const indirizzo = (data as { url?: string } | null)?.url;
        if (error || !indirizzo) {
          const detto = (data as { error?: string } | null)?.error;
          setErrore(detto ?? "Questo collegamento non è più valido.");
          return;
        }
        setUrl(indirizzo);
        window.location.replace(indirizzo);
      } catch {
        if (vivo) setErrore("Non riesco a scaricare il documento. Riprova fra poco.");
      }
    })();
    return () => { vivo = false; };
  }, [codice]);

  return (
    <div className="min-h-screen grid place-items-center p-6 text-center">
      <div className="max-w-md space-y-3">
        {errore ? (
          <>
            <h1 className="text-xl font-semibold">Documento non disponibile</h1>
            <p className="text-muted-foreground">{errore}</p>
          </>
        ) : (
          <>
            <Loader2 className="w-6 h-6 animate-spin mx-auto text-muted-foreground" />
            <p className="text-muted-foreground">Sto preparando il documento…</p>
            {url && (
              <p className="text-sm">
                Se non parte da solo, <a className="underline" href={url}>scaricalo da qui</a>.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default DocumentoPubblico;
