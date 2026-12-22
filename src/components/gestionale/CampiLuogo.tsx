import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CampiCitta } from "./CampiCitta";
import type { Luogo } from "@/lib/gestionale/destinazioni";

/**
 * I campi di un luogo di destinazione: nome del posto, a chi consegnare, via, CAP/città/provincia (che si compilano
 * l'uno dall'altro), telefono e note per chi consegna. Tutti campi normali: si percorrono con Tab e Invio.
 */
export const CampiLuogo = ({ luogo, onChange, conNome = true }: { luogo: Luogo; onChange: (l: Luogo) => void; conNome?: boolean }) => {
  const testo = (v: string) => (v.trim() === "" ? null : v);
  return (
    <div className="grid gap-2">
      {conNome && (
        <div className="grid grid-cols-2 gap-3">
          <div><Label>Nome del luogo</Label><Input value={luogo.nome} placeholder="es. Teatro Bellini, Magazzino" onChange={(e) => onChange({ ...luogo, nome: e.target.value })} /></div>
          <div><Label>Presso / a chi consegnare</Label><Input value={luogo.presso ?? ""} onChange={(e) => onChange({ ...luogo, presso: testo(e.target.value) })} /></div>
        </div>
      )}
      <div><Label>Indirizzo</Label><Input value={luogo.indirizzo} placeholder="via e numero" onChange={(e) => onChange({ ...luogo, indirizzo: e.target.value })} /></div>
      <CampiCitta cap={luogo.cap} citta={luogo.citta} provincia={luogo.provincia} italia={(luogo.nazione || "IT").toUpperCase() === "IT"} onChange={(p) => onChange({ ...luogo, ...p })} />
      <div className="grid grid-cols-4 gap-3">
        <div><Label>Nazione</Label><Input value={luogo.nazione} maxLength={2} onChange={(e) => onChange({ ...luogo, nazione: e.target.value.toUpperCase() })} /></div>
        <div><Label>Telefono</Label><Input value={luogo.telefono ?? ""} onChange={(e) => onChange({ ...luogo, telefono: testo(e.target.value) })} /></div>
        <div className="col-span-2"><Label>Note per chi consegna</Label><Input value={luogo.note ?? ""} placeholder="orari, scarico, piano…" onChange={(e) => onChange({ ...luogo, note: testo(e.target.value) })} /></div>
      </div>
    </div>
  );
};
