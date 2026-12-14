export const MAX_LOGO_BYTES = 300 * 1024;
export const LOGO_CID = "logo-firma-azienda";

/** Only embedded raster images are accepted; never HTML, SVG, paths or remote URLs. */
export function interpretaLogo(valore: unknown): { base64: string; contentType: string; filename: string } | null {
  if (typeof valore !== "string") return null;
  const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(valore);
  if (!match || match[2].length > Math.ceil(MAX_LOGO_BYTES / 3) * 4) return null;
  try {
    const b = atob(match[2]);
    if (b.length > MAX_LOGO_BYTES) return null;
    const png = b.startsWith("\x89PNG\r\n\x1a\n");
    const jpeg = b.startsWith("\xff\xd8\xff");
    if ((match[1] === "png" && !png) || (match[1] === "jpeg" && !jpeg)) return null;
    return { base64: match[2], contentType: `image/${match[1]}`, filename: match[1] === "png" ? "logo-azienda.png" : "logo-azienda.jpg" };
  } catch { return null; }
}

export function emailHtmlConLogo(testo: string): string {
  const sicuro = testo.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  return `<div>${sicuro.replace(/\r?\n/g, "<br>")}</div><br><img src="cid:${LOGO_CID}" alt="Logo azienda" style="max-width:240px;max-height:120px;width:auto;height:auto;display:block">`;
}