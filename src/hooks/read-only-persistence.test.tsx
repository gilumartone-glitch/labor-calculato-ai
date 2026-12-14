import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ReadOnlyBoundary } from "@/components/ReadOnlyBoundary";
import { useCloudWorkspace } from "./useCloudWorkspace";
import { useSharedCloudState } from "./useSharedCloudState";
import { useCloudCatalogs } from "./useCloudCatalogs";
import { emptyCatalog } from "@/lib/catalog";

const mocks = vi.hoisted(() => ({ upsert: vi.fn(async () => ({ error: null })), saveCatalog: vi.fn(async () => undefined) }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "reader" }, session: { user: { id: "reader" }, access_token: "test-session" }, loading: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: { getUser: async () => ({ data: { user: { id: "reader" } } }) },
  from: () => {
    const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: null, error: null }), upsert: mocks.upsert };
    return chain;
  },
  channel: () => { const chain = { on: () => chain, subscribe: () => chain }; return chain; },
  removeChannel: vi.fn(),
} }));
vi.mock("@/lib/catalog", () => ({
  emptyCatalog: () => ({ materials: [], operations: [], perimeterOps: [], perimeterPresets: [], printOps: [] }),
  loadCatalog: () => ({ materials: [{ id: "backup", name: "Backup" }], operations: [], perimeterOps: [], perimeterPresets: [], printOps: [] }),
  loadCatalogCloud: async () => null,
  saveCatalogCloud: mocks.saveCatalog,
}));
const DEFAULT_VALUE = { value: 0 };
const BACKUP_OPTIONS = { localStorageKeys: ["reader-backup"] };
beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); });
afterEach(cleanup);

it.each(["workspace", "shared"])("blocks initial migration, edits and close flush for a read-only %s", async (kind) => {
  localStorage.setItem("reader-backup", JSON.stringify({ value: 2 }));
  const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response());
  function View() {
    const workspace = useCloudWorkspace("reader-key", DEFAULT_VALUE, BACKUP_OPTIONS);
    const shared = useSharedCloudState("reader-key", DEFAULT_VALUE, BACKUP_OPTIONS);
    const store = kind === "workspace" ? workspace : shared;
    return <><span data-testid="ready">{String(store.ready)}</span><span data-testid="value">{store.state.value}</span>
      <button data-readonly-allow="true" onClick={() => store.setState({ value: 99 })}>Attempt edit</button>
    </>;
  }
  render(<ReadOnlyBoundary readOnly><View /></ReadOnlyBoundary>);
  await waitFor(() => expect(screen.getByTestId("ready").textContent).toBe("true"));
  fireEvent.click(screen.getByText("Attempt edit"));
  fireEvent(window, new Event("pagehide"));
  await new Promise((resolve) => setTimeout(resolve, 550));
  expect(screen.getByTestId("value").textContent).toBe("2");
  expect(mocks.upsert).not.toHaveBeenCalled();
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(localStorage.getItem("reader-backup")).toBe('{"value":2}');
  fetchSpy.mockRestore();
});

it("never migrates or saves a read-only department catalog", async () => {
  function View() {
    const store = useCloudCatalogs({ stampa: emptyCatalog(), tappezzeria: emptyCatalog(), falegnameria: emptyCatalog() }, (c) => c, () => false);
    return <><span data-testid="loaded">{String(store.loaded)}</span><button onClick={() => {
      store.setCatalog("stampa")(emptyCatalog());
      void store.migrateFromLocalStorage("stampa");
    }}>Attempt catalog write</button></>;
  }
  render(<View />);
  await waitFor(() => expect(screen.getByTestId("loaded").textContent).toBe("true"));
  fireEvent.click(screen.getByText("Attempt catalog write"));
  expect(mocks.saveCatalog).not.toHaveBeenCalled();
});