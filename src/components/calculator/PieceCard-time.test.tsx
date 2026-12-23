import { useState } from "react";
import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PieceCard } from "./PieceCard";
import type { Catalog, PieceLine } from "./types";
import { pieceWorkBreakdown } from "@/lib/piece";

const catalog: Catalog = {
  materials: [], operations: [], perimeterPresets: [], importedAt: null, fileName: null,
  perimeterOps: [{ id: "cut", name: "Taglio CNC", category: "taglio", subcategory: "cnc", pricePerMeter: 0 }],
};
const initial: PieceLine = {
  id: "piece", productName: "Prova", color: "", fireproof: "", matchedHeight: "", matchedHeightUnit: "cm",
  catalogMaterialId: null, priceMode: "cut", materialQty: 0, width: 10, height: 10, dimUnit: "cm", quantity: 4,
  perimeters: [{ id: "timed", opId: "cut", sides: [], timeMode: true, timeMinutes: 10, timeRate: 60 }],
};
afterEach(cleanup);

it("nel Laboratorio (stampa) il tipo di confezione non c'è: è solo della Tappezzeria", () => {
  render(<PieceCard index={0} line={{ ...initial, perimeters: [] }} catalog={catalog} dept="stampa" onRemove={() => {}} onChange={() => {}} />);
  expect(screen.queryByLabelText("Tipo di confezione")).toBeNull();
});

it.each(["tappezzeria"])("richiede una scelta esplicita di confezione nel reparto %s e la conserva", (dept) => {
  let saved: PieceLine = { ...initial, perimeters: [] };
  const Editor = () => {
    const [line, setLine] = useState<PieceLine>(saved);
    return <PieceCard index={0} line={line} catalog={catalog} dept={dept} onRemove={() => {}} onChange={next => { saved = next; setLine(next); }} />;
  };
  let editor = render(<Editor />);
  expect(screen.getByLabelText("Tipo di confezione")).toHaveValue("");
  for (const type of ["Fondale", "Quinta", "Cielo", "Soffitto", "Sipario", "Arlecchino", "Tenda", "Mantovana"]) {
    fireEvent.change(screen.getByLabelText("Tipo di confezione"), { target: { value: type } });
    expect(saved.confectionType).toBe(type);
    expect(screen.getByRole("heading", { name: `${type} Prova` })).toHaveTextContent(`${type} Prova`);
  }
  editor.unmount();
  editor = render(<Editor />);
  expect(screen.getByLabelText("Tipo di confezione")).toHaveValue("Mantovana");
});

it("switches between batch and per-piece time, keeping the entered minutes on reopening", () => {
  let saved = initial;
  const Editor = () => {
    const [line, setLine] = useState(saved);
    return <><PieceCard index={0} line={line} catalog={catalog} dept="stampa" onRemove={() => {}} onChange={next => { saved = next; setLine(next); }} />
      <output aria-label="Totale taglio">{pieceWorkBreakdown(line, catalog).taglio}</output></>;
  };
  let editor = render(<Editor />);
  fireEvent.click(screen.getByRole("button", { name: /^Taglio 1$/i }));
  expect(screen.getByLabelText("Tempo di taglio")).toHaveValue("total");
  expect(screen.getByLabelText("Totale taglio")).toHaveTextContent("10");
  fireEvent.change(screen.getByLabelText("Tempo di taglio"), { target: { value: "piece" } });
  fireEvent.change(screen.getByLabelText("Minuti per pezzo"), { target: { value: "15" } });
  expect(screen.getByLabelText("Totale taglio")).toHaveTextContent("60");
  editor.unmount();
  editor = render(<Editor />);
  fireEvent.click(screen.getByRole("button", { name: /^Taglio 1$/i }));
  expect(screen.getByLabelText("Tempo di taglio")).toHaveValue("piece");
  expect(screen.getByLabelText("Minuti per pezzo")).toHaveValue(15);
  fireEvent.change(screen.getByLabelText("Tempo di taglio"), { target: { value: "total" } });
  expect(screen.getByLabelText("Minuti totali")).toHaveValue(15);
  expect(screen.getByLabelText("Totale taglio")).toHaveTextContent("15");
});