import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ upsert: vi.fn(), like: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ select: () => ({ like: mocks.like }), upsert: mocks.upsert }) } }));
import { leggiLoghiEmail, salvaLogoEmail } from "./logo-email";
import { emailHtmlConLogo, interpretaLogo, LOGO_CID, MAX_LOGO_BYTES } from "../../../supabase/functions/_shared/email-logo";

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
describe("logo della firma email", () => {
  beforeEach(() => vi.resetAllMocks());
  it("accetta un PNG incorporato con tipo e nome corretti", () => {
    expect(interpretaLogo(png)).toEqual({ base64: png.split(",")[1], contentType: "image/png", filename: "logo-azienda.png" });
  });
  it("rifiuta HTML, SVG, indirizzi esterni e contenuto diverso dal tipo dichiarato", () => {
    for (const valore of ["https://example.it/logo.png", "data:image/svg+xml;base64,PHN2Zz4=", "data:image/png;base64,PGh0bWw+", "data:image/jpeg;base64,iVBORw0KGgo=", "data:image/png;base64,%%%", null]) expect(interpretaLogo(valore)).toBeNull();
  });
  it("non incorpora immagini oltre il limite", () => {
    expect(interpretaLogo(`data:image/png;base64,${btoa("\x89PNG\r\n\x1a\n" + "a".repeat(MAX_LOGO_BYTES))}`)).toBeNull();
  });
  it("mantiene il messaggio come testo escapato e collega il logo all'allegato inline", () => {
    const html = emailHtmlConLogo('Buongiorno\n<script>"&</script>');
    expect(html).toContain('Buongiorno<br>&lt;script&gt;&quot;&amp;&lt;/script&gt;');
    expect(html).not.toContain("<script>");
    expect(html).toContain(`src="cid:${LOGO_CID}"`);
  });
  it("salva il logo separatamente per mittente", async () => {
    mocks.upsert.mockResolvedValue({ error: null });
    await salvaLogoEmail(" Commerciale@example.it ", png);
    expect(mocks.upsert).toHaveBeenCalledWith({ chiave: "email_logo:commerciale@example.it", valore: png, descrizione: "Logo nella firma delle email della casella" }, { onConflict: "chiave" });
  });
  it("rilegge solo loghi validi e ignora quello rimosso", async () => {
    mocks.like.mockResolvedValue({ data: [{ chiave: "email_logo:a@example.it", valore: png }, { chiave: "email_logo:b@example.it", valore: "" }], error: null });
    expect(await leggiLoghiEmail()).toEqual({ "a@example.it": png });
  });
  it("rimuove il logo dalla firma senza modificare la firma testuale", async () => {
    mocks.upsert.mockResolvedValue({ error: null });
    await salvaLogoEmail("a@example.it", "");
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({ chiave: "email_logo:a@example.it", valore: "" }), { onConflict: "chiave" });
  });
});