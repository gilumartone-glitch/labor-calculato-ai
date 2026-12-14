import { useRef, useState } from "react";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { toast } from "@/hooks/use-toast";
import { preparaLogoEmail, salvaLogoEmail } from "@/lib/gestionale/logo-email";

export const LogoFirmaEmail = ({ indirizzo, logo, disabled, onSaved }: {
  indirizzo: string; logo: string; disabled: boolean; onSaved: () => Promise<void>;
}) => {
  const input = useRef<HTMLInputElement>(null);
  const [occupato, setOccupato] = useState(false);
  const salva = async (file: File | null) => {
    if (disabled || occupato) return;
    setOccupato(true);
    try {
      await salvaLogoEmail(indirizzo, file ? await preparaLogoEmail(file) : "");
      await onSaved();
      toast({ title: file ? "Logo salvato" : "Logo rimosso dalla firma" });
    } catch (e) { toast({ title: "Logo non salvato", description: e instanceof Error ? e.message : String(e), variant: "destructive" }); }
    finally { setOccupato(false); if (input.current) input.current.value = ""; }
  };
  return <div className="space-y-2">
    <Label>Logo azienda</Label>
    {logo && <img src={logo} alt={`Logo della firma di ${indirizzo}`} className="max-w-full w-auto h-auto max-h-28 object-contain object-left" />}
    <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" aria-label={`Carica logo per ${indirizzo}`} className="hidden"
      disabled={disabled || occupato} onChange={(e) => { const file = e.target.files?.[0]; if (file) void salva(file); }} />
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" disabled={disabled || occupato} onClick={() => input.current?.click()}>
        {occupato ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <ImagePlus className="w-4 h-4 mr-1" />} {logo ? "Cambia logo" : "Carica logo"}
      </Button>
      {logo && <Button size="sm" variant="ghost" disabled={disabled || occupato} onClick={() => void salva(null)}><Trash2 className="w-4 h-4 mr-1" /> Rimuovi logo</Button>}
    </div>
  </div>;
};