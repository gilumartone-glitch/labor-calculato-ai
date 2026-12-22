import { useEffect, useMemo, useState } from "react";
import { Label } from "@/components/ui/label";
import { CampiLuogo } from "./CampiLuogo";
import { leggiCliente, type Anagrafica } from "@/lib/gestionale/documenti";
import { LUOGO_VUOTO, elencoDestinazioni, luogoDaSede, testoLuogo, type Destinazione, type Luogo } from "@/lib/gestionale/destinazioni";

export type SceltaLuogo = {
  /** il luogo scelto o scritto; null se non c'è ancora */
  luogo: Luogo | null;
  /** «lo scelgo dopo»: lo indicherà la Logistica */
  dopo: boolean;
  /** indirizzo scritto a mano da salvare fra quelli del cliente */
  salva: boolean;
};

/**
 * Il luogo di destinazione di un lavoro che va al Flow: uno degli indirizzi di spedizione del cliente, la sua sede,
 * un indirizzo scritto al momento, oppure «Lo scelgo dopo». Sono pulsanti di scelta veri: ci si arriva con Tab e
 * si scorre con le frecce.
 */
export const SceltaDestinazione = ({ clienteId, scelta, onChange }: { clienteId: string | null; scelta: SceltaLuogo; onChange: (s: SceltaLuogo) => void }) => {
  const [salvate, setSalvate] = useState<Destinazione[]>([]);
  const [cliente, setCliente] = useState<Anagrafica | null>(null);
  /** quale voce è segnata: l'id di un indirizzo salvato, «sede», «altro», «dopo», oppure niente */
  const [voce, setVoce] = useState<string>(scelta.dopo ? "dopo" : scelta.luogo ? "altro" : "");
  const [altro, setAltro] = useState<Luogo>(scelta.luogo ?? { ...LUOGO_VUOTO });

  useEffect(() => {
    let vivo = true;
    setSalvate([]); setCliente(null);
    if (!clienteId) return;
    void Promise.all([elencoDestinazioni(clienteId), leggiCliente(clienteId).catch(() => null)]).then(([d, a]) => {
      if (!vivo) return;
      setSalvate(d); setCliente(a);
      // l'indirizzo predefinito del cliente arriva già scelto, se non si è ancora deciso niente
      const predefinita = d.find((x) => x.predefinita);
      if (predefinita && !scelta.dopo && !scelta.luogo) { setVoce(predefinita.id); onChange({ luogo: predefinita, dopo: false, salva: false }); }
    });
    return () => { vivo = false; };
  }, [clienteId]); // eslint-disable-line react-hooks/exhaustive-deps

  const sede = useMemo(() => luogoDaSede(cliente), [cliente]);
  const scegli = (v: string) => {
    setVoce(v);
    if (v === "dopo") onChange({ luogo: null, dopo: true, salva: false });
    else if (v === "sede") onChange({ luogo: sede, dopo: false, salva: false });
    else if (v === "altro") onChange({ luogo: altro.indirizzo.trim() ? altro : null, dopo: false, salva: scelta.salva });
    else onChange({ luogo: salvate.find((x) => x.id === v) ?? null, dopo: false, salva: false });
  };
  const riga = (v: string, titolo: string, sotto?: string) => (
    <label key={v} className={`flex items-start gap-2 rounded-sm border-2 px-2.5 py-1.5 cursor-pointer text-sm ${voce === v ? "border-primary bg-primary/5" : "border-ink/15 hover:bg-muted"}`}>
      <input type="radio" name="destinazione-flow" className="mt-1" checked={voce === v} onChange={() => scegli(v)} />
      <span className="min-w-0"><span className="font-semibold">{titolo}</span>{sotto && <span className="block text-xs text-muted-foreground">{sotto}</span>}</span>
    </label>
  );

  return (
    <div className="grid gap-1.5">
      <Label>Luogo di destinazione</Label>
      <div role="radiogroup" aria-label="Luogo di destinazione" className="grid gap-1.5">
        {salvate.map((d) => riga(d.id, `${d.nome}${d.predefinita ? " (predefinito)" : ""}`, testoLuogo({ ...d, nome: "" }) + (d.presso ? ` · presso ${d.presso}` : "")))}
        {sede && riga("sede", "Sede del cliente", testoLuogo({ ...sede, nome: "" }))}
        {riga("altro", "Un altro indirizzo", "lo scrivo adesso")}
        {riga("dopo", "Lo scelgo dopo", "lo indicherà la Logistica quando il lavoro sarà terminato")}
      </div>
      {voce === "altro" && (
        <div className="grid gap-2 border-2 border-ink/15 rounded-sm p-2.5">
          <CampiLuogo luogo={altro} onChange={(l) => { setAltro(l); onChange({ luogo: l.indirizzo.trim() ? l : null, dopo: false, salva: scelta.salva }); }} />
          {clienteId && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={scelta.salva} onChange={(e) => onChange({ ...scelta, luogo: altro.indirizzo.trim() ? altro : null, dopo: false, salva: e.target.checked })} />
              Salvalo fra gli indirizzi di spedizione del cliente
            </label>
          )}
        </div>
      )}
      {!clienteId && <p className="text-xs text-muted-foreground">Sulla scheda non c'è un cliente dell'archivio: puoi scrivere l'indirizzo qui, ma non proporre quelli salvati.</p>}
    </div>
  );
};
