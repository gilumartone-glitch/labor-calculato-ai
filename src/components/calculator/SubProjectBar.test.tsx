import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ReadOnlyBoundary } from "@/components/ReadOnlyBoundary";
import { SubProjectBar } from "./SubProjectBar";

vi.mock("@/lib/dipendenti", () => ({ fetchDipendenti: async () => [] }));
afterEach(cleanup);

it("lets readers select existing products without creating, renaming or deleting them", () => {
  const select = vi.fn();
  const mutate = vi.fn();
  render(<ReadOnlyBoundary readOnly><SubProjectBar subProjects={[{ id: "p1", name: "Tavolo", order: 0 }]}
    setSubProjects={mutate} activeId={null} setActiveId={select} /></ReadOnlyBoundary>);
  fireEvent.click(screen.getByRole("button", { name: "Tavolo" }));
  expect(select).toHaveBeenCalledWith("p1");
  fireEvent.click(screen.getByRole("button", { name: "Tutti" }));
  expect(select).toHaveBeenCalledWith(null);
  fireEvent.click(screen.getByRole("button", { name: "Nuovo prodotto" }));
  fireEvent.click(screen.getByTitle("Rinomina"));
  fireEvent.click(screen.getByTitle("Elimina"));
  expect(mutate).not.toHaveBeenCalled();
  expect(screen.queryByPlaceholderText("Nome prodotto")).toBeNull();
});