import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { GeneralSummary } from "./GeneralSummary";
import type { PieceLine } from "./types";

vi.mock("./CreateCommessaButton", () => ({ CreateCommessaButton: () => null }));
vi.mock("@/components/gestionale/CreaPreventivoGestionaleButton", () => ({ CreaPreventivoGestionaleButton: ({ disabled }: { disabled: boolean }) => <button disabled={disabled}>Crea preventivo</button> }));
vi.mock("@/components/gestionale/AnteprimaPdf", () => ({ AnteprimaPagine: () => null }));
afterEach(cleanup);

it("non crea il preventivo prima della scelta esplicita, poi abilita anteprima e creazione", () => {
  const props = { jobName: "Prova", setJobName: vi.fn(), quantity: 1, setQuantity: vi.fn(), margin: 0, setMargin: vi.fn(), vat: 22, setVat: vi.fn(), applyVat: true, setApplyVat: vi.fn() };
  const department = (confectionType?: PieceLine["confectionType"]) => [{ key: "tappezzeria", label: "Tappezzeria", totals: { total: 100, materials: 0, operations: 0, pieces: 100, perimeters: 0, transports: 0 }, state: { materials: [], operations: [], perimeters: [], transports: [], pieces: [{ id: "p", productName: "Velluto", confectionType } as PieceLine] } }];
  const editor = render(<GeneralSummary {...props} departments={department()} />);
  expect(screen.getByRole("button", { name: "Anteprima cliente (senza numero)" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Crea preventivo" })).toBeDisabled();
  editor.rerender(<GeneralSummary {...props} departments={department("Fondale")} />);
  expect(screen.getByRole("button", { name: "Anteprima cliente (senza numero)" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Crea preventivo" })).toBeEnabled();
});