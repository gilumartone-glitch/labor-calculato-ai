import { useState } from "react";
import { Truck, CheckCircle2, MapPin, Pencil } from "lucide-react";
import { toast } from "sonner";
import { ProdLayout } from "@/components/produzione/ProdLayout";
import { useProdStore } from "@/lib/produzione/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { logAction, notify, getProduzioneWriters } from "@/lib/produzione/helpers";
import { DELIVERY_LABEL, DELIVERY_NEEDS_LOGISTICA } from "@/lib/produzione/types";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CampiLuogo } from "@/components/gestionale/CampiLuogo";
import { LUOGO_VUOTO, comeLuogo, mancaNelLuogo, testoLuogo, type Luogo } from "@/lib/gestionale/destinazioni";

const CORRIERI = ["GLS", "BRT", "DHL", "TNT", "SDA", "Mezzo proprio"];

const ProdLogistica = () => {
  const { orders, refreshOrders } = useProdStore();
  const ready = orders.filter((o) => o.status === "pronto" && DELIVERY_NEEDS_LOGISTICA.includes(o.delivery));
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  /** l'ordine di cui si sta scrivendo il luogo di destinazione */
  const [luogoDi, setLuogoDi] = useState<{ id: string; code: string; luogo: Luogo } | null>(null);
  const [salvo, setSalvo] = useState(false);

  const salvaLuogo = async () => {
    if (!luogoDi) return;
    const manca = mancaNelLuogo(luogoDi.luogo);
    if (manca.length) { toast.error(`Manca ${manca.join(" e ")}`); return; }
    setSalvo(true);
    const { error } = await supabase.from("production_orders").update({ destinazione: comeLuogo(luogoDi.luogo) } as never).eq("id", luogoDi.id);
    setSalvo(false);
    if (error) { toast.error(/destinazione/i.test(error.message) ? "Il luogo di destinazione non è ancora attivo sul server." : error.message); return; }
    toast.success(`Destinazione di ${luogoDi.code} salvata`);
    setLuogoDi(null);
    refreshOrders();
  };

  const confirm = async (orderId: string) => {
    const order = orders.find((o) => o.id === orderId);
    if (!order) return;
    // Se è corriere, serve la scelta. Per spedizione/mezzo_proprio è opzionale.
    let corriere = drafts[orderId] ?? "";
    if (order.delivery === "corriere" && !corriere) { toast.error("Seleziona corriere"); return; }
    // senza un luogo non si consegna: chi ha mandato il lavoro al Flow può aver scelto «lo scelgo dopo»
    if (!comeLuogo(order.destinazione)) { toast.error("Indica prima il luogo di destinazione", { description: `${order.code}: premi «Indica destinazione».` }); return; }
    if (!corriere) corriere = order.delivery === "mezzo_proprio" ? "Mezzo proprio" : "Spedizione";
    const { error } = await supabase.from("production_orders").update({
      corriere, spedizione_at: new Date().toISOString(), status: "spedito",
    }).eq("id", orderId);
    if (error) { toast.error(error.message); return; }
    await logAction({
      action: "SPEDIZIONE_CONFERMATA", entity_type: "order", entity_id: orderId,
      detail: `${order.code} consegnato (${DELIVERY_LABEL[order.delivery]}${corriere ? " · " + corriere : ""})`,
    });
    {
      const writers = await getProduzioneWriters();
      await notify({
        userIds: writers,
        type: "ordine_pronto",
        message: `${order.code} spedito — in attesa di fatturazione`,
        order_id: order.id,
        link: "/produzione/amministrazione",
      });
    }
    toast.success("Consegna registrata · passato ad Amministrazione");
    refreshOrders();
  };

  return (
    <ProdLayout>
      <div className="p-6 space-y-4 max-w-5xl mx-auto">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.25em] text-primary">// Produzione</div>
          <h1 className="font-display text-2xl font-semibold flex items-center gap-2"><Truck className="w-6 h-6" /> Logistica</h1>
          <div className="text-[12px] text-muted-foreground mt-1">Spedizioni con corriere o mezzo proprio. I ritiri cliente passano direttamente ad Amministrazione.</div>
        </div>

        <div className="border-2 border-ink/15 rounded-sm bg-paper">
          <div className="px-3 py-2 border-b font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
            Ordini pronti da consegnare ({ready.length})
          </div>
          {ready.length === 0 ? (
            <div className="p-8 text-center text-[12px] text-muted-foreground">Nulla da consegnare</div>
          ) : (
            <ul className="divide-y">
              {ready.map((o) => (
                <li key={o.id} className="flex items-center gap-3 px-3 py-3">
                  <div className="flex-1 min-w-0">
                    <div className="font-mono text-[12px] font-bold">{o.code}</div>
                    <div className="text-[12px] text-ink/70">{o.cliente} · {o.data}</div>
                    <div className="text-[10px] font-mono uppercase tracking-wider text-primary mt-0.5">{DELIVERY_LABEL[o.delivery]}</div>
                    {(() => {
                      const luogo = comeLuogo(o.destinazione);
                      return (
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]">
                          <MapPin className={`w-3.5 h-3.5 shrink-0 ${luogo ? "text-ink/60" : "text-amber-700"}`} />
                          {luogo ? (
                            <span className="min-w-0">
                              <span className="font-semibold">{testoLuogo(luogo)}</span>
                              {(luogo.presso || luogo.telefono || luogo.note) && <span className="block text-ink/60">{[luogo.presso ? `presso ${luogo.presso}` : "", luogo.telefono ? `tel. ${luogo.telefono}` : "", luogo.note ?? ""].filter(Boolean).join(" · ")}</span>}
                            </span>
                          ) : <span className="font-semibold text-amber-700">Destinazione da scegliere</span>}
                          <Button size="sm" variant="outline" className="h-7 gap-1 text-[11px]" onClick={() => setLuogoDi({ id: o.id, code: o.code, luogo: luogo ?? { ...LUOGO_VUOTO } })}>
                            <Pencil className="w-3 h-3" />{luogo ? "Cambia" : "Indica destinazione"}
                          </Button>
                        </div>
                      );
                    })()}
                  </div>
                  {o.delivery === "corriere" && (
                    <select
                      value={drafts[o.id] ?? ""}
                      onChange={(e) => setDrafts({ ...drafts, [o.id]: e.target.value })}
                      className="h-9 px-2 border-2 border-input rounded-sm text-[11px] bg-background"
                    >
                      <option value="">Corriere…</option>
                      {CORRIERI.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  )}
                  {o.delivery === "mezzo_proprio" && (
                    <Input
                      placeholder="Autista (opz.)"
                      value={drafts[o.id] ?? ""}
                      onChange={(e) => setDrafts({ ...drafts, [o.id]: e.target.value })}
                      className="w-40 h-9 text-[11px]"
                    />
                  )}
                  <Button size="sm" onClick={() => confirm(o.id)} className="gap-1"><CheckCircle2 className="w-3.5 h-3.5" />Consegnato</Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <Dialog open={!!luogoDi} onOpenChange={(o) => { if (!o && !salvo) setLuogoDi(null); }}>
        <DialogContent className="max-w-xl">
          <DialogHeader><DialogTitle>Luogo di destinazione{luogoDi ? ` · ${luogoDi.code}` : ""}</DialogTitle></DialogHeader>
          {luogoDi && <CampiLuogo luogo={luogoDi.luogo} onChange={(l) => setLuogoDi({ ...luogoDi, luogo: l })} />}
          <DialogFooter>
            <Button variant="outline" disabled={salvo} onClick={() => setLuogoDi(null)}>Annulla</Button>
            <Button disabled={salvo} onClick={salvaLuogo}>Salva destinazione</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </ProdLayout>
  );
};

export default ProdLogistica;