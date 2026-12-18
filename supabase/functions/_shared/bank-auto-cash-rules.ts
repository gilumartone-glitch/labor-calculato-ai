import { bankCausale } from "./bank-causale.ts";

export function automaticCashCausale(movement: Parameters<typeof bankCausale>[0]): string | null {
  const label = bankCausale(movement).trim().toLocaleUpperCase("it-IT");
  if (label === "POS") return (movement.amount ?? 0) > 0 ? label : null;
  return ["CARTA DI DEBITO", "BANCA", "GOOGLE"].includes(label) ? label : null;
}