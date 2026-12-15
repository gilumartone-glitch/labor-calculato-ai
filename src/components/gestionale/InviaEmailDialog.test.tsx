import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ invia: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/gestionale/logo-email", () => ({ leggiLoghiEmail: async () => ({}) }));
vi.mock("@/lib/gestionale/firma-email", async (original) => ({
  ...await original<typeof import("@/lib/gestionale/firma-email")>(),
  leggiFirmeEmail: async () => ({ "commerciale@example.it": "Cordiali saluti\nMario Rossi\nTecnofra" }),
}));
vi.mock("@/lib/gestionale/invio-email", async (original) => ({
  ...await original<typeof import("@/lib/gestionale/invio-email")>(),
  leggiCaselle: async () => ({ configurato: true, caselle: [{ indirizzo: "commerciale@example.it", nome: "Commerciale", documenti: ["preventivo"] }] }),
  storicoEmail: async () => [], inviaEmail: mocks.invia,
}));
import { InviaEmailDialog } from "./InviaEmailDialog";
afterEach(cleanup);

it("manda esattamente il messaggio mostrato, con la firma della casella in calce", async () => {
  render(<InviaEmailDialog onClose={vi.fn()} creaPdf={async () => new Uint8Array([1, 2])}
    email={{ a: "cliente@example.it", oggetto: "Preventivo", nomeFile: "preventivo.pdf", contesto: "preventivo", testo: "Buongiorno,\nin allegato il preventivo.\n\nCordiali saluti\nAzienda" }} />);
  // prima si guarda il documento: senza averlo visto non si arriva al messaggio
  expect(document.querySelector("textarea")).toBeNull();
  await waitFor(() => expect(screen.getByRole("button", { name: "Continua con l'invio" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Continua con l'invio" }));
  const atteso = "Buongiorno,\nin allegato il preventivo.\n\nCordiali saluti\nMario Rossi\nTecnofra";
  await waitFor(() => expect(document.querySelector("textarea")?.value).toBe(atteso));
  fireEvent.click(screen.getByRole("button", { name: /^Invia$/ }));
  await waitFor(() => expect(mocks.invia).toHaveBeenCalledWith(expect.objectContaining({ da: "commerciale@example.it", a: ["cliente@example.it"], testo: atteso })));
});