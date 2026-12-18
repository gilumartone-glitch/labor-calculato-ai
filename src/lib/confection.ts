import type { PieceLine } from "@/components/calculator/types";

export const CONFECTION_TYPES: NonNullable<PieceLine["confectionType"]>[] = [
  "Fondale", "Quinta", "Cielo", "Soffitto", "Sipario", "Arlecchino", "Tenda", "Mantovana",
];

export const pieceTitle = (piece: Pick<PieceLine, "productName" | "confectionType">): string =>
  [piece.confectionType, piece.productName?.trim()].filter(Boolean).join(" ") || "Pezzo";