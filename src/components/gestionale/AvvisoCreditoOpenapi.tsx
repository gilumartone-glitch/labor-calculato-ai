import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { creditoInEsaurimento, creditoOpenapi, type CreditoOpenapi } from "@/lib/gestionale/sdi";

const euro = (n: number) => n.toLocaleString("it-IT", { style: "currency", currency: "EUR" });

/** In alto nel Gestionale: compare solo quando il credito del conto Openapi sta per finire. */
export function AvvisoCreditoOpenapi() {
  const [c, setC] = useState<CreditoOpenapi | null>(null);
  useEffect(() => {
    let vivo = true;
    creditoOpenapi().then((r) => { if (vivo) setC(r); }).catch(() => { /* senza risposta non si avvisa */ });
    return () => { vivo = false; };
  }, []);
  if (!creditoInEsaurimento(c) || !c || c.credito === null) return null;
  return (
    <div role="alert" className="mb-4 flex items-start gap-2 rounded-sm border-2 border-destructive bg-destructive/10 px-3 py-2 text-sm text-destructive">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <p>
        <strong>Il credito Openapi sta per finire: restano {euro(c.credito)}.</strong> Ricaricalo dalla console di Openapi: a credito esaurito le fatture non partono, quelle dei fornitori non arrivano e l'account viene sospeso.
      </p>
    </div>
  );
}
