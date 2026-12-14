import { useState } from "react";
import { createPortal } from "react-dom";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ReadOnlyBoundary } from "./ReadOnlyBoundary";
import { Button } from "./ui/button";

afterEach(cleanup);

it("allows navigation, selection and exports but never calls mutation actions in read-only views", () => {
  const save = vi.fn();
  const select = vi.fn();
  const exportPdf = vi.fn();
  function View() {
    const [section, setSection] = useState("progetto");
    return <ReadOnlyBoundary readOnly>
      <Button role="tab" onClick={() => setSection("materiali")}>Materiali</Button>
      <span data-testid="section">{section}</span>
      <button data-readonly-allow="true" onClick={select}>Prodotto</button>
      <Button data-readonly-allow onClick={exportPdf}>PDF</Button>
      <Button onClick={save}>Salva</Button>
      <input aria-label="Nome" onChange={save} />
    </ReadOnlyBoundary>;
  }
  render(<View />);
  fireEvent.click(screen.getByRole("tab"));
  expect(screen.getByTestId("section").textContent).toBe("materiali");
  fireEvent.click(screen.getByText("Prodotto"));
  fireEvent.click(screen.getByText("PDF"));
  expect(select).toHaveBeenCalledTimes(1);
  expect(exportPdf).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Salva"));
  fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "changed" } });
  expect(save).not.toHaveBeenCalled();
});

it("blocks mutations from a portalled detail window too", () => {
  const mutate = vi.fn();
  render(<ReadOnlyBoundary readOnly>{createPortal(<>
    <Button onClick={mutate}>Elimina</Button>
    <input aria-label="Ore" onChange={mutate} />
  </>, document.body)}</ReadOnlyBoundary>);
  fireEvent.click(screen.getByText("Elimina"));
  fireEvent.change(screen.getByLabelText("Ore"), { target: { value: "3" } });
  expect(mutate).not.toHaveBeenCalled();
});

it("retains normal edit and save behavior for writable views", () => {
  const mutate = vi.fn();
  render(<ReadOnlyBoundary readOnly={false}><Button onClick={mutate}>Salva</Button><input aria-label="Nome" onChange={mutate} /></ReadOnlyBoundary>);
  fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "changed" } });
  fireEvent.click(screen.getByText("Salva"));
  expect(mutate).toHaveBeenCalledTimes(2);
});