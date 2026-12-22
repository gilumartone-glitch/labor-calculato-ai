import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { useAuth } from "@/hooks/useAuth";
import { cercaClientiPreventivo, type Anagrafica } from "@/lib/gestionale/documenti";
import { emailCliente } from "@/lib/gestionale/email-documento";
import { usePermissions } from "@/hooks/usePermissions";
import { AnagraficaDialog } from "./AnagraficheTab";

/**
 * Scelta di un cliente dall'unico archivio del Gestionale (inclusi quelli importati da Mexal).
 * Cerca nel database per nome, codice, codice Mexal, partita IVA o email. Il pulsante che apre
 * l'elenco lo passa chi lo usa (`children`), così sta sia nel preventivo sia sulla scheda.
 * Se il cliente non c'è lo si aggiunge da qui, con la scheda completa del Gestionale (la stessa di
 * Clienti e fornitori, compilazione dalla partita IVA compresa): appena salvato risulta scelto.
 */
export const SceltaCliente = ({ sceltoId, onScegli, children, align = "start" }: {
  sceltoId: string | null;
  onScegli: (cliente: Anagrafica) => void;
  /** Il pulsante che apre l'elenco. */
  children: ReactNode;
  align?: "start" | "center" | "end";
}) => {
  const { user } = useAuth();
  const [aperto, setAperto] = useState(false);
  const [cerca, setCerca] = useState("");
  const [nuovo, setNuovo] = useState<string | null>(null);
  const { can } = usePermissions();
  const puoAggiungere = can("gestionale", "write");
  const apriNuovo = () => { setNuovo(cerca.trim()); setAperto(false); };
  const clienti = useQuery({
    queryKey: ["gest-clienti-preventivo", user?.id, cerca],
    queryFn: () => cercaClientiPreventivo(cerca),
    enabled: !!user && aperto,
  });
  return (
    <>
    <Popover open={aperto} onOpenChange={setAperto}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent className="p-0 w-[420px] max-w-[calc(100vw-2rem)]" align={align}>
        <Command shouldFilter={false}>
          <CommandInput value={cerca} onValueChange={setCerca} placeholder="Cerca nome, codice Mexal, partita IVA o email…" />
          <CommandList>
            {clienti.isFetching ? <p className="p-3 text-sm text-muted-foreground">Cerco nell'archivio clienti…</p>
              : clienti.isError ? <p role="alert" className="p-3 text-sm text-destructive">Non riesco a leggere i clienti. <Button size="sm" variant="outline" onClick={() => void clienti.refetch()}>Riprova</Button></p>
              : <CommandEmpty>{puoAggiungere ? "Nessun cliente trovato: aggiungilo qui sotto." : "Nessun cliente trovato: aggiungilo in Gestionale › Clienti e fornitori."}</CommandEmpty>}
            <CommandGroup>
              {!clienti.isFetching && !clienti.isError && (clienti.data?.clienti ?? []).map((a) => (
                <CommandItem key={a.id} value={a.id} onSelect={() => { onScegli(a); setAperto(false); }}>
                  <Check className={`w-4 h-4 mr-1 ${a.id === sceltoId ? "opacity-100" : "opacity-0"}`} />
                  <span className="min-w-0 flex-1"><span className="block truncate">{a.ragione_sociale}</span><span className="block truncate text-xs text-muted-foreground">{[a.codice_mexal ? `Mexal ${a.codice_mexal}` : null, emailCliente(a)].filter(Boolean).join(" · ")}</span></span>
                  <span className="ml-auto pl-2 font-mono text-xs text-muted-foreground">{a.partita_iva ?? a.codice}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
          {(clienti.data?.totale ?? 0) > 50 && <p className="p-2 text-xs text-muted-foreground border-t">Primi 50 di {clienti.data!.totale} clienti: scrivi per cercare in tutto l'archivio.</p>}
          {puoAggiungere && (
            <div className="border-t p-1.5">
              <Button type="button" size="sm" variant="outline" className="w-full justify-start" onClick={apriNuovo}>
                <UserPlus className="w-4 h-4 mr-1.5" /> Nuovo cliente{cerca.trim() ? `: «${cerca.trim()}»` : ""}
              </Button>
            </div>
          )}
        </Command>
      </PopoverContent>
    </Popover>
    <AnagraficaDialog open={nuovo !== null} anagrafica={null} predefinito="cliente" nomeIniziale={nuovo ?? ""}
      onOpenChange={(o) => { if (!o) setNuovo(null); }}
      onSaved={(a) => { setNuovo(null); setCerca(""); void clienti.refetch(); onScegli(a); }} />
    </>
  );
};
