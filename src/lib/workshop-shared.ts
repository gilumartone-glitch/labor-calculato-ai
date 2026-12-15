import { uid } from "@/lib/format";

export const NET_TO_GROSS_RATIO = 0.72;
export const NET_TO_COMPANY_MULTIPLIER = 1.9;
export const WORK_HOURS_PER_DAY = 8;
export const WORK_DAYS_PER_MONTH = 22;
export const SALARY_MONTHS = 13;
export const SHARED_WORKSHOP_MATERIALS_KEY = "officina:materiali-accessori-comuni:v1";
export const SHARED_WORKSHOP_WORKERS_KEY = "officina:squadre-comuni:v1";

export type WorkshopMaterialCategory = "legno" | "plastica" | "accessori";
export type WorkshopMaterial = {
  id: string;
  category: WorkshopMaterialCategory;
  name: string;
  detail: string;
  thickness: number;
  width: number;
  height: number;
  sizeUnit: "cm" | "mm";
  unit: string;
  unitCost: number;
};

export type WorkshopWorker = {
  hourlyRate?: number;
  inpsPct: number;
  inailPct: number;
  tfrPct: number;
  extraCosts: number;
  annualHours: number;
};

export const starterWorkshopMaterials = (): WorkshopMaterial[] => [
  { id: uid(), category: "legno", name: "Multistrato", detail: "Pannello", thickness: 18, width: 252, height: 125, sizeUnit: "cm", unit: "pz", unitCost: 0 },
  { id: uid(), category: "legno", name: "MDF", detail: "Pannello grezzo", thickness: 18, width: 280, height: 207, sizeUnit: "cm", unit: "pz", unitCost: 0 },
  { id: uid(), category: "plastica", name: "Plexi trasparente", detail: "Lastra", thickness: 5, width: 205, height: 305, sizeUnit: "cm", unit: "pz", unitCost: 0 },
  { id: uid(), category: "accessori", name: "Viti / ferramenta", detail: "Voce personalizzata", thickness: 0, width: 0, height: 0, sizeUnit: "cm", unit: "pz", unitCost: 0 },
  { id: uid(), category: "accessori", name: "Tasselli / staffe / silicone", detail: "Materiale di posa", thickness: 0, width: 0, height: 0, sizeUnit: "cm", unit: "pz", unitCost: 0 },
];

export const workerBaseRal = (w: WorkshopWorker) =>
  Math.max(0, w.hourlyRate ?? 0) * WORK_HOURS_PER_DAY * WORK_DAYS_PER_MONTH * SALARY_MONTHS * NET_TO_COMPANY_MULTIPLIER;
export const workerInps = (_w: WorkshopWorker) => 0;
export const workerInail = (_w: WorkshopWorker) => 0;
export const workerTfr = (_w: WorkshopWorker) => 0;
export const workerCompanyCost = (w: WorkshopWorker) => workerBaseRal(w) + w.extraCosts;
export const workerHourlyCost = (w: WorkshopWorker) => Math.max(0, w.hourlyRate ?? 0) * NET_TO_COMPANY_MULTIPLIER;

export const loadSharedWorkshopMaterials = <T extends WorkshopMaterial>(fallback: T[]): T[] => {
  try {
    const raw = localStorage.getItem(SHARED_WORKSHOP_MATERIALS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length ? parsed : fallback;
  } catch {
    return fallback;
  }
};

export const saveSharedWorkshopMaterials = <T extends WorkshopMaterial>(materials: T[]) => {
  try {
    localStorage.setItem(SHARED_WORKSHOP_MATERIALS_KEY, JSON.stringify(materials));
  } catch {
    // ignore storage failures
  }
};

export const loadSharedWorkshopWorkers = <T extends WorkshopWorker & { id: string; name: string }>(fallback: T[]): T[] => {
  try {
    const raw = localStorage.getItem(SHARED_WORKSHOP_WORKERS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length ? parsed : fallback;
  } catch {
    return fallback;
  }
};

export const saveSharedWorkshopWorkers = <T extends WorkshopWorker & { id: string; name: string }>(workers: T[]) => {
  try {
    localStorage.setItem(SHARED_WORKSHOP_WORKERS_KEY, JSON.stringify(workers));
  } catch {
    // ignore storage failures
  }
};
/** Prezzo di un reparto d'officina per il preventivo: il margine del reparto è già nel prezzo.
 *  `passThrough` sono i costi che passano senza margine (trasferte e trasporti dei Montaggi). */
export const workshopSalePrice = (production: number, marginPct: unknown, passThrough = 0): number => {
  const cost = Number(production) || 0;
  const pct = Math.max(0, Number(marginPct) || 0);
  return cost + Math.max(0, cost - (Number(passThrough) || 0)) * (pct / 100);
};

/** Riga di materiale scritta a mano, non presa dall'archivio. */
export type WorkshopFreeMaterial = {
  name: string;
  unit: string;
  category: WorkshopMaterialCategory;
  /** Presente quando la riga è stata scelta dal listino del Gestionale (fotografia, non collegamento vivo). */
  listinoVarianteId?: string;
  listinoCodice?: string;
  /** La riga sta nella sezione libera: nei totali conta come materia prima, qualunque cosa sia. */
  libera?: boolean;
};
