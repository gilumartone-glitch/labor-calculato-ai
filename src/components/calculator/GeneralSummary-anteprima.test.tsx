import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/components/gestionale/AnteprimaPdf", () => ({ AnteprimaPagine: () => <div data-testid="anteprima-pagine" /> }));
vi.mock("@/components/gestionale/CreaPreventivoGestionaleButton", () => ({ CreaPreventivoGestionaleButton: () => null }));
vi.mock("./CreateCommessaButton", () => ({ CreateCommessaButton: () => null }));
import { GeneralSummary } from "./GeneralSummary";
afterEach(cleanup);

it("si sceglie se vedere il riepilogo o l'anteprima del documento", () => {
  const totals = { materials: 0, operations: 0, perimeters: 0, pieces: 0, transports: 0, total: 100 } as never;
  render(<MemoryRouter><GeneralSummary jobName="Prova" setJobName={() => {}} quantity={1} setQuantity={() => {}} margin={0} setMargin={() => {}}
    vat={22} setVat={() => {}} applyVat={false} setApplyVat={() => {}} departments={[{ key: "tappezzeria", label: "Tappezzeria", totals }]} /></MemoryRouter>);
  expect(screen.getByText("§ REPARTI")).toBeTruthy();
  expect(screen.queryByTestId("anteprima-pagine")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Anteprima del documento" }));
  expect(screen.getByTestId("anteprima-pagine")).toBeTruthy();
  expect(screen.queryByText("§ REPARTI")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Riepilogo" }));
  expect(screen.getByText("§ REPARTI")).toBeTruthy();
});
