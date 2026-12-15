import { useReadOnly } from "@/components/ReadOnlyBoundary";
import { forwardRef, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CalendarDays,
  Download,
  FileText,
  Hammer,
  Layers,
  Move,
  Package,
  Plus,
  Printer,
  Ruler,
  Save,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { eur, uid } from "@/lib/format";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ListinoPicker } from "@/components/falegnameria/ListinoPicker";
import { materialeDaListino } from "@/lib/falegnameria-listino";
import type { Articolo, Variante } from "@/lib/gestionale/types";
import { AdminUsersLink } from "@/components/AdminUsersLink";
import { HubLink } from "@/components/HubLink";
import { useCloudWorkspace } from "@/hooks/useCloudWorkspace";
import { LavorazioneGuidedForm, emptyGuided } from "@/components/shared/LavorazioneGuidedForm";
import { supabase } from "@/integrations/supabase/client";
import {
  loadSharedWorkshopMaterials,
  saveSharedWorkshopMaterials,
  loadSharedWorkshopWorkers,
  saveSharedWorkshopWorkers,
  starterWorkshopMaterials,
  workerBaseRal,
  workerHourlyCost,
  workerInail,
  workerInps,
  workerTfr,
  type WorkshopMaterial,
  type WorkshopMaterialCategory,
  type WorkshopFreeMaterial,
} from "@/lib/workshop-shared";
import { fetchDipendenti, filterDipendentiByMacro, dipendenteHourlyCost, type Dipendente } from "@/lib/dipendenti";
import { pieceTotal } from "@/lib/piece";
import { convertLength } from "@/lib/perimeter";
import { computeNesting } from "@/lib/nesting";
import type { Catalog as CalcCatalog, PieceLine } from "@/components/calculator/types";
import {
  TrasferteCalculator,
  defaultTrasferte,
  computeTrasferteTotalsFromConfig,
  type TrasferteConfig,
} from "@/components/montaggi/TrasferteCalculator";

/** Nº pannelli reali ottenuti dal nesting del Laboratorio sul pezzo Lab. */
const labPiecePanels = (lp: PieceLine, cat: CalcCatalog): number => {
  try {
    const groups = computeNesting([lp], cat);
    const g = groups[0];
    if (!g) return 0;
    if (typeof g.sheetsNeeded === "number" && g.sheetsNeeded > 0) return g.sheetsNeeded;
    // Fallback rotolo / non-lastra: distinti sheetIndex degli items.
    const idxs = new Set<number>();
    g.items.forEach((it) => { if (typeof it.sheetIndex === "number") idxs.add(it.sheetIndex); });
    return idxs.size > 0 ? idxs.size : (g.items.length > 0 ? 1 : 0);
  } catch {
    return 0;
  }
};
/** Etichetta della voce Lab (per la cella "Voce" della riga materiale). */
const labPieceVoceLabel = (lp: PieceLine): string => {
  const name = lp.productName || "Pezzo Laboratorio";
  const dim = `${lp.width || "?"}×${lp.height || "?"} ${lp.dimUnit}`;
  return `Lab · ${name} · ${dim}`;
};

/** Costo cadauno (€) di un pannello del Laboratorio: pieceTotal / quantità del pezzo Lab. */
const labPieceUnitCost = (lp: PieceLine, cat: CalcCatalog): number => {
  const qty = Math.max(1, Math.floor(Number(lp.quantity) || 1));
  return pieceTotal(lp, cat) / qty;
};
/** Area in m² del singolo pannello Lab (senza margini di lavorazione). */
const labPieceAreaM2 = (lp: PieceLine): number => {
  const w = convertLength(Number(lp.width) || 0, lp.dimUnit, "m");
  const h = convertLength(Number(lp.height) || 0, lp.dimUnit, "m");
  return Math.max(0, w * h);
};
/** Dimensioni di un elemento del disegnatore in metri. */
const elementDimsM = (el: DrawingElement): { w: number; h: number } => {
  const u = el.unit === "mm" ? "mm" : "cm";
  return {
    w: convertLength(Number(el.w) || 0, u, "m"),
    h: convertLength(Number(el.h) || 0, u, "m"),
  };
};
/** Area in m² di un elemento del disegnatore (w × h espressi in mm o cm). */
const elementAreaM2 = (el: DrawingElement): number => {
  const { w, h } = elementDimsM(el);
  return Math.max(0, w * h);
};
/** Dimensioni del pannello Lab in metri. */
const labPieceDimsM = (lp: PieceLine): { w: number; h: number } => ({
  w: convertLength(Number(lp.width) || 0, lp.dimUnit, "m"),
  h: convertLength(Number(lp.height) || 0, lp.dimUnit, "m"),
});
/**
 * Nesting reale: quanti pannelli (ew × eh) servono per ricavare un elemento (W × H),
 * considerando rotazione e tiling (split su più pannelli se l'elemento è più grande).
 * Restituisce 0 se le dimensioni non sono valide.
 */
const panelsNeededForElement = (el: DrawingElement, lp: PieceLine): number => {
  const { w: ew, h: eh } = elementDimsM(el);
  const { w: pw, h: ph } = labPieceDimsM(lp);
  if (ew <= 0 || eh <= 0 || pw <= 0 || ph <= 0) return 0;
  const eps = 1e-6;
  // Orientamento naturale
  const tileA = Math.ceil(ew / pw - eps) * Math.ceil(eh / ph - eps);
  // Orientamento ruotato
  const tileB = Math.ceil(ew / ph - eps) * Math.ceil(eh / pw - eps);
  return Math.max(1, Math.min(tileA, tileB));
};
/** Etichetta breve per il select dei pezzi Lab. */
const labPieceOptionLabel = (lp: PieceLine, idx: number): string => {
  const name = lp.productName || `Pezzo Lab #${idx + 1}`;
  const dim = `${lp.width || "?"}×${lp.height || "?"} ${lp.dimUnit}`;
  const qty = Math.max(1, Math.floor(Number(lp.quantity) || 1));
  return `#${String(idx + 1).padStart(2, "0")} · ${name} · ${dim} · ×${qty}`;
};



type WorkerProfile = {
  id: string;
  name: string;
  hourlyRate?: number;
  ral: number;
  inpsPct: number;
  inailPct: number;
  tfrPct: number;
  extraCosts: number;
  annualHours: number;
};

type LaborLine = { id: string; workerId: string; hours: number };
type TransportLine = { id: string; description: string; quantity: number; unitCost: number };
type MaterialCategory = WorkshopMaterialCategory;
type WoodMaterial = WorkshopMaterial;
type MaterialLine = {
  id: string;
  materialId: string;
  quantity: number;
  unitCost?: number;
  /** Se true, il materiale è prelevato dal Laboratorio: `quantity` = nº pannelli,
   *  `unitCost` = costo cadauno calcolato sul pezzo Lab collegato. */
  fromLab?: boolean;
  labPieceId?: string | null;
  /** Materiale scritto a mano per questo progetto, non registrato in archivio. */
  custom?: WorkshopFreeMaterial;
};
/** I blocchi di «Materiali utilizzati»: i tre settori dell'archivio più la sezione libera. */
type Settore = MaterialCategory | "libera";
type ShapeType = "rect" | "l" | "base";
type DrawingElement = {
  id: string;
  type: ShapeType;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  d: number;
  unit: "mm" | "cm";
  materialIds: string[];
  /** Se true, oltre alla preview grafica si stima quanti pannelli Lab servono. */
  fromLab?: boolean;
  labPieceId?: string | null;
};
type WoodSection = "progetto" | "materiali" | "lavoratori" | "disegno";

type WoodProject = {
  name: string;
  description: string;
  customer: string;
  date: string;
  workers: WorkerProfile[];
  labor: LaborLine[];
  transports: TransportLine[];
  materialCatalog: WoodMaterial[];
  materials: MaterialLine[];
  marginPct: number;
  /** Come Falegnameria va sul preventivo: una riga sola «Costo costruzione» oppure le voci una per una. */
  quoteMode?: "insieme" | "dettaglio";
  elements: DrawingElement[];
  /** Calcolo trasferta squadra (montaggio in cantiere). */
  trasferte?: import("@/components/montaggi/TrasferteCalculator").TrasferteConfig;
  guided?: import("@/components/shared/LavorazioneGuidedForm").GuidedValue;
};

type LegacyMaterialLine = Partial<WoodMaterial> & Partial<MaterialLine> & { id: string };
type StoredWoodProject = Omit<Partial<WoodProject>, "materials"> & { materials?: LegacyMaterialLine[] };

type FalegnameriaProps = {
  embedded?: boolean;
  /** Catalogo del Laboratorio (reparto Stampa) usato per il pulsante
   *  "Prendi materiale da Laboratorio". */
  labCatalog?: import("@/components/calculator/types").Catalog;
  /** Pezzi presenti in Laboratorio da cui si possono prelevare i pannelli. */
  labPieces?: import("@/components/calculator/types").PieceLine[];
};


const STORAGE_KEY = "officina:falegnameria-module:v2";
const LEGACY_STORAGE_KEY = "officina:falegnameria-module:v1";

const defaultWorkers: WorkerProfile[] = [
  { id: uid(), name: "Falegname senior", hourlyRate: 0, ral: 0, inpsPct: 30, inailPct: 3, tfrPct: 8.33, extraCosts: 0, annualHours: 1720 },
  { id: uid(), name: "Falegname junior", hourlyRate: 0, ral: 0, inpsPct: 30, inailPct: 3, tfrPct: 8.33, extraCosts: 0, annualHours: 1720 },
  { id: uid(), name: "Apprendista", hourlyRate: 0, ral: 0, inpsPct: 24, inailPct: 3, tfrPct: 8.33, extraCosts: 0, annualHours: 1720 },
];

const starterMaterials = starterWorkshopMaterials;

const initialProject = (): WoodProject => ({
  name: "Nuovo manufatto",
  description: "",
  customer: "",
  date: new Date().toISOString().slice(0, 10),
  workers: defaultWorkers,
  labor: [{ id: uid(), workerId: defaultWorkers[0].id, hours: 1 }],
  transports: [],
  materialCatalog: starterMaterials(),
  materials: [],
  marginPct: 30,
  elements: [],
});

const categoryLabel: Record<MaterialCategory, string> = {
  legno: "Legno",
  plastica: "Plastica / Plexiglass",
  accessori: "Accessori e minuteria",
};

const categoryDefaults: Record<MaterialCategory, Partial<WoodMaterial>> = {
  legno: { name: "Nuovo legno", detail: "Pannello", thickness: 18, width: 252, height: 125, sizeUnit: "cm", unit: "pz" },
  plastica: { name: "Nuova plastica", detail: "Lastra", thickness: 5, width: 205, height: 305, sizeUnit: "cm", unit: "pz" },
  accessori: { name: "Nuovo accessorio", detail: "Voce personalizzata", thickness: 0, width: 0, height: 0, sizeUnit: "cm", unit: "pz" },
};

const sectionTabs: { key: WoodSection; label: string; icon: typeof FileText }[] = [
  { key: "progetto", label: "Progetto", icon: FileText },
  { key: "materiali", label: "Materiali", icon: Package },
  
  { key: "disegno", label: "Disegnatore", icon: Ruler },
];

const hydrateProject = (rawProject: StoredWoodProject): WoodProject => {
  const base = initialProject();
  const legacyRows = Array.isArray(rawProject.materials) ? rawProject.materials : [];
  const legacyCatalog = legacyRows
    .filter((m) => m.category && m.name && !m.materialId && !m.custom)
    .map((m) => ({
      id: m.id,
      category: m.category as MaterialCategory,
      name: m.name ?? "Materiale",
      detail: m.detail ?? "",
      thickness: Number(m.thickness) || 0,
      width: Number(m.width) || 0,
      height: Number(m.height) || 0,
      sizeUnit: (m.sizeUnit === "mm" ? "mm" : "cm") as "mm" | "cm",
      unit: m.unit ?? "pz",
      unitCost: Number(m.unitCost) || 0,
    }));
  const catalog = rawProject.materialCatalog?.length ? rawProject.materialCatalog : legacyCatalog.length ? legacyCatalog : base.materialCatalog;
  const materials = legacyRows.map((m) => ({
    id: m.materialId || m.custom ? m.id : uid(),
    materialId: m.custom ? "" : m.materialId ?? m.id,
    quantity: Number(m.quantity) || 1,
    unitCost: typeof m.unitCost === "number" && (m.materialId || m.custom) ? m.unitCost : undefined,
    ...(m.fromLab ? { fromLab: true, labPieceId: m.labPieceId ?? null } : {}),
    ...(m.custom ? { custom: { name: String(m.custom.name ?? ""), unit: String(m.custom.unit ?? "pz"), category: (["legno", "plastica", "accessori"].includes(m.custom.category) ? m.custom.category : "legno") as MaterialCategory, ...(m.custom.listinoVarianteId ? { listinoVarianteId: String(m.custom.listinoVarianteId), listinoCodice: String(m.custom.listinoCodice ?? "") } : {}), ...(m.custom.libera ? { libera: true } : {}) } } : {}),
  }));

  return {
    ...base,
    ...rawProject,
    workers: rawProject.workers?.length ? rawProject.workers : base.workers,
    labor: rawProject.labor?.length ? rawProject.labor : base.labor,
    transports: Array.isArray(rawProject.transports) ? rawProject.transports : [],
    materialCatalog: catalog,
    materials,
    elements: Array.isArray(rawProject.elements) ? rawProject.elements : [],
  };
};

const materialLabel = (m?: WoodMaterial) => {
  if (!m) return "Materiale non selezionato";
  const size = m.width || m.height ? ` · ${m.width}×${m.height} ${m.sizeUnit}` : "";
  const thickness = m.thickness ? ` · ${m.thickness} mm` : "";
  return `${m.name}${thickness}${size}${m.detail ? ` · ${m.detail}` : ""}`;
};

const drawElement = (ctx: CanvasRenderingContext2D, el: DrawingElement, selected: boolean, materials: WoodMaterial[]) => {
  const root = getComputedStyle(document.documentElement);
  const ink = `hsl(${root.getPropertyValue("--ink")})`;
  const dept = `hsl(${root.getPropertyValue("--dept")})`;
  const soft = `hsl(${root.getPropertyValue("--dept-soft")})`;
  const paper = `hsl(${root.getPropertyValue("--paper")})`;
  ctx.save();
  ctx.lineWidth = selected ? 4 : 2;
  ctx.strokeStyle = selected ? dept : ink;
  ctx.fillStyle = soft;
  if (el.type === "l") {
    const cutW = el.w * 0.42;
    const cutH = el.h * 0.42;
    ctx.beginPath();
    ctx.moveTo(el.x, el.y);
    ctx.lineTo(el.x + el.w, el.y);
    ctx.lineTo(el.x + el.w, el.y + el.h - cutH);
    ctx.lineTo(el.x + cutW, el.y + el.h - cutH);
    ctx.lineTo(el.x + cutW, el.y + el.h);
    ctx.lineTo(el.x, el.y + el.h);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.fillRect(el.x, el.y, el.w, el.h);
    ctx.strokeRect(el.x, el.y, el.w, el.h);
  }
  ctx.fillStyle = ink;
  ctx.font = "600 13px Inter, sans-serif";
  ctx.fillText(el.label || "Elemento", el.x + 10, el.y + 22);
  ctx.font = "500 11px JetBrains Mono, monospace";
  ctx.fillText(`${el.w}×${el.h}×${el.d} ${el.unit}`, el.x + 10, el.y + Math.max(42, el.h - 12));
  if (el.materialIds.length) {
    const firstMaterial = materials.find((m) => m.id === el.materialIds[0]);
    ctx.fillStyle = dept;
    ctx.fillRect(el.x + 8, el.y + 30, Math.min(el.w - 16, 150), 18);
    ctx.fillStyle = paper;
    ctx.font = "600 10px Inter, sans-serif";
    ctx.fillText(materialLabel(firstMaterial).slice(0, 22), el.x + 14, el.y + 43);
  }
  ctx.restore();
};

export default function Falegnameria({ embedded = false, labCatalog, labPieces }: FalegnameriaProps) {
  const readOnly = useReadOnly();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{ id: string; offsetX: number; offsetY: number } | null>(null);
  const [project, setProject] = useState<WoodProject>(() => initialProject());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [section, setSection] = useState<WoodSection>("progetto");
  const [projectReady, setProjectReady] = useState(false);
  const [profiles, setProfiles] = useState<{ id: string; display_name: string | null; settori?: string[] | null }[]>([]);
  const [dips, setDips] = useState<Dipendente[]>([]);
  useEffect(() => {
    supabase.from("profiles").select("id, display_name, settori").then(({ data }) => {
      if (data) setProfiles(data as never);
    });
  }, []);
  useEffect(() => {
    let cancelled = false;
    fetchDipendenti(true).then((all) => {
      if (!cancelled) setDips(filterDipendentiByMacro(all, "laboratorio"));
    });
    return () => { cancelled = true; };
  }, []);
  const draftId = (typeof window !== "undefined" && localStorage.getItem("officina:active-draft")) || "default";
  const DRAFT_STORAGE_KEY = `${STORAGE_KEY}:${draftId}`;
  const cloud = useCloudWorkspace<WoodProject | null>(`falegnameria_project:${draftId}`, null, {
    localStorageKeys: [DRAFT_STORAGE_KEY, STORAGE_KEY, LEGACY_STORAGE_KEY],
    hydrate: (raw) => hydrateProject(raw as WoodProject),
  });
  const lastAppliedRef = useRef<string>("");

  useEffect(() => {
    if (!cloud.ready) return;
    if (cloud.state) {
      const serialized = JSON.stringify(cloud.state);
      if (serialized !== lastAppliedRef.current) {
        lastAppliedRef.current = serialized;
        setProject({
          ...cloud.state,
          materialCatalog: loadSharedWorkshopMaterials(starterMaterials()),
          workers: loadSharedWorkshopWorkers(cloud.state.workers?.length ? cloud.state.workers : defaultWorkers),
        });
      }
    } else {
      setProject((p) => ({
        ...p,
        materialCatalog: loadSharedWorkshopMaterials(p.materialCatalog),
        workers: loadSharedWorkshopWorkers(p.workers),
      }));
    }
    setProjectReady(true);
  }, [cloud.ready, cloud.state]);

  useEffect(() => {
    if (!projectReady || readOnly) return;
    saveSharedWorkshopMaterials(project.materialCatalog);
    saveSharedWorkshopWorkers(project.workers);
    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(project));
    window.dispatchEvent(new Event("workshop-summary-updated"));
    const serialized = JSON.stringify(project);
    if (serialized !== lastAppliedRef.current && cloud.ready) {
      lastAppliedRef.current = serialized;
      cloud.setState(project);
    }
  }, [project, projectReady, cloud.ready, readOnly]);

  const saveProject = () => {
    if (readOnly) return;
    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(project));
    toast.success("Progetto Falegnameria salvato");
  };

  const materialById = useMemo(() => new Map(project.materialCatalog.map((m) => [m.id, m])), [project.materialCatalog]);

  const labPieceById = useMemo(() => {
    const m = new Map<string, PieceLine>();
    (labPieces ?? []).forEach((p) => m.set(p.id, p));
    return m;
  }, [labPieces]);
  const effectiveLineUnitCost = (line: MaterialLine, item?: WoodMaterial): number => {
    if (line.fromLab && line.labPieceId && labCatalog) {
      // Se l'utente ha sovrascritto il "costo a noi" sulla riga, vince quello.
      if (typeof line.unitCost === "number" && line.unitCost > 0) return line.unitCost;
      const lp = labPieceById.get(line.labPieceId);
      if (lp) return labPieceUnitCost(lp, labCatalog);
    }
    return line.unitCost ?? item?.unitCost ?? 0;
  };
  /** Nº pannelli auto = pannelli effettivi calcolati dal nesting del Laboratorio
   *  per il pezzo Lab collegato (stesso valore che vede l'utente in Laboratorio). */
  const autoPanelsForLabPiece = (labPieceId: string): number => {
    const lp = labPieceById.get(labPieceId);
    if (!lp || !labCatalog) return 0;
    return labPiecePanels(lp, labCatalog);
  };
  const effectiveLineQuantity = (line: MaterialLine): number => {
    if (line.fromLab && line.labPieceId) return autoPanelsForLabPiece(line.labPieceId);
    return line.quantity;
  };

  const totals = useMemo(() => {
    const labor = project.labor.reduce((sum, line) => {
      // Supporta sia ID di tipo `dip:<uuid>` (Dipendenti del DB) sia ID dei worker
      // del progetto. Senza questo, le righe con dipendenti reali venivano contate 0.
      const dip = line.workerId.startsWith("dip:")
        ? dips.find((d) => `dip:${d.id}` === line.workerId)
        : undefined;
      if (dip) return sum + dipendenteHourlyCost(dip) * line.hours;
      const worker = project.workers.find((w) => w.id === line.workerId);
      return sum + (worker ? workerHourlyCost(worker) * line.hours : 0);
    }, 0);
    const transports = project.transports.reduce((sum, line) => sum + line.quantity * line.unitCost, 0);
    let labMaterials = 0;
    const materialsByCategory = project.materials.reduce(
      (acc, line) => {
        const item = materialById.get(line.materialId);
        const unit = effectiveLineUnitCost(line, item);
        const qty = effectiveLineQuantity(line);
        const lineTotal = qty * unit;
        // Le righe "Da Laboratorio" vengono sempre conteggiate come materie prime
        // (categoria legno) anche se non c'è un item del catalogo corrispondente,
        // così non si perde il costo nel preventivo.
        if (line.fromLab && line.labPieceId) {
          labMaterials += lineTotal;
          return { ...acc, legno: acc.legno + lineTotal };
        }
        const lineCategory = line.custom?.category ?? item?.category;
        if (!lineCategory) return acc;
        return { ...acc, [lineCategory]: acc[lineCategory] + lineTotal };
      },
      { legno: 0, plastica: 0, accessori: 0 } as Record<MaterialCategory, number>,
    );
    const rawMaterials = materialsByCategory.legno + materialsByCategory.plastica;
    // Montaggio = trasferta squadra (carburante, ore viaggio, vitto, alloggio) + trasporti vari
    const workersAuto = project.labor.filter((l) => l.workerId).length || 1;
    const workersHourlyTotal = project.labor.reduce((sum, line) => {
      const dip = line.workerId.startsWith("dip:")
        ? dips.find((d) => `dip:${d.id}` === line.workerId)
        : undefined;
      if (dip) return sum + dipendenteHourlyCost(dip);
      const worker = project.workers.find((w) => w.id === line.workerId);
      return sum + (worker ? workerHourlyCost(worker) : 0);
    }, 0);
    const trasferteTotals = project.trasferte
      ? computeTrasferteTotalsFromConfig(project.trasferte, workersAuto, workersHourlyTotal)
      : null;
    const trasferta = trasferteTotals?.total ?? 0;
    const montaggio = trasferta + transports;
    const production = labor + rawMaterials + materialsByCategory.accessori + montaggio;
    // Il margine vale sul costo costruzione; i trasporti passano al cliente a costo.
    const marginEuro = Math.max(0, production - transports) * (Math.max(0, Number(project.marginPct) || 0) / 100);
    const sale = production + marginEuro;
    return { labor, transports, trasferta, montaggio, materialsByCategory, labMaterials, rawMaterials, production, marginEuro, sale, markupPct: production ? (marginEuro / production) * 100 : 0 };
  }, [materialById, project, labPieceById, labCatalog, dips]);


  // Manodopera e montaggio come li calcola questa pagina: il Riepilogo generale li riprende da qui.
  const oreTotali = project.labor.reduce((sum, line) => sum + (Number(line.hours) || 0), 0);
  useEffect(() => {
    if (!projectReady) return;
    localStorage.setItem(`officina:falegnameria-costi:${draftId}`, JSON.stringify({ manodopera: totals.labor, ore: oreTotali, montaggio: totals.trasferta }));
    window.dispatchEvent(new Event("workshop-summary-updated"));
  }, [projectReady, draftId, totals.labor, totals.trasferta, oreTotali]);

  const selectedElement = project.elements.find((el) => el.id === selectedId) ?? null;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const root = getComputedStyle(document.documentElement);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = `hsl(${root.getPropertyValue("--paper")})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = `hsl(${root.getPropertyValue("--border")})`;
    ctx.lineWidth = 1;
    for (let x = 0; x <= canvas.width; x += 24) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke();
    }
    for (let y = 0; y <= canvas.height; y += 24) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke();
    }
    project.elements.forEach((el) => drawElement(ctx, el, el.id === selectedId, project.materialCatalog));
  }, [project.elements, project.materialCatalog, selectedId]);

  const updateProject = (patch: Partial<WoodProject>) => { if (!readOnly) setProject((p) => ({ ...p, ...patch })); };
  const updateWorker = (id: string, patch: Partial<WorkerProfile>) =>
    updateProject({ workers: project.workers.map((w) => (w.id === id ? { ...w, ...patch } : w)) });
  const updateMaterialCatalog = (id: string, patch: Partial<WoodMaterial>) =>
    updateProject({ materialCatalog: project.materialCatalog.map((m) => (m.id === id ? { ...m, ...patch } : m)) });
  const updateMaterialLine = (id: string, patch: Partial<MaterialLine>) =>
    updateProject({ materials: project.materials.map((m) => (m.id === id ? { ...m, ...patch } : m)) });
  const updateElement = (id: string, patch: Partial<DrawingElement>) =>
    updateProject({ elements: project.elements.map((el) => (el.id === id ? { ...el, ...patch } : el)) });

  const addCatalogMaterial = (category: MaterialCategory) => {
    const defaults = categoryDefaults[category];
    updateProject({
      materialCatalog: [...project.materialCatalog, { id: uid(), category, name: defaults.name ?? "", detail: defaults.detail ?? "", thickness: defaults.thickness ?? 0, width: defaults.width ?? 0, height: defaults.height ?? 0, sizeUnit: defaults.sizeUnit ?? "cm", unit: defaults.unit ?? "pz", unitCost: 0 }],
    });
  };

  const addMaterialLine = (category?: MaterialCategory) => {
    const first = category ? project.materialCatalog.find((m) => m.category === category) : project.materialCatalog[0];
    if (!first) {
      toast.info(category ? `In archivio non c'è ancora niente per «${categoryLabel[category]}»: aggiungilo qui sotto in «Archivio materiali», oppure scrivi la voce a mano.` : "Inserisci prima un materiale nella sottosezione Materiali");
      setSection("materiali");
      return;
    }
    updateProject({ materials: [...project.materials, { id: uid(), materialId: first.id, quantity: 1 }] });
  };

  const addFreeMaterialLine = (category: MaterialCategory, libera = false) => {
    updateProject({ materials: [...project.materials, { id: uid(), materialId: "", quantity: 1, unitCost: 0, custom: { name: "", unit: "pz", category, ...(libera ? { libera: true } : {}) } }] });
  };

  const addListinoLine = (category: MaterialCategory, articolo: Articolo, variante: Variante, libera = false) => {
    const riga = materialeDaListino(articolo, variante, category, libera);
    updateProject({ materials: [...project.materials, { id: uid(), materialId: "", quantity: 1, ...riga }] });
  };

  const addElement = (type: ShapeType) => {
    const el: DrawingElement = { id: uid(), type, label: type === "l" ? "Elemento a L" : "Elemento", x: 80 + project.elements.length * 24, y: 70 + project.elements.length * 18, w: 180, h: 110, d: 18, unit: "mm", materialIds: [] };
    updateProject({ elements: [...project.elements, el] });
    setSelectedId(el.id);
  };

  const pointOnCanvas = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * canvas.width,
      y: ((clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const hitElement = (clientX: number, clientY: number) => {
    const point = pointOnCanvas(clientX, clientY);
    if (!point) return null;
    return [...project.elements].reverse().find((el) => point.x >= el.x && point.x <= el.x + el.w && point.y >= el.y && point.y <= el.y + el.h) ?? null;
  };

  const handlePointerDown = (clientX: number, clientY: number) => {
    const hit = hitElement(clientX, clientY);
    setSelectedId(hit?.id ?? null);
    const point = pointOnCanvas(clientX, clientY);
    if (!readOnly && hit && point) dragRef.current = { id: hit.id, offsetX: point.x - hit.x, offsetY: point.y - hit.y };
  };

  const handlePointerMove = (clientX: number, clientY: number) => {
    const drag = dragRef.current;
    const point = pointOnCanvas(clientX, clientY);
    if (readOnly || !drag || !point) return;
    updateElement(drag.id, { x: Math.max(0, Math.round(point.x - drag.offsetX)), y: Math.max(0, Math.round(point.y - drag.offsetY)) });
  };

  const nudgeSelected = (dx: number, dy: number) => {
    if (!selectedElement) return;
    updateElement(selectedElement.id, { x: Math.max(0, selectedElement.x + dx), y: Math.max(0, selectedElement.y + dy) });
  };

  const exportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement("a");
    link.download = `${project.name || "disegno-falegnameria"}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  };

  const exportPdf = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const win = window.open("", "_blank");
    if (!win) return;
    win.document.write(`<html><head><title>${project.name}</title></head><body style="font-family:sans-serif;margin:32px"><h1>${project.name}</h1><img src="${canvas.toDataURL("image/png")}" style="max-width:100%"/><script>window.print()</script></body></html>`);
    win.document.close();
  };

  const content = (
    <>
      {!embedded && (
        <header className="sticky top-0 z-20 border-b-2 border-dept bg-paper">
          <div className="container flex items-center justify-between gap-4 py-4">
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-sm bg-dept text-dept-foreground"><Hammer className="h-5 w-5" /></div>
              <div>
                <h1 className="font-display text-2xl font-semibold leading-none">Falegnameria</h1>
                <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Progetti, costi e disegno tecnico</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              
              <AdminUsersLink variant="outline" />
              <Button onClick={saveProject}><Save className="h-4 w-4" />Salva</Button>
            </div>
          </div>
        </header>
      )}

        <main className={embedded ? "grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]" : "container grid gap-6 py-8 xl:grid-cols-[minmax(0,1fr)_360px]"}>
        <section className="space-y-6">
          <Card className="border-2 border-dept shadow-soft">
            <CardHeader className="gap-4 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle className="flex items-center gap-2"><Hammer className="h-5 w-5" />Falegnameria</CardTitle>
              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                {sectionTabs.map((tab) => {
                  const Icon = tab.icon;
                  return (
                    <Button data-readonly-allow key={tab.key} type="button" size="sm" variant={section === tab.key ? "default" : "outline"} onClick={() => setSection(tab.key)}>
                      <Icon className="h-4 w-4" />{tab.label}
                    </Button>
                  );
                })}
              </div>
            </CardHeader>
          </Card>

          {section === "progetto" && (
            <ProjectSection
              part="progetto"
              project={project}
              updateProject={updateProject}
              updateMaterialLine={updateMaterialLine}
              addMaterialLine={addMaterialLine}
              addFreeMaterialLine={addFreeMaterialLine} addListinoLine={addListinoLine}
              labCatalog={labCatalog}
              labPieces={labPieces}
              dips={dips}
            />
          )}


          {section === "lavoratori" && <WorkersSection project={project} updateProject={updateProject} updateWorker={updateWorker} />}
          {section === "materiali" && (
            <ProjectSection
              part="materiali"
              project={project}
              updateProject={updateProject}
              updateMaterialLine={updateMaterialLine}
              addMaterialLine={addMaterialLine}
              addFreeMaterialLine={addFreeMaterialLine} addListinoLine={addListinoLine}
              labCatalog={labCatalog}
              labPieces={labPieces}
              dips={dips}
            />
          )}
          {section === "materiali" && <MaterialsSection project={project} addCatalogMaterial={addCatalogMaterial} updateMaterialCatalog={updateMaterialCatalog} updateProject={updateProject} />}
          {section === "disegno" && (
            <Card className="border-2 border-dept shadow-soft print:hidden">
              <CardHeader className="flex-row items-center justify-between gap-4">
                <CardTitle className="flex items-center gap-2"><Ruler className="h-5 w-5" />Disegnatore manufatti</CardTitle>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => addElement("rect")}>Rettangolo</Button>
                  <Button size="sm" variant="outline" onClick={() => addElement("l")}>L-shape</Button>
                  <Button size="sm" variant="outline" onClick={() => addElement("base")}>Forma base</Button>
                </div>
              </CardHeader>
              <CardContent className="grid gap-4 lg:grid-cols-[1fr_320px]">
                <div className="space-y-3">
                  <canvas
                    ref={canvasRef}
                    width={860}
                    height={520}
                    className="w-full cursor-move rounded-sm border-2 border-ink bg-paper"
                    onMouseDown={(e) => handlePointerDown(e.clientX, e.clientY)}
                    onMouseMove={(e) => handlePointerMove(e.clientX, e.clientY)}
                    onMouseUp={() => { dragRef.current = null; }}
                    onMouseLeave={() => { dragRef.current = null; }}
                  />
                  <div className="flex flex-wrap items-center gap-2 rounded-sm border border-border bg-background p-2">
                    <Move className="h-4 w-4 text-muted-foreground" />
                    <Button type="button" size="icon" variant="outline" disabled={!selectedElement} onClick={() => nudgeSelected(-10, 0)}><ArrowLeft className="h-4 w-4" /></Button>
                    <Button type="button" size="icon" variant="outline" disabled={!selectedElement} onClick={() => nudgeSelected(10, 0)}><ArrowRight className="h-4 w-4" /></Button>
                    <Button type="button" size="icon" variant="outline" disabled={!selectedElement} onClick={() => nudgeSelected(0, -10)}><ArrowUp className="h-4 w-4" /></Button>
                    <Button type="button" size="icon" variant="outline" disabled={!selectedElement} onClick={() => nudgeSelected(0, 10)}><ArrowDown className="h-4 w-4" /></Button>
                    <Button size="sm" variant="outline" data-readonly-allow onClick={exportPng}><Download className="h-4 w-4" />PNG</Button>
                    <Button size="sm" variant="outline" data-readonly-allow onClick={exportPdf}><Printer className="h-4 w-4" />PDF</Button>
                  </div>
                </div>
                <div className="space-y-3 rounded-sm border border-border bg-background p-3">
                  {selectedElement ? <>
                    <Field label="Etichetta"><Input value={selectedElement.label} onChange={(e) => updateElement(selectedElement.id, { label: e.target.value })} /></Field>
                    <div className="grid grid-cols-2 gap-2">
                      <NumberInput value={selectedElement.w} onChange={(w) => updateElement(selectedElement.id, { w })} prefix="Larghezza" />
                      <NumberInput value={selectedElement.h} onChange={(h) => updateElement(selectedElement.id, { h })} prefix="Altezza" />
                      <NumberInput value={selectedElement.d} onChange={(d) => updateElement(selectedElement.id, { d })} prefix="Profondità" />
                      <select className="h-10 rounded-md border border-input bg-background px-3 text-sm" value={selectedElement.unit} onChange={(e) => updateElement(selectedElement.id, { unit: e.target.value as "mm" | "cm" })}><option value="mm">mm</option><option value="cm">cm</option></select>
                    </div>
                    <div className="grid grid-cols-2 gap-2"><NumberInput value={selectedElement.x} onChange={(x) => updateElement(selectedElement.id, { x })} prefix="X" /><NumberInput value={selectedElement.y} onChange={(y) => updateElement(selectedElement.id, { y })} prefix="Y" /></div>
                    <Label>Materiali associati</Label>
                    <div className="max-h-48 space-y-1 overflow-auto rounded-sm border border-border p-2">
                      {project.materialCatalog.map((m) => <label key={m.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selectedElement.materialIds.includes(m.id)} onChange={(e) => updateElement(selectedElement.id, { materialIds: e.target.checked ? [...selectedElement.materialIds, m.id] : selectedElement.materialIds.filter((id) => id !== m.id) })} />{materialLabel(m)}</label>)}
                    </div>
                    <div className="space-y-2 border-t border-border pt-3">
                      <Label className="flex items-center gap-2"><Layers className="h-4 w-4" />Prendi materiale da Laboratorio</Label>
                      <Button
                        type="button"
                        size="sm"
                        variant={selectedElement.fromLab ? "default" : "outline"}
                        onClick={() => updateElement(selectedElement.id, { fromLab: !selectedElement.fromLab })}
                      >
                        <Layers className="h-4 w-4" />{selectedElement.fromLab ? "Materiale dal Laboratorio" : "Prendi dal Laboratorio"}
                      </Button>
                      {selectedElement.fromLab && (
                        <>
                          {(labPieces?.length ?? 0) === 0 ? (
                            <p className="text-xs text-destructive">Nessun pezzo in Laboratorio · creane uno per poterlo collegare</p>
                          ) : (
                            <select
                              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                              value={selectedElement.labPieceId ?? ""}
                              onChange={(e) => updateElement(selectedElement.id, { labPieceId: e.target.value || null })}
                            >
                              <option value="">— Scegli pezzo Laboratorio —</option>
                              {(labPieces ?? []).map((lp, i) => (
                                <option key={lp.id} value={lp.id}>{labPieceOptionLabel(lp, i)}</option>
                              ))}
                            </select>
                          )}
                          {(() => {
                            const lp = (labPieces ?? []).find((p) => p.id === selectedElement.labPieceId);
                            if (!lp || !labCatalog) return null;
                            const panels = labPiecePanels(lp, labCatalog);
                            const cad = labPieceUnitCost(lp, labCatalog);
                            const tot = panels * cad;
                            return (
                              <div className="grid grid-cols-3 gap-2 rounded-sm border border-dept/30 bg-dept-soft/40 p-2 text-xs">
                                <div><div className="label-cap">Pannelli (nesting)</div><div className="font-mono font-semibold">{panels || "—"}</div></div>
                                <div><div className="label-cap">Cadauno</div><div className="font-mono">{eur(cad)}</div></div>
                                <div><div className="label-cap">Totale</div><div className="font-mono font-semibold">{eur(tot)}</div></div>
                              </div>
                            );
                          })()}
                        </>
                      )}
                    </div>
                    <Button variant="destructive" size="sm" onClick={() => { updateProject({ elements: project.elements.filter((el) => el.id !== selectedElement.id) }); setSelectedId(null); }}><Trash2 className="h-4 w-4" />Elimina elemento</Button>
                  </> : <p className="text-sm text-muted-foreground">Seleziona o trascina un elemento sul disegno per quote e materiali.</p>}
                  <div className="space-y-2 border-t border-border pt-3">
                    <Label className="flex items-center gap-2"><Layers className="h-4 w-4" />Elementi</Label>
                    {project.elements.map((el) => <button data-readonly-allow="true" key={el.id} type="button" onClick={() => setSelectedId(el.id)} className={`w-full rounded-sm border p-2 text-left text-sm ${selectedId === el.id ? "border-dept bg-dept-soft" : "border-border bg-card"}`}>{el.label} · {el.w}×{el.h}×{el.d} {el.unit}</button>)}

                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </section>

        <aside className="space-y-6 xl:sticky xl:top-24 xl:self-start">
          <Card className="border-2 border-dept bg-paper shadow-soft">
            <CardHeader><CardTitle>Riepilogo preventivo</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <Summary label="Totale manodopera" value={totals.labor} />
              <Summary label="Totale montaggio" value={totals.montaggio} />
              {totals.trasferta > 0 && (
                <Summary label="— di cui trasferta squadra" value={totals.trasferta} />
              )}
              {totals.transports > 0 && (
                <Summary label="— di cui trasporti / extra" value={totals.transports} />
              )}
              <Summary label="Totale materie prime" value={totals.rawMaterials} />
              {totals.labMaterials > 0 && (
                <Summary label="— di cui da Laboratorio" value={totals.labMaterials} />
              )}
              <Summary label="Totale accessori" value={totals.materialsByCategory.accessori} />
              <div className="rule-line" />
              <Summary label="Costo totale produzione" value={totals.production} strong />
              <Field label="Margine desiderato %"><NumberInput value={project.marginPct} onChange={(marginPct) => updateProject({ marginPct })} prefix="Margine %" /></Field>
              <Summary label="Margine in euro" value={totals.marginEuro} />
              <Summary label="Markup" value={totals.markupPct} suffix="%" />
              <div className="rounded-sm bg-dept p-4 text-dept-foreground"><div className="text-xs uppercase tracking-[0.2em] opacity-80">Prezzo vendita consigliato</div><div className="font-mono text-3xl font-bold">{eur(totals.sale)}</div></div>
              <div className="space-y-1.5 print:hidden">
                <Label className="label-cap block">Nel preventivo</Label>
                <div className="grid grid-cols-2 gap-1" role="group" aria-label="Come va nel preventivo">
                  {([["insieme", "Tutto insieme"], ["dettaglio", "Voci in dettaglio"]] as const).map(([modo, testo]) => (
                    <Button key={modo} type="button" size="sm" variant={(project.quoteMode ?? "insieme") === modo ? "default" : "outline"} aria-pressed={(project.quoteMode ?? "insieme") === modo} onClick={() => updateProject({ quoteMode: modo })}>{testo}</Button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">{(project.quoteMode ?? "insieme") === "insieme" ? "Una riga sola «Costo costruzione» con il totale di tutte le voci." : "Materiali, manodopera e montaggio una riga per voce."} Il trasporto va sempre in una riga a parte.</p>
              </div>
              <div className="flex flex-wrap gap-2 print:hidden"><Button onClick={saveProject}><Save className="h-4 w-4" />Salva</Button><Button variant="outline" data-readonly-allow onClick={() => window.print()}><Printer className="h-4 w-4" />Anteprima stampabile</Button></div>
            </CardContent>
          </Card>
        </aside>
      </main>
    </>
  );

  return embedded ? content : <div data-dept="falegnameria" className="min-h-screen bg-dept-soft/50 text-foreground">{content}</div>;
}

const ProjectSection = ({ part, project, updateProject, updateMaterialLine, addMaterialLine, addFreeMaterialLine, addListinoLine, labCatalog, labPieces, dips }: { part: "progetto" | "materiali"; project: WoodProject; updateProject: (patch: Partial<WoodProject>) => void; updateMaterialLine: (id: string, patch: Partial<MaterialLine>) => void; addMaterialLine: (category?: MaterialCategory) => void; addFreeMaterialLine: (category: MaterialCategory, libera?: boolean) => void; addListinoLine: (category: MaterialCategory, articolo: Articolo, variante: Variante, libera?: boolean) => void; labCatalog?: CalcCatalog; labPieces?: PieceLine[]; dips: Dipendente[] }) => {
  const materialById = new Map(project.materialCatalog.map((m) => [m.id, m]));
  const labPiecesArr = labPieces ?? [];
  const labPieceFor = (id?: string | null) => (id ? labPiecesArr.find((p) => p.id === id) : undefined);
  const [listinoPer, setListinoPer] = useState<Settore | null>(null);
  // Una riga sta nel settore del suo materiale; quelle che non lo dichiarano restano nel legno, per non sparire.
  const settoreDi = (line: MaterialLine): Settore => line.custom?.libera ? "libera" : line.custom?.category ?? materialById.get(line.materialId)?.category ?? "legno";
  const totaleRiga = (line: MaterialLine) => {
    if (!line.fromLab) return line.quantity * (line.unitCost ?? materialById.get(line.materialId)?.unitCost ?? 0);
    const lp = labPieceFor(line.labPieceId);
    if (!lp || !labCatalog) return 0;
    const unit = typeof line.unitCost === "number" && line.unitCost > 0 ? line.unitCost : labPieceUnitCost(lp, labCatalog);
    return labPiecePanels(lp, labCatalog) * unit;
  };
  const renderUsageRows = (category: Settore, emptyText: string) => {
    const allowedCatalog = project.materialCatalog.filter((m) => m.category === category);
    const rows = project.materials.filter((line) => settoreDi(line) === category);

    return <div className="space-y-3">
      {rows.map((line) => {
        const item = materialById.get(line.materialId);
        const fallbackUnit = line.unitCost ?? item?.unitCost ?? 0;
        const lp = line.fromLab ? labPieceFor(line.labPieceId) : undefined;
        const labUnit = lp && labCatalog ? labPieceUnitCost(lp, labCatalog) : 0;
        // "Costo a noi" override: se l'utente ha digitato un valore in modalità Lab,
        // quello vince sull'auto calcolato dal nesting del Laboratorio.
        const hasOverride = line.fromLab && typeof line.unitCost === "number" && line.unitCost > 0;
        const unitCost = line.fromLab
          ? (hasOverride ? (line.unitCost as number) : labUnit)
          : fallbackUnit;
        // Nº pannelli automatico = pannelli effettivamente calcolati dal nesting del Laboratorio
        // su questo pezzo Lab (es. 3 pannelli necessari per ricavare quel pezzo).
        const autoPanels = line.fromLab && lp && labCatalog ? labPiecePanels(lp, labCatalog) : 0;
        const qty = line.fromLab ? autoPanels : line.quantity;
        return <div key={line.id} className="rounded-sm border border-border bg-background p-3 space-y-2">
          <div className="grid items-end gap-3 grid-cols-[repeat(auto-fit,minmax(110px,1fr))]">
          <div className="col-span-2 min-w-0">
          <Field label={line.custom?.listinoVarianteId ? `Dal listino del Gestionale${line.custom.listinoCodice ? ` · ${line.custom.listinoCodice}` : ""}` : line.custom ? "Scritta a mano" : "Dall'archivio di Falegnameria"}>
            {line.custom ? (
              <Input value={line.custom.name} onChange={(e) => updateMaterialLine(line.id, { custom: { ...line.custom!, name: e.target.value } })} placeholder="Scrivi il materiale" />
            ) : line.fromLab && lp ? (
              <div
                className="flex h-10 items-center rounded-md border border-input bg-muted px-3 text-sm font-medium truncate"
                title={labPieceVoceLabel(lp)}
              >
                {labPieceVoceLabel(lp)}
              </div>
            ) : (
              <select className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={line.materialId} onChange={(e) => updateMaterialLine(line.id, { materialId: e.target.value, unitCost: undefined })}>
                {allowedCatalog.map((m) => <option key={m.id} value={m.id}>{categoryLabel[m.category]} · {materialLabel(m)}</option>)}
              </select>
            )}
          </Field>
          </div>
          <Field label="Unità">{line.custom
            ? <Input value={line.custom.unit} onChange={(e) => updateMaterialLine(line.id, { custom: { ...line.custom!, unit: e.target.value } })} placeholder="pz" />
            : <div className="flex h-10 items-center rounded-md border border-input bg-muted px-3 text-sm">{line.fromLab ? "pannelli" : (item?.unit ?? "unità")}</div>}</Field>
          <Field label={line.fromLab ? "Nº pannelli (auto)" : "Quantità"}>
            {line.fromLab ? (
              <div className="flex h-10 items-center rounded-md border border-input bg-muted px-3 font-mono text-sm font-semibold" title="Pannelli necessari calcolati dal nesting del Laboratorio per questo pezzo Lab.">
                {qty || "—"}
              </div>
            ) : (
              <NumberInput value={line.quantity} onChange={(quantity) => updateMaterialLine(line.id, { quantity })} prefix="Qtà" />
            )}
          </Field>
          <Field label={line.fromLab ? "Costo a noi €/pannello" : "Prezzo unitario"}>
            {line.fromLab ? (
              <div className="flex items-stretch gap-1">
                <NumberInput
                  value={unitCost}
                  onChange={(value) => updateMaterialLine(line.id, { unitCost: value > 0 ? value : undefined })}
                  prefix="€/pann."
                />
                {hasOverride && (
                  <button
                    type="button"
                    className="rounded-md border border-input bg-muted px-2 text-xs hover:bg-accent"
                    title={`Ripristina valore automatico dal Laboratorio (${eur(labUnit)})`}
                    onClick={() => updateMaterialLine(line.id, { unitCost: undefined })}
                  >Auto</button>
                )}
              </div>
            ) : (
              <NumberInput value={unitCost} onChange={(value) => updateMaterialLine(line.id, { unitCost: value })} prefix="€/unità" />
            )}
          </Field>
          <Field label="Totale"><div className="flex h-10 items-center font-mono font-semibold">{eur(qty * unitCost)}</div></Field>
          <RemoveButton onClick={() => updateProject({ materials: project.materials.filter((row) => row.id !== line.id) })} />
          </div>
          {!line.custom && <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant={line.fromLab ? "default" : "outline"}
              onClick={() => updateMaterialLine(line.id, { fromLab: !line.fromLab, labPieceId: line.fromLab ? null : line.labPieceId ?? null })}
              title="Se attivo, il materiale viene prelevato dal Laboratorio: il prezzo cadauno è calcolato sul pezzo Lab collegato e i pannelli arrivano dal nesting degli elementi disegnati."
            >
              <Layers className="h-4 w-4" />{line.fromLab ? "Da Laboratorio" : "Prendi da Laboratorio"}
            </Button>
            {line.fromLab && (
              labPiecesArr.length === 0 ? (
                <span className="text-xs text-destructive">Nessun pezzo in Laboratorio · creane uno per poterlo collegare</span>
              ) : (
                <select
                  className="h-9 flex-1 min-w-[200px] rounded-md border border-input bg-background px-2 text-sm"
                  value={line.labPieceId ?? ""}
                  onChange={(e) => updateMaterialLine(line.id, { labPieceId: e.target.value || null })}
                >
                  <option value="">— Scegli pezzo Laboratorio —</option>
                  {labPiecesArr.map((p, i) => (
                    <option key={p.id} value={p.id}>{labPieceOptionLabel(p, i)}</option>
                  ))}
                </select>
              )
            )}
            {line.fromLab && lp && labCatalog && (
              <div className="font-mono text-xs text-muted-foreground">
                {qty === 0
                  ? "Pannelli non calcolabili — verifica dimensioni del pezzo Lab e listino"
                  : <>{qty} pannell{qty === 1 ? "o" : "i"} × {eur(unitCost)} = <span className="font-semibold text-foreground">{eur(qty * unitCost)}</span> <span className="opacity-70">(da nesting Laboratorio)</span></>}
              </div>
            )}
          </div>}
        </div>;
      })}
      {rows.length === 0 && <p className="rounded-sm border border-dashed border-border bg-background p-3 text-sm text-muted-foreground">{emptyText}</p>}
    </div>;
  };

  const nomeSettore = (k: Settore) => (k === "libera" ? "Sezione libera" : categoryLabel[k]);
  const settori: { key: Settore; vuoto: string }[] = [
    { key: "legno", vuoto: "Nessun materiale in legno: pannelli, listelli, multistrati." },
    { key: "plastica", vuoto: "Nessuna plastica: plexiglass, PVC, policarbonato." },
    { key: "accessori", vuoto: "Nessun accessorio: ferramenta, viti, cerniere." },
    { key: "libera", vuoto: "Qui metti prodotti o materiali che non sono a magazzino né in archivio: scrivi nome, unità, quantità e prezzo." },
  ];



  // I materiali del progetto si compilano nella scheda Materiali; qui restano dati, ore, montaggio e trasporti.
  if (part === "materiali") return <>
    <Card className="border-2 border-dept shadow-soft">
      <CardHeader><CardTitle>Materiali di questo progetto</CardTitle></CardHeader>
      <CardContent className="space-y-6">
        {settori.map(({ key, vuoto }) => {
          const totale = project.materials.filter((l) => settoreDi(l) === key).reduce((sum, l) => sum + totaleRiga(l), 0);
          return <section key={key} aria-label={nomeSettore(key)} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-2">
              <h3 className="font-display text-lg font-semibold">{nomeSettore(key)} <span className="ml-2 font-mono text-sm font-normal text-muted-foreground">{eur(totale)}</span></h3>
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button size="sm"><Plus className="h-4 w-4" />Aggiungi a {nomeSettore(key)}</Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setListinoPer(key)}>Dal listino del Gestionale</DropdownMenuItem>
                  {key !== "libera" && <DropdownMenuItem onSelect={() => addMaterialLine(key)}>Dall'archivio di Falegnameria</DropdownMenuItem>}
                  <DropdownMenuItem onSelect={() => (key === "libera" ? addFreeMaterialLine("legno", true) : addFreeMaterialLine(key))}>Scrivi a mano</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            {renderUsageRows(key, vuoto)}
          </section>;
        })}
      </CardContent>
    </Card>
    <ListinoPicker
      open={listinoPer !== null}
      settore={listinoPer ? nomeSettore(listinoPer) : ""}
      onClose={() => setListinoPer(null)}
      onPick={(articolo, variante) => { if (listinoPer === "libera") addListinoLine("legno", articolo, variante, true); else if (listinoPer) addListinoLine(listinoPer, articolo, variante); }}
    />
  </>;

  return <>
    <Card className="border-2 border-dept shadow-soft">
      <CardHeader><CardTitle className="flex items-center gap-2"><FileText className="h-5 w-5" />Dati progetto</CardTitle></CardHeader>
      <CardContent className="grid gap-4 md:grid-cols-2">
        <Field label="Nome progetto"><Input value={project.name} onChange={(e) => updateProject({ name: e.target.value })} /></Field>
        <Field label="Cliente"><Input value={project.customer} onChange={(e) => updateProject({ customer: e.target.value })} /></Field>
        <Field label="Data"><Input type="date" value={project.date} onChange={(e) => updateProject({ date: e.target.value })} /></Field>
        <Field label="Descrizione"><Input value={project.description} onChange={(e) => updateProject({ description: e.target.value })} /></Field>
      </CardContent>
    </Card>

    <LaborUsageSection project={project} updateProject={updateProject} dips={dips} />
    <MontaggioSection project={project} updateProject={updateProject} dips={dips} />
    <TransportUsageSection project={project} updateProject={updateProject} />
  </>;
};

const MontaggioSection = ({ project, updateProject, dips }: { project: WoodProject; updateProject: (patch: Partial<WoodProject>) => void; dips: Dipendente[] }) => {
  const cfg = project.trasferte ?? defaultTrasferte();
  const workersAuto = project.labor.filter((l) => l.workerId).length || 1;
  const workersHourlyTotal = project.labor.reduce((sum, line) => {
    const dip = line.workerId.startsWith("dip:")
      ? dips.find((d) => `dip:${d.id}` === line.workerId)
      : undefined;
    if (dip) return sum + dipendenteHourlyCost(dip);
    const worker = project.workers.find((w) => w.id === line.workerId);
    return sum + (worker ? workerHourlyCost(worker) : 0);
  }, 0);
  const hasData = !!project.trasferte;
  return (
    <Card className="border-2 border-dept shadow-soft">
      <CardHeader className="gap-3 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle>Montaggio in cantiere · trasferta squadra</CardTitle>
        {hasData && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              if (window.confirm("Rimuovere tutti i dati del montaggio (trasferta squadra)?")) {
                updateProject({ trasferte: undefined });
              }
            }}
            title="Rimuovi montaggio: azzera trasferta squadra"
          >
            <Trash2 className="h-4 w-4" />
            Svuota
          </Button>
        )}
      </CardHeader>
      <CardContent>
        <TrasferteCalculator
          cfg={cfg}
          workersAuto={workersAuto}
          workersHourlyTotal={workersHourlyTotal}
          onChange={(trasferte) => updateProject({ trasferte })}
        />
      </CardContent>
    </Card>
  );
};

const TransportUsageSection = ({ project, updateProject }: { project: WoodProject; updateProject: (patch: Partial<WoodProject>) => void }) => (
  <Card className="border-2 border-dept shadow-soft">
    <CardHeader className="gap-3 sm:flex-row sm:items-center sm:justify-between">
      <CardTitle>Trasporti</CardTitle>
      <div className="flex items-center gap-2">
        {project.transports.length > 0 && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              if (window.confirm(`Rimuovere tutti i ${project.transports.length} trasporti?`)) {
                updateProject({ transports: [] });
              }
            }}
            title="Svuota tutti i trasporti"
          >
            <Trash2 className="h-4 w-4" />
            Svuota
          </Button>
        )}
        <Button size="sm" onClick={() => updateProject({ transports: [...project.transports, { id: uid(), description: "Trasporto", quantity: 1, unitCost: 0 }] })}><Plus className="h-4 w-4" />Trasporto</Button>
      </div>
    </CardHeader>
    <CardContent className="space-y-3">
      {project.transports.map((line) => (
        <div key={line.id} className="rounded-sm border border-border bg-background p-3">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(220px,1fr)_110px_130px_110px_40px] xl:items-end">
          <Field label="Descrizione"><Input value={line.description} onChange={(e) => updateProject({ transports: project.transports.map((t) => t.id === line.id ? { ...t, description: e.target.value } : t) })} /></Field>
          <Field label="Quantità"><NumberInput value={line.quantity} onChange={(quantity) => updateProject({ transports: project.transports.map((t) => t.id === line.id ? { ...t, quantity } : t) })} prefix="Qtà" /></Field>
          <Field label="Prezzo unitario"><NumberInput value={line.unitCost} onChange={(unitCost) => updateProject({ transports: project.transports.map((t) => t.id === line.id ? { ...t, unitCost } : t) })} prefix="€/unità" /></Field>
          <Field label="Totale"><div className="flex h-10 items-center font-mono font-semibold">{eur(line.quantity * line.unitCost)}</div></Field>
          <IconButton onClick={() => updateProject({ transports: project.transports.filter((t) => t.id !== line.id) })} />
          </div>
        </div>
      ))}
      {project.transports.length === 0 && <p className="rounded-sm border border-border bg-background p-3 text-sm text-muted-foreground">Aggiungi qui consegne, ritiri, noleggi o altri costi di trasporto.</p>}
    </CardContent>
  </Card>
);

const LaborUsageSection = ({ project, updateProject, dips }: { project: WoodProject; updateProject: (patch: Partial<WoodProject>) => void; dips: Dipendente[] }) => {
  const costOf = (id: string) => {
    const d = dips.find((x) => `dip:${x.id}` === id);
    if (d) return dipendenteHourlyCost(d);
    const w = project.workers.find((x) => x.id === id);
    return w ? workerHourlyCost(w) : 0;
  };
  const nameOf = (id: string) => {
    const d = dips.find((x) => `dip:${x.id}` === id);
    if (d) return d.nome + (d.funzione ? ` · ${d.funzione}` : "");
    return project.workers.find((x) => x.id === id)?.name ?? "—";
  };
  const options = dips.map((d) => ({ id: `dip:${d.id}`, label: `${d.nome}${d.funzione ? ` · ${d.funzione}` : ""} · ${eur(dipendenteHourlyCost(d))}/h` }));
  return (
  <Card className="border-2 border-dept shadow-soft">
    <CardHeader className="gap-3 sm:flex-row sm:items-center sm:justify-between"><CardTitle>Lavoratori e ore</CardTitle><Button size="sm" onClick={() => updateProject({ labor: [...project.labor, { id: uid(), workerId: options[0]?.id ?? "", hours: 1 }] })}><Plus className="h-4 w-4" />Riga</Button></CardHeader>
    <CardContent className="space-y-3">
      {project.labor.map((line) => {
        const hourly = costOf(line.workerId);
        return <div key={line.id} className="rounded-sm border border-border bg-background p-3">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(240px,1fr)_120px_120px_40px] xl:items-end">
          <Field label="Lavoratore">
            <select className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={line.workerId} onChange={(e) => updateProject({ labor: project.labor.map((l) => l.id === line.id ? { ...l, workerId: e.target.value } : l) })}>
              <option value="">— Seleziona dipendente —</option>
              {line.workerId && !options.some((o) => o.id === line.workerId) && (
                <option value={line.workerId}>{nameOf(line.workerId)} (non più disponibile)</option>
              )}
              {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </Field>
          <Field label="Ore lavorate"><NumberInput value={line.hours} onChange={(hours) => updateProject({ labor: project.labor.map((l) => l.id === line.id ? { ...l, hours } : l) })} prefix="Ore" /></Field>
          <Field label="Totale"><div className="flex h-10 items-center font-mono font-semibold">{eur(hourly * line.hours)}</div></Field>
          <IconButton onClick={() => updateProject({ labor: project.labor.filter((l) => l.id !== line.id) })} />
          </div>
        </div>;
      })}
      {options.length === 0 && (
        <p className="rounded-sm border border-border bg-background p-3 text-sm text-muted-foreground">Nessun dipendente assegnato al macroreparto Laboratorio. Aggiungili dalla sezione Dipendenti nell'Hub.</p>
      )}
    </CardContent>
  </Card>
  );
};


const WorkersSection = ({ project, updateProject, updateWorker }: { project: WoodProject; updateProject: (patch: Partial<WoodProject>) => void; updateWorker: (id: string, patch: Partial<WorkerProfile>) => void }) => (
  <>
    <Card className="border-2 border-dept shadow-soft">
      <CardHeader className="gap-3 sm:flex-row sm:items-center sm:justify-between"><CardTitle>Archivio lavoratori</CardTitle><Button size="sm" onClick={() => updateProject({ workers: [...project.workers, { id: uid(), name: "Nuovo profilo", hourlyRate: 0, ral: 0, inpsPct: 30, inailPct: 3, tfrPct: 8.33, extraCosts: 0, annualHours: 1720 }] })}><Plus className="h-4 w-4" />Profilo</Button></CardHeader>
      <CardContent className="space-y-3">
        {project.workers.map((w) => (
          <div key={w.id} className="rounded-sm border border-border bg-background p-3">
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(220px,1.35fr)_130px_130px_140px_150px] xl:items-end">
              <Field label="Tipo lavoratore"><Input value={w.name} onChange={(e) => updateWorker(w.id, { name: e.target.value })} /></Field>
              <Field label="Netto orario"><NumberInput value={w.hourlyRate ?? 0} onChange={(hourlyRate) => updateWorker(w.id, { hourlyRate })} prefix="€/h" /></Field>
              <Field label="Ore annue"><NumberInput value={w.annualHours} onChange={(annualHours) => updateWorker(w.id, { annualHours })} prefix="Ore annue" /></Field>
              <Field label="Costo azienda/h"><div className="flex h-10 items-center rounded-md border border-input bg-muted px-3 font-mono text-sm font-semibold text-dept">{eur(workerHourlyCost(w))}/h</div></Field>
              <Field label="Costo giornata 8h"><div className="flex h-10 items-center rounded-md border border-input bg-muted px-3 font-mono text-sm font-semibold text-dept">{eur(workerHourlyCost(w) * 8)}</div></Field>
            </div>
            <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-5 xl:items-end">
              <Field label="RAL calcolata"><ReadOnlyMoney value={workerBaseRal(w)} /></Field>
              <Field label="INPS"><ReadOnlyMoney value={workerInps(w)} /></Field>
              <Field label="INAIL"><ReadOnlyMoney value={workerInail(w)} /></Field>
              <Field label="TFR"><ReadOnlyMoney value={workerTfr(w)} /></Field>
              <Field label="Costi extra"><NumberInput value={w.extraCosts} onChange={(extraCosts) => updateWorker(w.id, { extraCosts })} prefix="Extra" /></Field>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  </>
);

const MaterialsSection = ({ project, addCatalogMaterial, updateMaterialCatalog, updateProject }: { project: WoodProject; addCatalogMaterial: (category: MaterialCategory) => void; updateMaterialCatalog: (id: string, patch: Partial<WoodMaterial>) => void; updateProject: (patch: Partial<WoodProject>) => void }) => {
  return <>
    <Card className="border-2 border-dept shadow-soft">
      <CardHeader><CardTitle>Archivio materiali</CardTitle><p className="text-sm text-muted-foreground">I materiali che usi di solito, con il loro prezzo: da qui li richiami nel progetto con «Aggiungi».</p></CardHeader>
      <CardContent className="space-y-5">
        {(["legno", "plastica", "accessori"] as MaterialCategory[]).map((category) => (
          <div key={category} className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-display text-xl font-semibold">{categoryLabel[category]}</h3><Button size="sm" variant="outline" onClick={() => addCatalogMaterial(category)}><Plus className="h-4 w-4" />Materiale</Button></div>
            {project.materialCatalog.filter((m) => m.category === category).map((m) => (
              <div key={m.id} className="rounded-sm border border-border bg-background p-3">
                <div className="grid items-end gap-3 grid-cols-[repeat(auto-fit,minmax(130px,1fr))]">
                <Field label="Tipo"><Input value={m.name} onChange={(e) => updateMaterialCatalog(m.id, { name: e.target.value })} placeholder="Tipo" /></Field>
                <Field label="Descrizione"><Input value={m.detail} onChange={(e) => updateMaterialCatalog(m.id, { detail: e.target.value })} placeholder="Note" /></Field>
                <Field label="Spessore"><NumberInput value={m.thickness} onChange={(thickness) => updateMaterialCatalog(m.id, { thickness })} prefix="mm" /></Field>
                <Field label="Larghezza"><NumberInput value={m.width} onChange={(width) => updateMaterialCatalog(m.id, { width })} prefix="Larg." /></Field>
                <Field label="Altezza"><NumberInput value={m.height} onChange={(height) => updateMaterialCatalog(m.id, { height })} prefix="Alt." /></Field>
                <Field label="Unità misura"><select className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={m.sizeUnit} onChange={(e) => updateMaterialCatalog(m.id, { sizeUnit: e.target.value as "cm" | "mm" })}><option value="cm">cm</option><option value="mm">mm</option></select></Field>
                <Field label="Unità prezzo"><Input value={m.unit} onChange={(e) => updateMaterialCatalog(m.id, { unit: e.target.value })} placeholder="mq" /></Field>
                <Field label="Prezzo"><NumberInput value={m.unitCost} onChange={(unitCost) => updateMaterialCatalog(m.id, { unitCost })} prefix="€/unità" /></Field>
                <IconButton onClick={() => updateProject({ materialCatalog: project.materialCatalog.filter((row) => row.id !== m.id), materials: project.materials.filter((row) => row.materialId !== m.id), elements: project.elements.map((el) => ({ ...el, materialIds: el.materialIds.filter((id) => id !== m.id) })) })} />
                </div>
              </div>
            ))}
          </div>
        ))}
      </CardContent>
    </Card>

  </>;
};

const Field = forwardRef<HTMLDivElement, { label: string; children: ReactNode }>(({ label, children }, ref) => <div ref={ref} className="min-w-0 space-y-1.5"><Label className="label-cap block leading-tight">{label}</Label>{children}</div>);
Field.displayName = "Field";
const ReadOnlyMoney = ({ value }: { value: number }) => <div className="flex h-10 items-center rounded-md border border-input bg-muted px-3 font-mono text-sm font-semibold">{eur(value)}</div>;
const NumberInput = ({ value, onChange, prefix }: { value: number; onChange: (n: number) => void; prefix?: string }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (Number.isFinite(value) && value !== 0 ? String(value) : "");
  return <Input className="font-mono" type="number" min="0" step="0.01" value={shown} onChange={(e) => { setDraft(e.target.value); onChange(e.target.value === "" ? 0 : Number(e.target.value) || 0); }} onBlur={() => setDraft(null)} placeholder={prefix ?? "0"} title={prefix} />;
};
const IconButton = ({ onClick }: { onClick: () => void }) => <Button className="self-end justify-self-start xl:justify-self-end" type="button" size="icon" variant="ghost" onClick={onClick} aria-label="Elimina riga"><Trash2 className="h-4 w-4" /></Button>;
const RemoveButton = ({ onClick }: { onClick: () => void }) => <Button className="self-end border-destructive/40 text-destructive hover:bg-destructive hover:text-destructive-foreground" type="button" size="sm" variant="outline" onClick={onClick} aria-label="Togli riga"><Trash2 className="h-4 w-4" />Togli</Button>;
const Summary = ({ label, value, strong, suffix }: { label: string; value: number; strong?: boolean; suffix?: string }) => <div className="flex items-center justify-between gap-4"><span className="text-sm text-muted-foreground">{label}</span><span className={`font-mono ${strong ? "text-xl font-bold text-dept" : "font-semibold"}`}>{suffix ? `${value.toFixed(2)}${suffix}` : eur(value)}</span></div>;
