import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { costiPezziReparto } from "@/lib/gestionale/da-progettazione";
import { GeneralSummary } from "./GeneralSummary";
import type { PieceLine } from "./types";

vi.mock("./WorkshopSummaryItems", () => ({ WorkshopSummaryItems: () => null }));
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
it('eliminare una voce dal riepilogo modifica la fonte e non soltanto la sua visibilità', () => {
  const onRemoveItem = vi.fn();
  const props = { jobName: 'Prova', setJobName: vi.fn(), quantity: 1, setQuantity: vi.fn(), margin: 0, setMargin: vi.fn(), vat: 22, setVat: vi.fn(), applyVat: true, setApplyVat: vi.fn() };
  const state = { pieces: [], operations: [], perimeters: [], transports: [], materials: [{ id: 'm', name: 'Materiale prova' }] } as any;
  render(<GeneralSummary {...props} onRemoveItem={onRemoveItem} canRemoveDepartment={() => true} departments={[{ key: 'tappezzeria', label: 'Tappezzeria', totals: { total: 50, materials: 50, operations: 0, pieces: 0, perimeters: 0, transports: 0 }, state }]} />);
  screen.getByRole('button', { name: 'Togli Materiale prova dal preventivo' }).click();
  expect(onRemoveItem).toHaveBeenCalledWith('tappezzeria', 'materials', 'm');
});

it("separa materiale e lavorazioni dei pezzi solo nel riepilogo interno senza sommare i pezzi due volte", () => {
  const props = { jobName: "Prova", setJobName: vi.fn(), quantity: 1, setQuantity: vi.fn(), margin: 0, setMargin: vi.fn(), vat: 22, setVat: vi.fn(), applyVat: true, setApplyVat: vi.fn() };
  render(<GeneralSummary {...props} departments={[{ key: "tappezzeria", label: "Tappezzeria", totals: { total: 100, materials: 0, operations: 0, pieces: 100, pieceMaterials: 60, pieceWorks: 40, perimeters: 0, transports: 0 } }]} />);
  expect(screen.queryByText("Pezzi (materiale e lavorazioni)")).toBeNull();
  const materiali = screen.getByText("Materiali").parentElement;
  const lavorazioni = screen.getByText("Lavorazioni").parentElement;
  expect(materiali?.textContent).toContain("60,00");
  expect(lavorazioni?.textContent).toContain("40,00");
  expect(screen.getByText("Totale costi diretti").parentElement?.textContent).toContain("100,00");
});

it("ripartisce il totale pezzi come nel preventivo senza aggiungere costi", () => {
  const state = { pieces: [{ id: "a", quantity: 1 }, { id: "b", quantity: 3 }] } as any;
  const prezzi = costiPezziReparto({ key: "tappezzeria", label: "Tappezzeria", state, totals: { total: 200, pieces: 200, materials: 0, operations: 0, perimeters: 0, transports: 0 } });
  expect(prezzi).toEqual([50, 150]);
  expect(prezzi.reduce((a, b) => a + b, 0)).toBe(200);
});
