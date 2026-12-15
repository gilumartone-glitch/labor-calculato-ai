import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ResiduiDialog } from "./ResiduiDialog";
import type { ResiduoMovement } from "@/lib/residui";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const m = (p: Partial<ResiduoMovement> & { id: string }): ResiduoMovement => ({ date: "2027-01-14", description: "ALOVISI (residuo Dicembre 2026)", type: "uscita", status: "previsto", amount: 189.1, ...p });

function Prova({ start, previous, seen }: { start: ResiduoMovement[]; previous: ResiduoMovement[]; seen: (list: ResiduoMovement[]) => void }) {
  const [list, setList] = useState(start);
  seen(list);
  return <ResiduiDialog year={2027} movements={list} onClose={() => {}} loadPrevious={async () => previous} onChange={(change) => setList((prev) => change(prev))} />;
}

describe("Residui riportati", () => {
  it("collega un pagamento già in cassa e chiude il residuo senza creare altre voci", async () => {
    let now: ResiduoMovement[] = [];
    const cassa = m({ id: "pag", description: "ALOVISI", status: "cassa", date: "2027-01-20" });
    render(<Prova seen={(l) => { now = l; }} previous={[m({ id: "a", description: "ALOVISI", date: "2026-12-14" })]}
      start={[m({ id: "carry-2027-1-a" }), m({ id: "carry-2027-8-a" }), m({ id: "carry-2027-2-b", description: "ROSSI (residuo Dicembre 2026)", amount: 50 }), cassa]} />);
    fireEvent.click(await screen.findByRole("button", { name: /Collega ALOVISI/ }));
    expect(screen.getByText(/riportato 2 volte/)).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Collega ALOVISI del 20/01/2027" }));
    fireEvent.click(screen.getByRole("button", { name: "Collega e chiudi il residuo" }));
    await waitFor(() => expect(now.map((x) => x.id)).toEqual(["carry-2027-2-b", "pag"]));
    expect(now[1]).toEqual(cassa);
  });

  it("chiude in un colpo i residui che nel 2026 risultano già pagati", async () => {
    let now: ResiduoMovement[] = [];
    render(<Prova seen={(l) => { now = l; }} previous={[m({ id: "a", status: "cassa", date: "2026-12-10" }), m({ id: "b", date: "2026-12-01" })]}
      start={[m({ id: "carry-2027-1-a" }), m({ id: "carry-2027-2-b", description: "ROSSI (residuo Dicembre 2026)" })]} />);
    expect(await screen.findByText(/Già pagato il 10\/12\/2026/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Chiudi i già saldati" }));
    await waitFor(() => expect(now.map((x) => x.id)).toEqual(["carry-2027-2-b"]));
  });
});
