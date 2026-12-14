import type { Catalog, PieceLine } from "@/components/calculator/types";
import type { CustomerType } from "./pricing";
import { computePieceMaterial } from "./piece";

export const LABORATORY_MINIMUM_M2 = 0.5;

/** Order-wide material minimum, allocated to rows without changing physical dimensions.
 * Initial/leftover scrap and work are not part of the minimum material area. */
export function laboratoryMinimumByPiece(
  pieces: PieceLine[], catalog: Catalog, customer?: CustomerType,
): Map<string, number> {
  const groups = new Map<string, { area: number; rows: { id: string; area: number; rate: number }[] }>();
  for (const piece of pieces) {
    if (piece.materialFromLab) continue;
    const b = computePieceMaterial(piece, catalog, customer);
    if (!b.feasible || !b.material) continue;
    const qty = Math.max(1, Math.floor(Number(piece.quantity) || 1));
    const area = b.pieceWidthM * b.pieceHeightM * qty;
    if (!(area > 0)) continue;
    const normalize = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");
    const thickness = normalize(b.material.thickness ?? piece.thickness ?? "").replace(/,/g, ".");
    const key = JSON.stringify([normalize(b.material.name), thickness]);
    const group = groups.get(key) ?? { area: 0, rows: [] };
    const rate = Math.max(0, (b.materialCost - b.initialScrapSellCost) * qty / area);
    group.area += area;
    group.rows.push({ id: piece.id, area, rate });
    groups.set(key, group);
  }
  const extra = new Map<string, number>();
  for (const group of groups.values()) {
    const missingArea = Math.max(0, LABORATORY_MINIMUM_M2 - group.area);
    for (const row of group.rows) {
      extra.set(row.id, missingArea * row.area / group.area * row.rate);
    }
  }
  return extra;
}