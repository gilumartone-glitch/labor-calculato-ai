import { useEffect, useMemo, useRef, useState } from "react";
import { leggiClienteScheda } from "@/lib/scheda-cliente";
import { SceltaDestinazione, type SceltaLuogo } from "@/components/gestionale/SceltaDestinazione";
import { comeLuogo, controllaDestinazione, salvaDestinazione } from "@/lib/gestionale/destinazioni";
import { Workflow, Loader2, PackageCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { documentiCorrenti, documentiDellaScheda, numeroConData, ordineDaPreventivo, type DocumentoScheda } from "@/lib/gestionale/da-progettazione";
import { usePermissions } from "@/hooks/usePermissions";
import { confermaDocumento, numeroDocumento } from "@/lib/gestionale/documenti";
import { ascoltaOrdinePronto, avvisaDocumentiScheda, chiediDocumentoCliente, prendiLancioFlow, schedaAttivaId } from "@/lib/apri-documento-cliente";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { PlanningCalendarMini } from "@/components/calculator/PlanningCalendarMini";

import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useLocalStorageState } from "@/hooks/useLocalStorageState";
import { CommessaPriorita, CommessaReparto } from "@/components/flow/types";
import { ProdDept, ProdPriority, SUB_DEPT_SUFFIX, PRIORITY_LABEL, DEPT_LABEL, toMacroDept } from "@/lib/produzione/types";
import {
  nextOrderCode,
  subCode,
  logAction,
  notify,
  getProduzioneWriters,
  throwFlowError,
  describeFlowLaunchError,
  readFlowLaunchDebug,
} from "@/lib/produzione/helpers";
import { ConfirmToWarehouseDialog, WarehouseConfirmData } from "@/components/produzione/ConfirmToWarehouseDialog";
import { inferProdDeptsFromSnapshot } from "@/lib/produzione/snapshot";
import { extractMaterialsFromSnapshot } from "@/lib/produzione/snapshot-materials";
import { filterSnapshotBySubProject } from "@/lib/produzione/subProjectFilter";
import { inferProdTasksFromSnapshot, suggestBlockerTask, type ProdTask } from "@/lib/produzione/prodTasks";
import { ContactSelect } from "@/components/produzione/ContactSelect";


const REPARTO_TO_PROD: Record<CommessaReparto, ProdDept> = {
  tappezzeria: "tappezzeria",
  stampa: "stampa",
  falegnameria: "falegnameria",
  amministrazione: "altro",
  acquisti: "acquisti",
  logistica: "altro",
  generale: "altro",
  progettazione: "progettazione",
  lavorazione: "laboratorio",
  vendite: "vendite",
  montaggi: "altro",
};
const PRIO_TO_PROD: Record<CommessaPriorita, ProdPriority> = {
  bassa: "normale",
  media: "normale",
  alta: "urgente",
};

type Snapshot = Record<string, unknown>;

const readDesignState = (): Record<string, unknown> => {
  try {
    const raw = localStorage.getItem("officina:state");
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

const todayIsoLocal = () => {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

/** Restituisce true se per la draft attiva esiste contenuto nel modulo Montaggi. */
const hasMontaggiContentForActiveDraft = (): boolean => {
  try {
    const draftId = localStorage.getItem("officina:active-draft");
    if (!draftId) return false;
    const raw = localStorage.getItem(`officina:montaggi-module:v2:${draftId}`);
    if (!raw) return false;
    const p = JSON.parse(raw);
    return (p?.labor?.length ?? 0) > 0
      || (p?.materials?.length ?? 0) > 0
      || (p?.tools?.length ?? 0) > 0
      || (p?.transports?.length ?? 0) > 0
      || (p?.elements?.length ?? 0) > 0;
  } catch { return false; }
};

interface CreateCommessaButtonProps {
  /** Etichetta del bottone (es. "Crea commessa") */
  label?: string;
  /** Titolo proposto per la commessa (es. nome lavorazione o reparto) */
  defaultTitle: string;
  /** Importo proposto (totale del calcolo) */
  defaultAmount: number;
  /** Reparto associato: 'tappezzeria'|'stampa'|'falegnameria'|'generale' */
  defaultReparto: CommessaReparto;
  /** Snapshot completo del calcolo da salvare nella commessa (jsonb) */
  snapshot: Snapshot;
  /** Stile del bottone trigger */
  variant?: "primary" | "subtle";
  /** Disabilita il bottone (es. totale a 0) */
  disabled?: boolean;
  /** Se presente, viene chiamata al submit per produrre lo snapshot effettivo da salvare (sovrascrive la prop snapshot). */
  getSnapshot?: () => Promise<Snapshot> | Snapshot;
  /** Callback eseguita dopo la creazione effettiva dell'ordine in produzione (es. cleanup draft Progettazione). */
  onAfterSubmit?: () => Promise<void> | void;
  /** Progettazione: prima di mandare al Flow serve la conferma d'ordine della scheda (o il numero di un ordine fatto fuori dal Gestionale). */
  richiedeOrdine?: boolean;
  /** Classe CSS del contenitore del pulsante (per farlo largo quanto la colonna). */
  wrapperClassName?: string;
  /** Classe CSS custom per il trigger button (sovrascrive lo stile di variant). */
  triggerClassName?: string;
  /** Nasconde il pulsante "Solo magazzino" affiancato. */
  hideWarehouseShortcut?: boolean;
  /** Se valorizzato, il lancio nel Flow è limitato al sub-progetto (prodotto finito)
   *  indicato: i pezzi con `subProjectId` diverso vengono filtrati fuori dallo
   *  snapshot prima del salvataggio. Le assegnazioni per reparto restano identiche. */
  subProjectId?: string | null;
  /** Nome leggibile del sub-progetto (usato per titolo e note). */
  subProjectName?: string;
  /** Numeri Passepartout dal preventivo */
  ppQuote?: string;
  ppOrder?: string;
}

export const CreateCommessaButton = ({
  label = "Crea commessa",
  defaultTitle,
  defaultAmount,
  defaultReparto,
  snapshot,
  variant = "primary",
  disabled = false,
  getSnapshot,
  onAfterSubmit,
  triggerClassName,
  wrapperClassName,
  richiedeOrdine = false,
  hideWarehouseShortcut = false,
  subProjectId = null,
  subProjectName,
  ppQuote = "",
  ppOrder = "",
}: CreateCommessaButtonProps) => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [profiles, setProfiles] = useState<Array<{ id: string; display_name: string | null; settori: string[] | null }>>([]);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  type RefType = "OC" | "PR" | "FT";
  type DeptPlanning = {
    startDate: string;
    endDate: string;
    deliveryDate: string;
    responsabile: string;
    operatorIds: string[];
  };
  type FormState = {
    titolo: string; cliente: string; prodName: string; importo: number;
    reparto: CommessaReparto; priorita: CommessaPriorita; scadenza: string;
    note: string; warehouseOnly: boolean;
    materialOnlyDepts: ProdDept[];
    excludedDepts: ProdDept[];
    deptAssignees: Record<string, string>;
    deptPlanning: Record<string, DeptPlanning>;
    generalManager: string;
    refType: RefType;
    refNumber: string;
    delivery: "ritiro" | "mezzo_proprio" | "corriere";
  };
  const initialForm: FormState = {
    titolo: "", cliente: "", prodName: "",
    importo: defaultAmount, reparto: defaultReparto, priorita: "media",
    scadenza: "", note: "", warehouseOnly: false, materialOnlyDepts: [],
    excludedDepts: [],
    deptAssignees: {},
    deptPlanning: {},
    generalManager: "",
    refType: "OC",
    refNumber: "",
    delivery: "corriere",
  };
  const [form, setForm, clearForm] = useLocalStorageState<FormState>("calc:create-commessa", initialForm);
  const patch = (p: Partial<FormState>) => setForm((f) => ({ ...f, ...p }));
  // Luogo di destinazione: si sceglie a ogni invio (non resta dall'invio precedente) oppure si rimanda alla Logistica
  const [destinazione, setDestinazione] = useState<SceltaLuogo>({ luogo: null, dopo: false, salva: false });
  const [clienteIdScheda, setClienteIdScheda] = useState<string | null>(null);
  const { titolo, cliente, prodName, importo, reparto, priorita, scadenza, note, warehouseOnly, materialOnlyDepts, excludedDepts, deptAssignees, deptPlanning, generalManager, refType, refNumber, delivery } = form;
  const setTitolo = (v: string) => patch({ titolo: v });
  const setCliente = (v: string) => patch({ cliente: v });
  const setProdName = (v: string) => patch({ prodName: v });
  const setImporto = (v: number) => patch({ importo: v });
  const setPriorita = (v: CommessaPriorita) => patch({ priorita: v });
  const setScadenza = (v: string) => patch({ scadenza: v });
  const setDelivery = (v: FormState["delivery"]) => patch({ delivery: v });
  const setNote = (v: string) => patch({ note: v });
  const setWarehouseOnly = (v: boolean) => patch({ warehouseOnly: v });
  const setRefType = (v: RefType) => patch({ refType: v });
  const setRefNumber = (v: string) => patch({ refNumber: v });
  const toggleMaterialOnlyDept = (d: ProdDept) =>
    setForm((f) => ({
      ...f,
      materialOnlyDepts: f.materialOnlyDepts.includes(d) ? f.materialOnlyDepts.filter((x) => x !== d) : [...f.materialOnlyDepts, d],
    }));
  const toggleExcludedDept = (d: ProdDept) =>
    setForm((f) => ({
      ...f,
      excludedDepts: f.excludedDepts.includes(d) ? f.excludedDepts.filter((x) => x !== d) : [...f.excludedDepts, d],
      materialOnlyDepts: f.materialOnlyDepts.filter((x) => x !== d),
    }));
  const setDeptAssignee = (d: string, v: string) =>
    setForm((f) => ({ ...f, deptAssignees: { ...f.deptAssignees, [d]: v } }));
  const emptyPlanning: DeptPlanning = { startDate: "", endDate: "", deliveryDate: "", responsabile: "", operatorIds: [] };
  const planningFor = (d: string): DeptPlanning => deptPlanning[d] ?? emptyPlanning;
  const patchPlanning = (d: string, p: Partial<DeptPlanning>) =>
    setForm((f) => {
      const cur = (f.deptPlanning[d] ?? emptyPlanning) as DeptPlanning;
      const next = { ...cur, ...p };
      // Smart fill date (solo con anno valido ≥1900):
      // - inizio lavorazione è indipendente: riempie fine/consegna SOLO se vuote
      // - se imposti fine lavorazione e la consegna è vuota → consegna = fine
      // - la consegna non propaga mai sugli altri campi
      const isFullYear = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && parseInt(s.slice(0, 4), 10) >= 1900;
      if ("startDate" in p && isFullYear(p.startDate)) {
        if (!cur.endDate) next.endDate = p.startDate!;
        if (!cur.deliveryDate) next.deliveryDate = p.startDate!;
      }
      if ("endDate" in p && isFullYear(p.endDate)) {
        if (!cur.deliveryDate) next.deliveryDate = p.endDate!;
      }

      return {
        ...f,
        deptPlanning: { ...f.deptPlanning, [d]: next },
        deptAssignees: { ...f.deptAssignees, [d]: next.responsabile },
      };
    });
  const toggleOperator = (d: string, uid: string) => {
    const cur = planningFor(d);
    const ids = cur.operatorIds.includes(uid) ? cur.operatorIds.filter((x) => x !== uid) : [...cur.operatorIds, uid];
    // Auto-responsabile:
    // - 1 solo operatore → diventa automaticamente il responsabile del reparto
    // - 0 operatori → azzera il responsabile
    // - più operatori → mantieni il responsabile solo se è ancora tra gli operatori,
    //   altrimenti svuotalo per forzare la nomina manuale
    let responsabile = cur.responsabile;
    if (ids.length === 0) responsabile = "";
    else if (ids.length === 1) responsabile = ids[0];
    else if (!ids.includes(responsabile)) responsabile = "";
    patchPlanning(d, { operatorIds: ids, responsabile });
  };
  const [activePlanTab, setActivePlanTab] = useState<string | null>(null);
  // Blocker per task: task.key → altro task.key che deve completarsi prima.
  const [taskBlockers, setTaskBlockers] = useState<Record<string, string | null>>({});
  // Reparti che richiedono pianificazione obbligatoria (date, responsabile, operatori)
  const PLANNED_DEPTS: ProdDept[] = [
    "progettazione", "stampa", "taglio", "tappezzeria", "stampa_3d",
    "falegnameria", "assemblaggio", "laboratorio", "vendite", "magazzino", "montaggi",
  ];

  const [inferenceSnapshot, setInferenceSnapshot] = useState<Snapshot>(snapshot);
  const [montaggiActive, setMontaggiActive] = useState<boolean>(false);
  const inferredDepts: ProdDept[] = useMemo(() => {
    const scoped = subProjectId
      ? filterSnapshotBySubProject(inferenceSnapshot as any, subProjectId, subProjectName)
      : inferenceSnapshot;
    const base = inferProdDeptsFromSnapshot(scoped as any);
    if (montaggiActive && !base.includes("montaggi")) base.push("montaggi");
    return base;
  }, [inferenceSnapshot, montaggiActive, subProjectId, subProjectName]);
  const fallbackDept: ProdDept = REPARTO_TO_PROD[reparto];
  const activeDepts: ProdDept[] = useMemo(() => {
    // Solo reparti realmente rilevati (con lavorazioni/materiali). Niente fallback
    // se lo snapshot non ha contenuto per quel reparto.
    return inferredDepts.filter((d) => !materialOnlyDepts.includes(d) && !excludedDepts.includes(d));
  }, [inferredDepts, materialOnlyDepts, excludedDepts]);
  // Lavorazioni concrete (task) da lanciare: un reparto può generare più task
  // (es. Falegnameria → Taglio + Assemblaggio). I task ereditano dept/label.
  const inferredTasks: ProdTask[] = useMemo(() => {
    const scoped = subProjectId
      ? filterSnapshotBySubProject(inferenceSnapshot as any, subProjectId, subProjectName)
      : inferenceSnapshot;
    const scopedWithMontaggi: any = montaggiActive
      ? { ...(scoped as any), __hasMontaggi: true }
      : scoped;
    const base = inferProdTasksFromSnapshot(scopedWithMontaggi as any, (d) => DEPT_LABEL[d]);
    if (montaggiActive && !base.some((t) => t.dept === "montaggi")) {
      base.push({ key: "montaggi", dept: "montaggi", category: null, label: DEPT_LABEL.montaggi });
    }
    return base;
  }, [inferenceSnapshot, montaggiActive, subProjectId, subProjectName]);
  const activeTasks: ProdTask[] = useMemo(
    () => inferredTasks.filter((t) => !materialOnlyDepts.includes(t.dept) && !excludedDepts.includes(t.dept)),
    [inferredTasks, materialOnlyDepts, excludedDepts],
  );
  const operatorsForDept = (d: ProdDept) => {
    const filtered = profiles.filter((p) => Array.isArray((p as any).settori) && ((p as any).settori as string[]).includes(d));
    // Fallback: se nessuno ha il settore (es. "montaggi" non ancora assegnato),
    // mostra comunque tutti i profili approvati per non bloccare il flusso.
    return filtered.length > 0 ? filtered : profiles;
  };

  const [confirmOpen, setConfirmOpen] = useState(false);
  type PendingPayload = {
    mode: "warehouse" | "normal";
    commessaId: string;
    clienteName: string;
    productionSnapshot: Snapshot;
    depts?: ProdDept[];
    tasks?: ProdTask[];
    blockers?: Record<string, string | null>;
  };
  const [pendingPayload, setPendingPayload] = useState<PendingPayload | null>(null);

  const resetLaunchFilters = () => ({
    excludedDepts: [] as ProdDept[],
    materialOnlyDepts: [] as ProdDept[],
  });

  // Re-sync defaults quando si riapre il dialog (solo se i campi sono ai default vuoti)
  const handleOpenChange = (v: boolean) => {
    if (v) {
      setForm((f) => ({
        ...f,
        importo: f.importo || defaultAmount,
        reparto: f.reparto || defaultReparto,
        ...resetLaunchFilters(),
      }));
      // carica profili (per selettori operatore per reparto)
      supabase.from("profiles").select("id, display_name, settori").then(({ data }) => {
        setProfiles((data ?? []) as any);
      });
      // se è fornita una factory di snapshot (es. da Progettazione), aggiorna
      // l'inferenza dei reparti rilevati con lo snapshot live.
      if (getSnapshot) {
        (async () => {
          try {
            const live = await getSnapshot();
            setInferenceSnapshot(live);
          } catch {
            /* ignore: useremo lo snapshot statico */
          }
        })();
      } else {
        setInferenceSnapshot(snapshot);
      }
      setMontaggiActive(hasMontaggiContentForActiveDraft());
      {
        const ds = readDesignState() as { passepartoutOrder?: string; passepartoutQuote?: string };
        const ppNum = ordineVerificato.current || (ppOrder || ds.passepartoutOrder || "").trim() || (ppQuote || ds.passepartoutQuote || "").trim();
        if (ppNum) setForm((f) => ({ ...f, refType: "OC", refNumber: ppNum }));
      }
      {
        // Il cliente messo sulla scheda di Progettazione arriva già compilato (si può cambiare).
        const daScheda = leggiClienteScheda();
        if (daScheda) setForm((f) => ({ ...f, cliente: daScheda.nome }));
        setClienteIdScheda(daScheda?.id ?? null);
        setDestinazione({ luogo: null, dopo: false, salva: false });
      }
      if (defaultTitle && defaultTitle.trim()) {
        // Auto-sync titolo con il nome della schedina (Progetto N) ad ogni apertura.
        // L'utente può comunque modificarlo successivamente.
        setForm((f) => ({ ...f, titolo: defaultTitle }));
      }
    }
    setOpen(v);
  };

  // I reparti esclusi non devono restare memorizzati da un progetto precedente:
  // se apro il dialog su una nuova commessa, tutti i reparti rilevati partono attivi.
  useEffect(() => {
    if (!open || inferredDepts.length === 0) return;
    setForm((f) => {
      const activeKeys = new Set(inferredDepts);
      const hasPersistedExclusion = f.excludedDepts.some((d) => activeKeys.has(d));
      const hasPersistedMaterialOnly = f.materialOnlyDepts.some((d) => activeKeys.has(d));
      if (!hasPersistedExclusion && !hasPersistedMaterialOnly) return f;
      return {
        ...f,
        excludedDepts: f.excludedDepts.filter((d) => !activeKeys.has(d)),
        materialOnlyDepts: f.materialOnlyDepts.filter((d) => !activeKeys.has(d)),
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, inferredDepts.join("|")]);

  // Mantieni il titolo allineato al nome della schedina mentre il dialog è
  // aperto: se l'utente rinomina il "Progetto N", l'aggiornamento si
  // propaga in automatico (può comunque sovrascrivere manualmente dopo).
  useEffect(() => {
    if (!open) return;
    if (!defaultTitle || !defaultTitle.trim()) return;
    setForm((f) => (f.titolo === defaultTitle ? f : { ...f, titolo: defaultTitle }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultTitle, open]);

  const submit = async () => {
    if (!user) {
      toast.error("Devi accedere per creare una commessa");
      navigate("/auth");
      return;
    }
    if (!titolo.trim()) {
      toast.error("Inserisci un titolo");
      return;
    }
    {
      // con una consegna a domicilio serve il luogo, oppure la scelta esplicita di indicarlo dopo
      const manca = controllaDestinazione(delivery, destinazione.luogo, destinazione.dopo);
      if (manca) { toast.error("Luogo di destinazione", { description: manca }); return; }
    }
    // Scadenza generale opzionale: ogni reparto ha le proprie date (inizio/fine/consegna).
    // Validazione pianificazione per reparto (tutti i reparti rilevati)
    if (!warehouseOnly) {
      if (!generalManager) {
        toast.error("Nomina un responsabile generale di progetto");
        return;
      }
      const toPlan = activeTasks.filter((t) => PLANNED_DEPTS.includes(t.dept));
      for (const t of toPlan) {
        const p = planningFor(t.key);
        if (!p.startDate || !p.endDate || !p.deliveryDate || p.operatorIds.length === 0) {
          toast.error(`${t.label}: completa la pianificazione`, {
            description: "Servono date inizio/fine lavorazione, data di consegna e almeno un operatore.",
          });
          return;
        }
        if (p.endDate < p.startDate) {
          toast.error(`${t.label}: la data fine è precedente all'inizio`);
          return;
        }
        // Responsabile: se 1 solo operatore, è automaticamente lui;
        // se più operatori, serve la nomina esplicita.
        if (!p.responsabile) {
          if (p.operatorIds.length === 1) {
            p.responsabile = p.operatorIds[0];
            patchPlanning(t.key, { responsabile: p.operatorIds[0] });
          } else {
            toast.error(`${t.label}: nomina un responsabile`, {
              description: "Con più operatori serve un responsabile della lavorazione.",
            });
            return;
          }
        }
      }
    }
    setSaving(true);
    try {
      // Snapshot effettivo: se è fornita una factory async (es. da Progettazione)
      // usala, altrimenti usa la prop snapshot statica.
      const rawSnapshot: Snapshot = getSnapshot ? await getSnapshot() : snapshot;
      // Se il lancio è scoped a un sub-progetto, filtra i pezzi.
      const baseSnapshot: Snapshot = subProjectId
        ? filterSnapshotBySubProject(rawSnapshot as any, subProjectId, subProjectName)
        : rawSnapshot;
      const designStateRaw = readDesignState();
      // Se il lancio parte da un singolo reparto, NON includere lo stato
      // degli altri reparti nello snapshot (altrimenti la commessa porta in
      // Flow anche lavorazioni di altri reparti).
      const designStateBase: Record<string, unknown> =
        (baseSnapshot as any)?.source === "department" && (baseSnapshot as any)?.deptKey
          ? (() => {
              const k = (baseSnapshot as any).deptKey as string;
              const only: Record<string, unknown> = {};
              if (designStateRaw && (designStateRaw as any)[k] !== undefined) {
                (only as any)[k] = (designStateRaw as any)[k];
              }
              return only;
            })()
          : designStateRaw;
      // Filtra anche i pezzi per sub-progetto in designState (usato lato produzione).
      const designState: Record<string, unknown> = subProjectId
        ? (() => {
            const cloned = JSON.parse(JSON.stringify(designStateBase ?? {}));
            for (const k of Object.keys(cloned)) {
              const v = cloned[k];
              if (v && typeof v === "object" && Array.isArray((v as any).pieces)) {
                (v as any).pieces = (v as any).pieces.filter(
                  (p: any) => (p?.subProjectId ?? null) === subProjectId,
                );
              }
            }
            return cloned;
          })()
        : designStateBase;
      // Includi la draft attiva del modulo Montaggi (vive in una chiave separata)
      try {
        const draftId = localStorage.getItem("officina:active-draft");
        if (draftId) {
          const rawM = localStorage.getItem(`officina:montaggi-module:v2:${draftId}`);
          if (rawM) {
            const parsed = JSON.parse(rawM);
            if (parsed && typeof parsed === "object") {
              (designState as any).montaggi = parsed;
            }
          }
        }
      } catch { /* ignora: montaggi opzionale */ }
      const productionSnapshot: Snapshot = Object.keys(designState).length > 0
        ? { ...baseSnapshot, designState }
        : baseSnapshot;
      const plannedDeliveries = activeDepts
        .map((d) => planningFor(d).deliveryDate)
        .filter(Boolean)
        .sort();
      const computedScadenza = scadenza || plannedDeliveries[plannedDeliveries.length - 1] || null;
      const stato = "da_fare";
      // 1) Commessa nel flow
      const { data: createdCommessa, error } = await supabase.from("commesse").insert({
        titolo: titolo.trim(),
        cliente: cliente.trim() || null,
        importo: importo || null,
        reparto,
        priorita,
        stato,
        tipo: "commessa",
        data_scadenza: computedScadenza,
        note: note.trim() || null,
        snapshot: productionSnapshot as never,
        created_by: user.id,
        responsabile_id: generalManager || null,
        pp_preventivo: (refType === "PR" && refNumber.trim()) || (ppQuote || String((readDesignState() as any).passepartoutQuote ?? "")).trim() || null,
        pp_ordine: (refType === "OC" && refNumber.trim()) || ppOrder.trim() || null,
        source_draft_id: localStorage.getItem("officina:active-draft") || null,
      } as never).select("id").single();
      if (error) throwFlowError("creazione_commessa", "commesse", error);
      const commessaId = createdCommessa.id;

      // Se senza lavorazione: chiedo dati magazzino e creo solo l'ordine magazzino, niente sub di reparto
      if (warehouseOnly) {
        const clienteName = (cliente.trim() || titolo.trim()).slice(0, 200);
        setPendingPayload({ mode: "warehouse", commessaId, clienteName, productionSnapshot });
        setConfirmOpen(true);
        // teniamo open il dialog principale per riaprire in caso di annullo
        setSaving(false);
        return;
      }

      // Flusso normale: usa i reparti rilevati; se nessuno, fallback al reparto scelto nel form.
      const inferred = inferProdDeptsFromSnapshot(productionSnapshot as any);
      const hasMontaggi = hasMontaggiContentForActiveDraft();
      let depts: ProdDept[] = inferred.filter((d) => !materialOnlyDepts.includes(d) && !excludedDepts.includes(d));
      if (hasMontaggi && !depts.includes("montaggi") && !excludedDepts.includes("montaggi")) {
        depts.push("montaggi");
      }
      if (depts.length === 0) {
        const manual = REPARTO_TO_PROD[reparto];
        if (manual && manual !== "altro") {
          depts = [manual];
        } else {
          toast.error("Nessun reparto con lavorazioni o prodotti da lanciare");
          setSaving(false);
          return;
        }
      }

      const clienteName = (cliente.trim() || titolo.trim()).slice(0, 200);
      // Tasks effettive da lanciare: se un reparto non ha task dedicati (single-op),
      // fallback a un task per reparto per retro-compatibilità.
      let tasks: ProdTask[] = activeTasks.filter((t) => depts.includes(t.dept));
      const deptsWithTask = new Set(tasks.map((t) => t.dept));
      for (const d of depts) {
        if (!deptsWithTask.has(d)) tasks.push({ key: d, dept: d, category: null, label: DEPT_LABEL[d] });
      }
      // Blocker effettivi: se non impostati dall'utente, usa il default suggerito.
      const effectiveBlockers: Record<string, string | null> = {};
      for (const t of tasks) {
        const user = taskBlockers[t.key];
        effectiveBlockers[t.key] = user !== undefined ? user : (t.category ? suggestBlockerTask(t, tasks) : null);
      }
      const payload: PendingPayload = {
        mode: "normal", commessaId, clienteName, productionSnapshot, depts, tasks, blockers: effectiveBlockers,
      };
      setPendingPayload(payload);
      // Apri il dialog di conferma materiali (con possibilità di marcare i mancanti
      // e affidarli al reparto Acquisti) prima di lanciare i sub-ordini.
      setConfirmOpen(true);
      setSaving(false);
      return;
    } catch (err) {
      console.error("[CreateCommessaButton] errore creazione commessa", err);
      const detail = describeFlowLaunchError(err);
      const debug = await readFlowLaunchDebug();
      toast.error(detail.title, {
        description: `${detail.description} · Permessi utente: ${JSON.stringify(debug)}`,
      });
    } finally {
      setSaving(false);
    }
  };

  const onWarehouseConfirm = async (d: WarehouseConfirmData, directPayload?: PendingPayload) => {
    const payload = directPayload ?? pendingPayload;
    if (!user || !payload) return;
    setSaving(true);
    try {
      const code = await nextOrderCode();
      const prodPrio = PRIO_TO_PROD[priorita];
      const isWarehouse = payload.mode === "warehouse";

      // Estrai descrizione del carrello vendite (colore/variante/quantità)
      // dallo snapshot, così la riportiamo all'operatore di magazzino.
      const ps: any = payload.productionSnapshot;
      const carts: Record<string, any[]> = (ps?.salesCarts && typeof ps.salesCarts === "object")
        ? ps.salesCarts
        : (ps?.designState?.salesCarts && typeof ps.designState.salesCarts === "object" ? ps.designState.salesCarts : {});
      const salesLines: string[] = [];
      for (const k of Object.keys(carts || {})) {
        for (const l of (carts[k] || [])) {
          const desc = [l.name, l.variant && `(${l.variant})`].filter(Boolean).join(" ") || "Vendita";
          const q = Number(l.qty) || 0;
          const sell = (Number(l.priceSell) || 0) * q;
          salesLines.push(`• ${desc} — ${q} ${l.unit || ""}${sell > 0 ? ` · ${sell.toFixed(2)}€` : ""}`.trim());
        }
      }
      const salesNote = salesLines.length ? `Ordine:\n${salesLines.join("\n")}` : "";

      const orderNote = isWarehouse
        ? (note.trim() || null)
        : ([titolo.trim() && `Da preventivo: ${titolo.trim()}`, note.trim() || null].filter(Boolean).join(" — ") || null);

      const orderId = crypto.randomUUID();
      const orderRow = {
          id: orderId,
          code,
          cliente: payload.clienteName,
          data: scadenza || todayIsoLocal(),
          note: orderNote,
          priorita: prodPrio,
          delivery,
          status: "in_corso",
          attachments: [],
          nesting_included: false,
          created_by: user.id,
          coordinator_id: generalManager || user.id,
          source_commessa_id: payload.commessaId,
          snapshot: payload.productionSnapshot as never,
          customer_order_ref: d.customer_order_ref,
          production_name: d.production_name || prodName.trim() || null,
        } as any;
      // il luogo scelto si copia sull'ordine: la Logistica lo legge da lì. Col ritiro, o con «lo scelgo dopo», resta vuoto.
      const luogo = delivery === "ritiro" || destinazione.dopo ? null : comeLuogo(destinazione.luogo);
      let { error: e1 } = await supabase
        .from("production_orders")
        .insert({ ...orderRow, destinazione: luogo });
      // server non ancora aggiornato (colonna mancante): l'ordine parte lo stesso, il luogo lo indicherà la Logistica
      if (e1 && /destinazione/i.test(e1.message ?? "")) ({ error: e1 } = await supabase.from("production_orders").insert(orderRow));
      if (e1) throwFlowError("creazione_ordine", "production_orders", e1);
      if (luogo && destinazione.salva && clienteIdScheda) {
        await salvaDestinazione(clienteIdScheda, luogo).catch(() => toast.message("Indirizzo non salvato sul cliente", { description: "L'ordine è partito col suo luogo di destinazione; l'indirizzo puoi aggiungerlo dalla scheda del cliente." }));
      }
      const pord = orderRow as { id: string } & Record<string, unknown>;

      const extractedMaterials = extractMaterialsFromSnapshot(payload.productionSnapshot);
      const materialDeptByKey = new Map(
        extractedMaterials.map((m) => [m.key, m.dept]),
      );
      // Risolve la regola di dipendenza per ogni materiale "missing" (rispetto al suo reparto).
      const { matchMaterialDependency } = await import("@/lib/material-dependencies");
      const rawMissing = (d.missing ?? []).map((m) => {
        const dept = materialDeptByKey.get(m.key) ?? m.dept;
        const rule = matchMaterialDependency(m.label ?? "", dept as any);
        return {
          ...m,
          dept,
          producedByDept: rule?.produced_by_dept,
          mode: rule?.mode ?? "blocking",
        };
      });
      // I materiali "ignore" vengono saltati del tutto (no acquisti, no blocco).
      const missingMaterials = rawMissing.filter((m) => m.mode !== "ignore");
      // I materiali "autonomous" non generano blocco sul reparto consumatore, ma vengono
      // comunque ordinati al reparto produttore tramite acquisti? No: in modalità autonoma
      // il reparto consumatore non li attende, quindi servono comunque agli acquisti.
      // Il blocco viene rimosso più sotto, quando costruiamo acquistiByDept.


      // acquisti subs (one per missing material) — propedeutici alle lavorazioni/magazzino
      // Mappa reparto tecnico → primo sub-acquisti che ne blocca solo quella lavorazione.
      const acquistiByDept: Partial<Record<ProdDept, string>> = {};
      if (missingMaterials.length > 0 && d.acquisti_assignee_id) {
        const acquistiRows = missingMaterials.map((m, i) => ({
          order_id: pord.id,
          code: subCode(code, SUB_DEPT_SUFFIX["acquisti"], i + 1),
          dept: "acquisti" as const,
          ordine: i,
          note: `Da ordinare: ${m.label}${m.detail ? " · " + m.detail : ""} (rif. ${d.customer_order_ref})`,
          supplier_name: m.supplier_name || null,
          material_label: m.label,
          material_qty: m.qty ?? null,
          material_unit: m.unit ?? null,
          material_code: m.code ?? null,
          order_status: "da_ordinare",
          assignee_id: d.acquisti_assignee_id || null,
          files: [],
        }));
        const { data: acquistiSubs, error: ea } = await supabase
          .from("production_sub_orders")
          .insert(acquistiRows as any)
          .select("id");
        if (ea) throwFlowError("creazione_acquisti", "production_sub_orders", ea);
        // Associa ogni sub-acquisti al reparto tecnico del materiale mancante,
        // ma SOLO se la regola è "blocking". I materiali "autonomous" generano comunque
        // un sub acquisti, ma non bloccano il reparto consumatore.
        (acquistiSubs ?? []).forEach((row: any, idx: number) => {
          const mm = missingMaterials[idx];
          const dep = mm?.dept;
          if (dep && mm?.mode !== "autonomous" && !acquistiByDept[dep]) {
            acquistiByDept[dep] = row.id as string;
          }
        });


        await notify({
          userIds: [d.acquisti_assignee_id],
          type: "magazzino_da_preparare",
          message: `Acquisti — ${code}: ${missingMaterials.length} materiale/i da ordinare per ${payload.clienteName}`,
          order_id: pord.id,
          link: "/produzione/acquisti",
          is_urgent: prodPrio !== "normale",
        });
      }


      const insertedSubs: { id: string; dept: ProdDept; assignee: string | null }[] = [];

      if (isWarehouse) {
        // Solo lavorazione: un unico sub del reparto scelto, dipendente dagli acquisti
        // SOLO se ci sono materiali mancanti che servono proprio a quel reparto.
        const baseOrdine = missingMaterials.length;
        const workSuffix = SUB_DEPT_SUFFIX[d.work_dept] ?? "L";
        const blockerForWork = acquistiByDept[d.work_dept] ?? null;
        const subNoteParts = [
          salesNote || "Ordine:",
          note.trim() ? `Note:\n${note.trim()}` : null,
          blockerForWork ? "Stato: in attesa materiali" : null,
        ].filter(Boolean) as string[];
        const { data: workSub, error: e2 } = await supabase.from("production_sub_orders").insert({
          order_id: pord.id,
          code: subCode(code, workSuffix, 1),
          dept: d.work_dept,
          ordine: baseOrdine,
          note: subNoteParts.join("\n"),
          files: [],
          depends_on: blockerForWork,
          status: blockerForWork ? "bloccato" : "in_attesa",
          assignee_id: d.assignee_id || null,
          operator_ids: d.assignee_id ? [d.assignee_id] : [],
        } as any).select("id").single();

        if (e2) throwFlowError("creazione_lavorazione", "production_sub_orders", e2);
        if (d.assignee_id) insertedSubs.push({ id: workSub.id, dept: d.work_dept, assignee: d.assignee_id });

        // Sub Amministrazione opzionale (chiusura/bolla)
        if (d.create_admin_closure) {
          await supabase.from("production_sub_orders").insert({
            order_id: pord.id,
            code: subCode(code, SUB_DEPT_SUFFIX["magazzino"], 2),
            dept: "magazzino",
            ordine: baseOrdine + 1,
            note: `Chiusura/bolla — ordine cliente ${d.customer_order_ref}`,
            files: [],
          } as any);
        }

        if (d.assignee_id) {
          await notify({
            userIds: [d.assignee_id],
            type: "magazzino_da_preparare",
            message: missingMaterials.length
              ? `In attesa materiali — ${code} · ${payload.clienteName} (${missingMaterials.length})`
              : `Da lavorare: ${code} · ${payload.clienteName}`,
            order_id: pord.id,
            link: `/produzione/board?sub=${workSub.id}`,
            is_urgent: prodPrio !== "normale",
          });
        }
      } else {
        // Flusso normale: un sub per ogni LAVORAZIONE (task), con dipendenze fra loro
        // (es. Falegnameria/Assemblaggio bloccato finché Falegnameria/Taglio non è completato).
        const depts = payload.depts ?? [];
        const tasks: ProdTask[] = payload.tasks ?? depts.map<ProdTask>((d) => ({
          key: d, dept: d, category: null, label: DEPT_LABEL[d],
        }));
        const blockers = payload.blockers ?? {};
        const baseOrdine = missingMaterials.length;

        // Ordinamento topologico: i task che ne bloccano altri vengono creati prima,
        // così possiamo referenziarne l'id come depends_on. Fallback: ordine originale.
        const orderedTasks: ProdTask[] = [];
        const remaining = [...tasks];
        const inserted = new Set<string>();
        let guard = 0;
        while (remaining.length > 0 && guard++ < 200) {
          for (let i = 0; i < remaining.length; i++) {
            const t = remaining[i];
            const b = blockers[t.key];
            if (!b || inserted.has(b) || !tasks.some((x) => x.key === b)) {
              orderedTasks.push(t);
              inserted.add(t.key);
              remaining.splice(i, 1);
              break;
            }
            if (i === remaining.length - 1) {
              // ciclo: rompi prendendo il primo rimanente ignorando il blocker.
              orderedTasks.push(t);
              inserted.add(t.key);
              remaining.splice(i, 1);
            }
          }
        }

        const insertedIdByTaskKey: Record<string, string> = {};
        // Carrello vendite già calcolato sopra (salesNote) per arricchire il sub magazzino.
        for (let i = 0; i < orderedTasks.length; i++) {
          const task = orderedTasks[i];
          const dept = task.dept;
          // Se mancano materiali destinati al magazzino, non interpellarlo: se ne occupa Acquisti.
          if (dept === "magazzino" && acquistiByDept["magazzino"]) continue;
          const plan = planningFor(task.key);
          const assignee = (plan.responsabile || deptAssignees[task.key] || deptAssignees[dept]) || null;
          const opIds = Array.from(new Set([...(plan.operatorIds || []), ...(assignee ? [assignee] : [])]));
          const catNote = task.category ? `Lavorazione: ${task.label}` : null;
          const blockerTaskKey = blockers[task.key] ?? null;
          const blockerTaskSubId = blockerTaskKey ? insertedIdByTaskKey[blockerTaskKey] ?? null : null;
          const blockerForDept = acquistiByDept[dept] ?? null;
          // Priorità: acquisti > task precedente (Postgres depends_on è 1→1).
          // Il blocco secondario resta tracciato in nota per l'operatore.
          const depends_on = blockerForDept ?? blockerTaskSubId;
          const secondaryBlock = blockerForDept && blockerTaskSubId
            ? `Bloccato anche da: ${tasks.find((x) => x.key === blockerTaskKey)?.label}`
            : null;
          const asmMeta = task.category === "assemblaggio_lab" && task.meta
            ? `Assemblaggio in laboratorio — ${task.meta.hours ?? 0}h × ${task.meta.hourlyCost ?? 0}€/h${task.meta.notes ? `\nNote: ${task.meta.notes}` : ""}`
            : null;
          const noteForSub = [
            catNote,
            asmMeta,
            dept === "magazzino" && salesNote ? salesNote : (titolo.trim() || null),
            secondaryBlock,
          ].filter(Boolean).join("\n") || null;
          // Codice: se il task ha una categoria, aggiungi un suffisso leggibile.
          const catSuffixMap: Record<string, string> = { assemblaggio_lab: "ASMLAB" };
          const catSuffix = task.category
            ? `-${catSuffixMap[task.category] ?? task.category.slice(0, 4).toUpperCase()}`
            : "";
          const baseCode = subCode(code, SUB_DEPT_SUFFIX[dept], i + 1);
          const subCodeFinal = task.category ? `${baseCode}${catSuffix}` : baseCode;
          const { data: sub, error: eSub } = await supabase
            .from("production_sub_orders")
            .insert({
              order_id: pord.id,
              code: subCodeFinal,
              dept,
              ordine: baseOrdine + i,
              note: noteForSub,
              files: [],
              depends_on,
              status: depends_on ? "bloccato" : "in_attesa",
              assignee_id: assignee,

              operator_ids: opIds,
              start_date: plan.startDate || null,
              end_date: plan.endDate || null,
              due_date: plan.deliveryDate || null,
            } as any)
            .select("id")
            .single();
          if (eSub) throwFlowError("creazione_lavorazione", "production_sub_orders", eSub);
          insertedIdByTaskKey[task.key] = sub.id;
          insertedSubs.push({ id: sub.id, dept, assignee });
        }

        const writers = await getProduzioneWriters(depts);
        const assignees = insertedSubs.map((s) => s.assignee).filter((x): x is string => !!x);
        const targets = Array.from(new Set([...writers, ...assignees])).filter((u) => u !== user.id);
        if (targets.length > 0) {
          await notify({
            userIds: targets,
            type: "ordine_creato",
            message: missingMaterials.length
              ? `Nuovo ordine ${code} per ${payload.clienteName} — in attesa acquisti (${missingMaterials.length})`
              : `Nuovo ordine ${code} per ${payload.clienteName} — ${PRIORITY_LABEL[prodPrio]}`,
            order_id: pord.id,
            link: `/produzione/board?order=${pord.id}`,
            is_urgent: prodPrio !== "normale",
          });
        }
        // === Seed righe pianificazione per tutti i reparti che hanno date+operai ===
        // Mappa ProdDept → reparto della pianificazione (solo quelli rilevanti per il calendario)
        const DEPT_TO_REPARTO: Partial<Record<ProdDept, string>> = {
          montaggi: "montaggi",
          laboratorio: "laboratorio",
          tappezzeria: "tappezzeria",
          vendite: "vendite",
          magazzino: "magazzino",
          falegnameria: "falegnameria",
          stampa: "stampa",
          taglio: "taglio",
          stampa_3d: "stampa_3d",
          assemblaggio: "assemblaggio",
          progettazione: "progettazione",
        };
        const eachWorkday = (start: string, end: string): string[] => {
          if (!start) return [];
          const last = end && end >= start ? end : start;
          const toLocalDate = (value: string) => {
            const [y, m, d] = value.split("-").map(Number);
            return new Date(y, (m || 1) - 1, d || 1);
          };
          const toIsoLocal = (value: Date) => {
            const y = value.getFullYear();
            const m = String(value.getMonth() + 1).padStart(2, "0");
            const d = String(value.getDate()).padStart(2, "0");
            return `${y}-${m}-${d}`;
          };
          const out: string[] = [];
          const cur = toLocalDate(start);
          const stop = toLocalDate(last);
          while (cur <= stop) {
            const dow = cur.getDay();
            if (dow !== 0 && dow !== 6) out.push(toIsoLocal(cur));
            cur.setDate(cur.getDate() + 1);
          }
          return out.length > 0 ? out : [start];
        };
        const allPlanRows: any[] = [];
        for (const task of orderedTasks) {
          const reparto = DEPT_TO_REPARTO[task.dept];
          if (!reparto) continue;
          const plan = planningFor(task.key);
          if (!plan.startDate) continue;
          const opIds = Array.from(new Set([...(plan.operatorIds || []), ...(plan.responsabile ? [plan.responsabile] : [])]));
          if (opIds.length === 0) continue;
          const days = eachWorkday(plan.startDate, plan.endDate);
          for (const opId of opIds) {
            for (const day of days) {
              allPlanRows.push({
                operator_id: opId,
                date: day,
                hours: 8,
                commessa_id: payload.commessaId,
                cantiere_label: payload.clienteName,
                notes: task.category ? `${titolo.trim() || ""} · ${task.label}`.trim() : (titolo.trim() || null),
                reparto,
                created_by: user.id,
              });
            }
          }
        }
        if (allPlanRows.length > 0) {
          const { error: ePlan } = await supabase.from("montaggi_planning").insert(allPlanRows);
          if (ePlan) throwFlowError("creazione_pianificazione", "montaggi_planning", ePlan);
        }

        // === Propagazione Montaggi → Assegnazione (attrezzi/materiali + notifica operai) ===
        let montaggiSummary = "";
        if (depts.includes("montaggi")) {
          const planM = planningFor("montaggi");
          const opIds = Array.from(new Set([...(planM.operatorIds || []), ...(planM.responsabile ? [planM.responsabile] : [])]));

          // 2) Attrezzi/materiali dal modulo Montaggi → assignment items della commessa
          const montaggiData: any = (payload.productionSnapshot as any)?.designState?.montaggi;
          if (montaggiData) {
            const tools = Array.isArray(montaggiData.tools) ? montaggiData.tools : [];
            const matCatalog = Array.isArray(montaggiData.materialCatalog) ? montaggiData.materialCatalog : [];
            const matLines = Array.isArray(montaggiData.materials) ? montaggiData.materials : [];
            const items: any[] = [];
            const toolLines: string[] = [];
            const matSummaryLines: string[] = [];
            for (const t of tools) {
              const name = String(t?.name ?? "").trim();
              if (!name) continue;
              const qty = Number(t?.qty) || 1;
              items.push({
                commessa_id: payload.commessaId,
                kind: "attrezzo",
                ref_nome: name,
                qty,
                unita: "pz",
                created_by: user.id,
              });
              toolLines.push(`${name}×${qty}`);
            }
            for (const m of matLines) {
              const cat = matCatalog.find((c: any) => c?.id === m?.materialId);
              const name = String(cat?.name ?? m?.name ?? "").trim();
              if (!name) continue;
              const qty = Number(m?.quantity ?? m?.qty) || 1;
              const unit = cat?.unit ?? m?.unit ?? "pz";
              items.push({
                commessa_id: payload.commessaId,
                kind: "materiale",
                ref_nome: name,
                qty,
                unita: unit,
                created_by: user.id,
              });
              matSummaryLines.push(`${name} ${qty}${unit}`);
            }
            if (items.length > 0) {
              const { error: eItems } = await supabase.from("montaggi_assignment_items").insert(items);
              if (eItems) console.warn("[montaggi_assignment_items] insert error", eItems.message);
            }
            const parts: string[] = [];
            if (toolLines.length) parts.push(`Attrezzi: ${toolLines.slice(0, 5).join(", ")}${toolLines.length > 5 ? "…" : ""}`);
            if (matSummaryLines.length) parts.push(`Materiali: ${matSummaryLines.slice(0, 5).join(", ")}${matSummaryLines.length > 5 ? "…" : ""}`);
            montaggiSummary = parts.join(" · ");
          }

          // 3) Notifica TUTTI gli operai del montaggio (con riepilogo attrezzi/materiali)
          const montaggiTargets = opIds.filter((id) => id !== user.id);
          if (montaggiTargets.length > 0) {
            await notify({
              userIds: montaggiTargets,
              type: "ordine_creato",
              message: `Montaggio assegnato: ${code} · ${payload.clienteName}${montaggiSummary ? ` — ${montaggiSummary}` : ""}`,
              order_id: pord.id,
              link: `/preventivi?tab=montaggi`,
              is_urgent: prodPrio !== "normale",
            });
          }
        }

        for (const s of insertedSubs) {
          // Montaggi: già notificato sopra a tutti gli operai → evita doppio invio
          if (s.dept === "montaggi") continue;
          if (s.assignee) {
            await notify({
              userIds: [s.assignee],
              type: "ordine_creato",
              message: `Assegnato a te: ${code} · ${DEPT_LABEL[s.dept]} (${payload.clienteName})`,
              order_id: pord.id,
              link: `/produzione/board?sub=${s.id}`,
              is_urgent: prodPrio !== "normale",
            });
          }
        }
      }


      const montaggiOpIds = !isWarehouse && (payload.depts ?? []).includes("montaggi")
        ? [...(planningFor("montaggi").operatorIds || []), planningFor("montaggi").responsabile].filter(Boolean) as string[]
        : [];
      const flowAssigneeIds = Array.from(new Set([
        d.missing?.length ? d.acquisti_assignee_id : null,
        ...insertedSubs.map((s) => s.assignee),
        ...montaggiOpIds,
      ].filter((id): id is string => !!id)));

      if (flowAssigneeIds.length > 0) {
        const { error: assErr } = await supabase
          .from("commessa_assegnatari")
          .upsert(
            flowAssigneeIds.map((uid) => ({ commessa_id: payload.commessaId, user_id: uid })),
            { onConflict: "commessa_id,user_id", ignoreDuplicates: true },
          );
        if (assErr) throwFlowError("assegnazione_flow", "commessa_assegnatari", assErr);
      }

      await logAction({
        action: "FLOW_LANCIATO",
        entity_type: "order",
        entity_id: pord.id,
        detail: isWarehouse
          ? `Ordine ${code} (senza lavorazione) per ${payload.clienteName} — rif. cliente ${d.customer_order_ref}`
          : `Ordine ${code} per ${payload.clienteName} — ${(payload.depts ?? []).join(" + ")} (rif. ${d.customer_order_ref})`,
        new_state: {
          code, warehouseOnly: isWarehouse,
          customer_order_ref: d.customer_order_ref,
          depts: payload.depts ?? [],
          missing_count: d.missing?.length ?? 0,
        },
      });

      toast.success(isWarehouse
        ? `Ordine ${code} creato e inviato al magazzino`
        : `Commessa + Ordine ${code} creati${d.missing?.length ? " — in attesa acquisti" : ""}`);
      setConfirmOpen(false);
      setOpen(false);
      setPendingPayload(null);
      setForm({ ...initialForm, importo: defaultAmount, reparto: defaultReparto });
      clearForm();
      if (onAfterSubmit) {
        try { await onAfterSubmit(); } catch (e) { console.warn("[CreateCommessaButton] onAfterSubmit error", e); }
      }
      navigate("/flow");
    } catch (err) {
      console.error("[CreateCommessaButton] errore creazione ordine", err);
      const detail = describeFlowLaunchError(err);
      const debug = await readFlowLaunchDebug();
      toast.error(detail.title, {
        description: `${detail.description} · Permessi utente: ${JSON.stringify(debug)}`,
      });
    } finally {
      setSaving(false);
    }
  };

  /** Numero (con data) dell'ordine con cui si sta lanciando: quello del Gestionale, o quello scritto a mano. */
  const ordineVerificato = useRef("");
  const [senzaOrdine, setSenzaOrdine] = useState<{ docs: DocumentoScheda[]; occupato: boolean } | null>(null);
  const [ordineAMano, setOrdineAMano] = useState("");
  const apriLancio = () => { patch({ warehouseOnly: false, ...resetLaunchFilters() }); handleOpenChange(true); };
  const { can: puo } = usePermissions();
  /** Questo pulsante ha chiesto la conferma d'ordine e aspetta che prenda il numero per proseguire. */
  const aspettaOrdine = useRef(false);
  const [preparo, setPreparo] = useState(false);
  /**
   * «Invia al Flow» non si ferma più a chiedere l'ordine: la conferma d'ordine nasce da sola, col numero automatico.
   *  - c'è già confermata → si lancia;  - è in bozza → prende il numero;  - c'è il preventivo → diventa ordine;
   *  - non c'è niente → nasce dalla scheda (col cliente della scheda; se manca lo si sceglie).
   * Resta la finestra di prima solo se qualcosa non riesce o se chi lancia non può scrivere nel Gestionale.
   */
  const controllaOrdine = async () => {
    if (preparo) return;
    let docs: DocumentoScheda[] = [];
    let leggibile = true;
    try { docs = await documentiDellaScheda(schedaAttivaId()); } catch { leggibile = false; /* senza accesso al Gestionale: si chiede il numero a mano */ }
    const { preventivo, ordine } = documentiCorrenti(docs);
    if (ordine?.stato === "confermato") { ordineVerificato.current = numeroConData(ordine); apriLancio(); return; }
    const aMano = (ppOrder || String((readDesignState() as { passepartoutOrder?: string }).passepartoutOrder ?? "")).trim();
    const ripiego = () => { setOrdineAMano(aMano); setSenzaOrdine({ docs, occupato: false }); };
    if (!leggibile || !puo("gestionale", "write")) { ripiego(); return; }
    // l'ordine è stato fatto fuori dal Gestionale (Passepartout) ed è già scritto sulla scheda: vale quello
    if (!ordine && !preventivo && aMano) { ordineVerificato.current = aMano; apriLancio(); return; }
    setPreparo(true);
    try {
      let pronto: { numero: number | null; anno: number | null; serie: string; data: string } | null = null;
      if (ordine) pronto = await confermaDocumento(ordine.id);
      else if (preventivo) {
        if (preventivo.stato === "bozza") await confermaDocumento(preventivo.id);
        pronto = await ordineDaPreventivo(preventivo.id);
      }
      if (pronto) {
        avvisaDocumentiScheda();
        toast.success(`Conferma d'ordine n. ${numeroDocumento(pronto)} creata col numero automatico`);
        ordineVerificato.current = numeroConData(pronto); apriLancio();
        return;
      }
      // niente documenti: la conferma d'ordine nasce dalla scheda, nel Riepilogo (lì ci sono i conti)
      aspettaOrdine.current = true;
      chiediDocumentoCliente("ordine", true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
      avvisaDocumentiScheda();
      try { docs = await documentiDellaScheda(schedaAttivaId()); } catch { /* resta l'elenco di prima */ }
      setOrdineAMano(aMano); setSenzaOrdine({ docs, occupato: false });
    } finally { setPreparo(false); }
  };
  const controllaOrdineRef = useRef(controllaOrdine); controllaOrdineRef.current = controllaOrdine;
  // la conferma d'ordine chiesta da questo pulsante ha preso il numero: il lancio prosegue
  useEffect(() => ascoltaOrdinePronto((numero) => {
    if (!aspettaOrdine.current) return;
    aspettaOrdine.current = false;
    ordineVerificato.current = numero; apriLancio();
  }), []); // eslint-disable-line react-hooks/exhaustive-deps
  // arrivando dal Gestionale con «Manda al Flow»: il lancio parte da solo sulla scheda giusta
  useEffect(() => {
    if (!richiedeOrdine) return;
    const prova = () => { if (prendiLancioFlow()) void controllaOrdineRef.current(); };
    const t = setTimeout(prova, 900);
    window.addEventListener("officina:draft-state-loaded", prova);
    return () => { clearTimeout(t); window.removeEventListener("officina:draft-state-loaded", prova); };
  }, [richiedeOrdine]);
  const ordineDalPreventivo = async (preventivoId: string) => {
    setSenzaOrdine((s) => (s ? { ...s, occupato: true } : s));
    try {
      const o = await ordineDaPreventivo(preventivoId);
      avvisaDocumentiScheda();
      toast.success(`Conferma d'ordine n. ${numeroDocumento(o)} creata`);
      ordineVerificato.current = numeroConData({ numero: o.numero, anno: o.anno, serie: o.serie, data: o.data });
      setSenzaOrdine(null); apriLancio();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
      avvisaDocumentiScheda(); setSenzaOrdine(null);
    }
  };

  const triggerClass =
    variant === "primary"
      ? "inline-flex items-center gap-1.5 px-3 py-2 bg-primary text-primary-foreground rounded-sm text-xs uppercase tracking-wider font-semibold hover:bg-primary/90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
      : "inline-flex items-center gap-1.5 px-2 py-1 border border-ink/30 rounded-sm text-[10px] uppercase tracking-wider font-semibold text-ink/70 hover:bg-primary hover:text-primary-foreground hover:border-primary transition-colors disabled:opacity-40 disabled:cursor-not-allowed";

  return (
    <>
    <div className={wrapperClassName ?? "inline-flex items-center gap-2"}>
      <button
        type="button"
        disabled={disabled || preparo}
        className={triggerClassName ?? triggerClass}
        title={label}
        onClick={() => { if (richiedeOrdine) void controllaOrdine(); else apriLancio(); }}
      >
        <Workflow className={variant === "primary" ? "w-3.5 h-3.5" : "w-3 h-3"} />
        {label}
      </button>
      {!hideWarehouseShortcut && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => { patch({ warehouseOnly: true, ...resetLaunchFilters() }); handleOpenChange(true); }}
          className="inline-flex items-center gap-1.5 px-2 py-1 border border-ink/30 rounded-sm text-[10px] uppercase tracking-wider font-semibold text-ink/70 hover:bg-primary hover:text-primary-foreground hover:border-primary transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          title="Crea ordine senza lavorazione (solo magazzino)"
        >
          <PackageCheck className="w-3 h-3" />
          Solo magazzino
        </button>
      )}
    </div>
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-3xl w-[95vw] max-h-[90vh] overflow-y-auto">
        <DialogHeader className="pb-1">
          <DialogTitle className="font-display text-xl">{warehouseOnly ? "Solo magazzino" : "Crea commessa nel Flow"}</DialogTitle>
        </DialogHeader>

        <div className="space-y-3 py-1">
          <div>
            <Label htmlFor="titolo">Titolo</Label>
            <Input
              id="titolo"
              value={titolo}
              onChange={(e) => setTitolo(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <Label>Cliente</Label>
              <ContactSelect type="cliente" value={cliente} onChange={setCliente} />
            </div>
            <div>
              <Label htmlFor="importo">Importo €</Label>
              <Input
                id="importo"
                type="number"
                value={importo === 0 ? "" : importo}
                onChange={(e) => setImporto(parseFloat(e.target.value) || 0)}
                placeholder="0,00"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label>Tipo rif.</Label>
              <Select value={refType} onValueChange={(v) => setRefType(v as RefType)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="OC">OC — Ordine cliente</SelectItem>
                  <SelectItem value="PR">PR — Preventivo</SelectItem>
                  <SelectItem value="FT">FT — Fattura</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="col-span-2">
              <Label htmlFor="refnum">Numero riferimento</Label>
              <Input id="refnum" value={refNumber} onChange={(e) => setRefNumber(e.target.value)} placeholder="es. 12345" />
            </div>
          </div>

          <div>
            <Label htmlFor="prod">Prod. (nome progetto/film)</Label>
            <Input id="prod" value={prodName} onChange={(e) => setProdName(e.target.value)} placeholder="es. Avatar 3" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Priorità</Label>
              <Select value={priorita} onValueChange={(v) => setPriorita(v as CommessaPriorita)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="bassa">Bassa</SelectItem>
                  <SelectItem value="media">Media</SelectItem>
                  <SelectItem value="alta">Alta</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="scadenza">Scadenza <span className="text-muted-foreground text-[10px]">(opzionale · le date di fine sono per reparto)</span></Label>
              <Input
                id="scadenza"
                type="date"
                value={scadenza}
                onChange={(e) => setScadenza(e.target.value)}
              />
            </div>
          </div>

          <div>
            <Label>Consegna</Label>
            <Select value={delivery} onValueChange={(v) => setDelivery(v as FormState["delivery"])}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ritiro">Ritira il cliente</SelectItem>
                <SelectItem value="mezzo_proprio">Consegna Tecnofra</SelectItem>
                <SelectItem value="corriere">Consegna Corriere</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {delivery !== "ritiro" && <SceltaDestinazione clienteId={clienteIdScheda} scelta={destinazione} onChange={setDestinazione} />}

          <div>
            <Label htmlFor="note">Note</Label>
            <Textarea
              id="note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Note interne, indicazioni di lavorazione..."
              rows={2}
            />
          </div>

          {/* Sezione "Assegna operatore per reparto" rimossa: gli operatori si scelgono direttamente nella pagina Flow. */}

          {!warehouseOnly && inferredDepts.length > 1 && (
            <div className="border-2 border-primary/40 bg-primary/5 rounded-sm p-2.5 space-y-1.5">
              <div className="font-mono text-[10px] uppercase tracking-widest text-primary font-bold">
                Reparti da lanciare in Flow
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                {inferredDepts.map((d) => {
                  const excluded = excludedDepts.includes(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => toggleExcludedDept(d)}
                      className={`px-3 py-1.5 text-[11px] uppercase tracking-wider font-bold border-2 rounded-sm transition-colors ${
                        excluded
                          ? "border-ink/20 text-ink/40 line-through bg-muted"
                          : "bg-primary text-primary-foreground border-primary"
                      }`}
                    >
                      {DEPT_LABEL[d]} {excluded ? "· escluso" : "· attivo"}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Nessuna lavorazione da pianificare rilevata: il responsabile generale resta obbligatorio, quindi va potuto scegliere
              anche qui (prima il campo stava solo dentro la pianificazione e l'invio restava bloccato senza modo di uscirne). */}
          {!warehouseOnly && activeTasks.filter((t) => PLANNED_DEPTS.includes(t.dept)).length === 0 && (
            <div className="border-2 border-amber-600/50 bg-amber-50 rounded-sm p-2.5 space-y-2">
              <div className="font-mono text-[10px] uppercase tracking-widest text-amber-800 font-bold">Nessuna lavorazione da pianificare</div>
              <p className="text-[12px] text-amber-900">
                In questa scheda non trovo lavorazioni di reparto (tappezzeria, stampa, costruzione, montaggi…): per questo non compare la pianificazione con date e operatori.
                Se è una vendita di solo materiale va bene così, oppure chiudi e usa «Solo magazzino». Se invece le lavorazioni ci sono e qui non compaiono, non creare la commessa e segnalalo.
              </p>
              <div className="border border-ink/20 rounded-sm p-2 bg-background">
                <Label className="text-[10px]">Responsabile generale del progetto *</Label>
                <Select value={generalManager || ""} onValueChange={(v) => patch({ generalManager: v })}>
                  <SelectTrigger><SelectValue placeholder="Seleziona responsabile generale…" /></SelectTrigger>
                  <SelectContent>
                    {profiles.map((o) => (
                      <SelectItem key={o.id} value={o.id}>{o.display_name ?? o.id.slice(0, 8)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          {!warehouseOnly && activeTasks.filter((t) => PLANNED_DEPTS.includes(t.dept)).length > 0 && (() => {
            const plannedTasks = activeTasks.filter((t) => PLANNED_DEPTS.includes(t.dept));
            const currentTab = activePlanTab && plannedTasks.some((t) => t.key === activePlanTab)
              ? activePlanTab
              : plannedTasks[0].key;
            const task = plannedTasks.find((t) => t.key === currentTab) ?? plannedTasks[0];
            const d = task.key;
            const dept = task.dept;
            const p = planningFor(d);
            const ops = operatorsForDept(dept);
            // Task che possono bloccare il corrente: solo quelli nello stesso reparto,
            // con category diversa. (evitiamo cicli tra reparti diversi per semplicità)
            const blockerCandidates = plannedTasks.filter((t) => t.key !== task.key && t.dept === task.dept);
            const currentBlocker = taskBlockers[task.key] ?? (task.category ? suggestBlockerTask(task, plannedTasks) : null);
            return (
              <div className="border-2 border-destructive/40 bg-destructive/5 rounded-sm p-2.5 space-y-3">
                <div className="font-mono text-[10px] uppercase tracking-widest text-destructive font-bold">
                  Pianificazione obbligatoria · per ogni lavorazione
                </div>

                {/* Responsabile generale del progetto */}
                <div className="border border-ink/20 rounded-sm p-2 bg-background">
                  <Label className="text-[10px]">Responsabile generale del progetto *</Label>
                  <Select value={generalManager || ""} onValueChange={(v) => patch({ generalManager: v })}>
                    <SelectTrigger><SelectValue placeholder="Seleziona responsabile generale…" /></SelectTrigger>
                    <SelectContent>
                      {profiles.map((o) => (
                        <SelectItem key={o.id} value={o.id}>{o.display_name ?? o.id.slice(0, 8)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Tabs delle lavorazioni rilevate */}
                <div className="border-2 border-ink/20 rounded-sm bg-paper p-1.5">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground px-1 pb-1">
                    Lavorazioni da pianificare
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {plannedTasks.map((t) => {
                      const active = t.key === d;
                      const pp = planningFor(t.key);
                      const complete = pp.startDate && pp.endDate && pp.deliveryDate && pp.operatorIds.length > 0 &&
                        (pp.responsabile || pp.operatorIds.length === 1);
                      return (
                        <button
                          key={t.key}
                          type="button"
                          onClick={() => setActivePlanTab(t.key)}
                          className={`px-3 py-2 text-[12px] uppercase tracking-wider font-bold rounded-sm border-2 transition-all ${
                            active
                              ? "bg-primary text-primary-foreground border-primary shadow-md scale-[1.02]"
                              : complete
                                ? "bg-emerald-50 text-emerald-700 border-emerald-300 hover:border-emerald-500"
                                : "bg-background text-ink/70 border-ink/20 hover:border-ink"
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5">
                            {t.label}
                            <span className={`text-[10px] ${complete ? "" : "text-destructive"}`}>
                              {complete ? "✓" : "●"}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>


                <div className="border border-ink/20 rounded-sm p-2 space-y-2 bg-background">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                    Date specifiche di {task.label}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <Label className="text-[10px]">Inizio lavorazione *</Label>
                      <Input type="date" min="2024-01-01" max="2099-12-31" value={p.startDate}
                        onChange={(e) => patchPlanning(d, { startDate: e.target.value })} />
                    </div>
                    <div>
                      <Label className="text-[10px]">Fine lavorazione *</Label>
                      <Input type="date" min={p.startDate || "2024-01-01"} max="2099-12-31" value={p.endDate}
                        onChange={(e) => patchPlanning(d, { endDate: e.target.value })} />
                    </div>
                    <div>
                      <Label className="text-[10px]">Data consegna *</Label>
                      <Input type="date" min={p.endDate || p.startDate || "2024-01-01"} max="2099-12-31" value={p.deliveryDate}
                        onChange={(e) => patchPlanning(d, { deliveryDate: e.target.value })} />
                    </div>
                  </div>

                  {/* Mini-calendario pianificazione: mostra gli impegni esistenti per il reparto */}
                  {(() => {
                    const DEPT_TO_REP: Partial<Record<ProdDept, string>> = {
                      montaggi: "montaggi", laboratorio: "laboratorio", tappezzeria: "tappezzeria",
                      vendite: "vendite", magazzino: "magazzino", falegnameria: "falegnameria", stampa: "stampa",
                      taglio: "taglio", stampa_3d: "stampa_3d", assemblaggio: "assemblaggio",
                      progettazione: "progettazione",
                    };
                    const rep = DEPT_TO_REP[dept];
                    if (!rep) return null;
                    return (
                      <PlanningCalendarMini
                        reparto={rep}
                        startDate={p.startDate}
                        endDate={p.endDate}
                        deliveryDate={p.deliveryDate}
                        onPickDate={(field, ds) => patchPlanning(d, { [field]: ds } as any)}
                      />
                    );
                  })()}
                  <div>
                    <Label className="text-[10px]">Operatori impiegati *</Label>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {ops.length === 0 && (
                        <span className="text-[11px] text-muted-foreground">Nessun operatore disponibile</span>
                      )}
                      {ops.map((o) => {
                        const sel = p.operatorIds.includes(o.id);
                        return (
                          <button key={o.id} type="button"
                            onClick={() => toggleOperator(d, o.id)}
                            className={`px-2 py-1 text-[11px] border-2 rounded-sm transition-colors ${
                              sel ? "bg-primary text-primary-foreground border-primary" : "border-ink/20 text-ink/70 hover:border-ink"
                            }`}>
                            {o.display_name ?? o.id.slice(0, 8)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <Label className="text-[10px]">
                      Responsabile {task.label} {p.operatorIds.length > 1 ? "*" : ""}
                    </Label>
                    {p.operatorIds.length === 1 ? (
                      <div className="mt-1 flex items-center gap-2 px-3 py-2 border-2 border-emerald-400 bg-emerald-50 rounded-sm">
                        <span className="inline-flex h-5 px-1.5 items-center rounded-sm bg-emerald-600 text-white text-[9px] font-bold uppercase tracking-wider">
                          Auto
                        </span>
                        <span className="text-[12px] font-semibold text-emerald-900">
                          {ops.find((o) => o.id === p.operatorIds[0])?.display_name ?? "Operatore unico"}
                        </span>
                        <span className="text-[10px] text-emerald-700/80 ml-auto">
                          impostato automaticamente · unico operatore
                        </span>
                      </div>
                    ) : (
                      <>
                        <Select
                          value={p.responsabile || ""}
                          onValueChange={(v) => patchPlanning(d, { responsabile: v })}
                          disabled={p.operatorIds.length === 0}
                        >
                          <SelectTrigger className={p.operatorIds.length > 1 && !p.responsabile ? "border-destructive" : ""}>
                            <SelectValue placeholder={
                              p.operatorIds.length === 0
                                ? "Seleziona prima gli operatori…"
                                : "Seleziona responsabile…"
                            } />
                          </SelectTrigger>
                          <SelectContent>
                            {ops.filter((o) => p.operatorIds.includes(o.id)).map((o) => (
                              <SelectItem key={o.id} value={o.id}>{o.display_name ?? o.id.slice(0, 8)}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {p.operatorIds.length > 1 && !p.responsabile && (
                          <div className="text-[11px] text-destructive font-semibold mt-1">
                            ⚠ Con più operatori devi nominare un responsabile.
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Bloccata da: dropdown con le altre lavorazioni dello stesso reparto */}
                  {blockerCandidates.length > 0 && (
                    <div>
                      <Label className="text-[10px]">
                        Bloccata da <span className="text-muted-foreground normal-case tracking-normal">(opzionale — completa prima l'altra lavorazione)</span>
                      </Label>
                      <Select
                        value={currentBlocker ?? "__none__"}
                        onValueChange={(v) =>
                          setTaskBlockers((prev) => ({ ...prev, [task.key]: v === "__none__" ? null : v }))
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">Nessun blocco</SelectItem>
                          {blockerCandidates.map((b) => (
                            <SelectItem key={b.key} value={b.key}>{b.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                </div>
              </div>
            );
          })()}
        </div>

        <DialogFooter>
          <button
            type="button"
            onClick={() => { setForm({ ...initialForm, importo: defaultAmount, reparto: defaultReparto }); clearForm(); }}
            className="text-[11px] uppercase tracking-wider text-muted-foreground hover:text-destructive font-mono mr-auto"
          >
            Pulisci modulo
          </button>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>
            Annulla
          </Button>
          <Button onClick={submit} disabled={saving}>
            {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : warehouseOnly ? <PackageCheck className="w-4 h-4 mr-2" /> : <Workflow className="w-4 h-4 mr-2" />}
            {warehouseOnly ? "Avanti → Magazzino" : "Crea nel Flow"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <ConfirmToWarehouseDialog
      open={confirmOpen}
      onOpenChange={(v) => { setConfirmOpen(v); if (!v) setPendingPayload(null); }}
      title={pendingPayload?.mode === "warehouse" ? "Solo magazzino — dettagli ordine" : "Verifica materiali prima di lanciare in produzione"}
      materials={pendingPayload ? extractMaterialsFromSnapshot(pendingPayload.productionSnapshot) : []}
      defaultRef={refNumber ? `${refType}-${refNumber}` : ""}
      defaultProductionName={prodName}
      availableMacros={pendingPayload?.depts && pendingPayload.depts.length > 0
        ? Array.from(new Set(pendingPayload.depts.map(toMacroDept)))
        : undefined}
      defaultAssigneeByMacro={Object.entries(deptAssignees).reduce<Record<string, string>>((acc, [dept, uid]) => {
        if (uid) acc[toMacroDept(dept as ProdDept)] = uid;
        return acc;
      }, {})}
      onConfirm={onWarehouseConfirm}
      saving={saving}
    />
    {/* Prima del Flow: serve la conferma d'ordine della scheda */}
    <Dialog open={!!senzaOrdine} onOpenChange={(o) => { if (!o && !senzaOrdine?.occupato) setSenzaOrdine(null); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Prima serve la conferma d'ordine</DialogTitle></DialogHeader>
        {senzaOrdine && (() => {
          const { preventivo, ordine } = documentiCorrenti(senzaOrdine.docs);
          return (
            <div className="grid gap-3 text-sm">
              <p>Al Flow va un lavoro ordinato: questa scheda non ha ancora una conferma d'ordine col numero.</p>
              {ordine && ordine.stato === "bozza" && (
                <Button autoFocus variant="default" onClick={() => navigate(`/gestionale?doc=${ordine.id}`)}>Apri la conferma d'ordine in bozza e confermala</Button>
              )}
              {!ordine && preventivo?.stato === "confermato" && (
                <Button autoFocus disabled={senzaOrdine.occupato} onClick={() => void ordineDalPreventivo(preventivo.id)}>
                  Trasforma in ordine il preventivo n. {numeroDocumento(preventivo)} e continua
                </Button>
              )}
              {!ordine && (
                <Button autoFocus={preventivo?.stato !== "confermato"} variant={preventivo?.stato === "confermato" ? "outline" : "default"} disabled={senzaOrdine.occupato}
                  onClick={() => { setSenzaOrdine(null); chiediDocumentoCliente("ordine"); }}>
                  Crea direttamente la conferma d'ordine (numero automatico)
                </Button>
              )}
              {!ordine && !preventivo && (
                <Button variant="outline" disabled={senzaOrdine.occupato} onClick={() => { setSenzaOrdine(null); chiediDocumentoCliente("preventivo"); }}>Crea prima il preventivo</Button>
              )}
              <form className="grid gap-1.5 border-t border-ink/15 pt-3" onSubmit={(e) => {
                e.preventDefault();
                if (!ordineAMano.trim()) { toast.error("Scrivi numero e data dell'ordine"); return; }
                ordineVerificato.current = ordineAMano.trim(); setSenzaOrdine(null); apriLancio();
              }}>
                <Label htmlFor="ordine-a-mano">Ordine fatto fuori dal Gestionale (Passepartout): numero e data</Label>
                <div className="flex gap-2">
                  <Input id="ordine-a-mano" value={ordineAMano} onChange={(e) => setOrdineAMano(e.target.value)} placeholder="es. 88/2026 del 20/12/2026" />
                  <Button type="submit" variant="outline" disabled={senzaOrdine.occupato}>Continua</Button>
                </div>
              </form>
            </div>
          );
        })()}
      </DialogContent>
    </Dialog>
    </>
  );
};