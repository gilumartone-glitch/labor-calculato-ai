import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PARAMETRI_3D_DEFAULT } from "@/lib/stampa3d";
import { Stampa3dView } from "./Stampa3dView";

vi.mock("@/hooks/useSharedCloudState", () => ({
  useSharedCloudState: () => ({
    state: PARAMETRI_3D_DEFAULT,
    setState: vi.fn(),
    status: "synced",
  }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ loading: false, isResponsabile: () => false }),
}));

const carrello = () => JSON.parse(localStorage.getItem("officina:state") ?? "{}").salesCarts?.stampa3d ?? [];
const oreProgettazione = () => screen.getByLabelText(/Progettazione \/ modellazione 3D \(una volta\)/);

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe("salvataggio dei lavori 3D nel preventivo", () => {
  it("conserva un lavoro con sole 2 ore di progettazione dopo due riaperture", () => {
    let vista = render(<Stampa3dView />);
    fireEvent.change(screen.getByLabelText("Descrizione pezzo"), { target: { value: "Logo" } });
    fireEvent.change(oreProgettazione(), { target: { value: "2" } });
    expect(carrello()).toHaveLength(1);
    expect(carrello()[0].priceSell).toBe(80);

    for (let i = 0; i < 2; i++) {
      vista.unmount();
      vista = render(<Stampa3dView />);
      expect(screen.getByLabelText("Descrizione pezzo")).toHaveValue("Logo");
      expect(oreProgettazione()).toHaveValue("2");
      expect(carrello()).toHaveLength(1);
      expect(carrello()[0].priceSell).toBe(80);
      expect(carrello()[0].lavoro3d.oreProgettazione).toBe("2");
    }
  });

  it("ricarica stampa e progettazione come un solo lavoro senza duplicare gli 80 euro", () => {
    const vista = render(<Stampa3dView />);
    fireEvent.change(oreProgettazione(), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText(/Tempo di stampa/), { target: { value: "4" } });
    expect(carrello()).toHaveLength(2);
    const totale = carrello().reduce((s: number, r: { priceSell: number; qty: number }) => s + r.priceSell * r.qty, 0);
    vista.unmount();
    render(<Stampa3dView />);
    expect(screen.getAllByLabelText("Descrizione pezzo")).toHaveLength(1);
    expect(carrello()).toHaveLength(2);
    expect(carrello().filter((r: { lavoro3d?: unknown }) => r.lavoro3d)).toHaveLength(1);
    expect(carrello().find((r: { id: string }) => r.id.endsWith("-prog")).priceSell).toBe(80);
    expect(carrello().reduce((s: number, r: { priceSell: number; qty: number }) => s + r.priceSell * r.qty, 0)).toBe(totale);
  });
});