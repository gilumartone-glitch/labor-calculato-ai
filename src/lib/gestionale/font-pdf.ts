import type jsPDF from "jspdf";
import regular from "@/assets/fonts/Ubuntu-Regular.ttf.asset.json";
import bold from "@/assets/fonts/Ubuntu-Bold.ttf.asset.json";
import italic from "@/assets/fonts/Ubuntu-Italic.ttf.asset.json";
import boldItalic from "@/assets/fonts/Ubuntu-BoldItalic.ttf.asset.json";

export const FONT_PDF = "Ubuntu";
const varianti = [
  { asset: regular, stile: "normal" }, { asset: bold, stile: "bold" },
  { asset: italic, stile: "italic" }, { asset: boldItalic, stile: "bolditalic" },
] as const;
let caricamento: Promise<string[]> | null = null;

/** One shared download; each PDF embeds its own glyph subset, never a device font. */
export async function preparaFontPdf(doc: jsPDF): Promise<void> {
  caricamento ??= Promise.all(varianti.map(async ({ asset }) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const risposta = await fetch(asset.url, { signal: controller.signal });
      if (!risposta.ok) throw new Error("font");
      const bytes = new Uint8Array(await risposta.arrayBuffer());
      let binario = "";
      for (let i = 0; i < bytes.length; i += 8192) binario += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return btoa(binario);
    } catch {
      throw new Error("Impossibile caricare Ubuntu per il PDF. Riprova la stampa.");
    } finally { clearTimeout(timer); }
  })).catch((errore) => { caricamento = null; throw errore; });
  const dati = await caricamento;
  varianti.forEach(({ asset, stile }, i) => {
    doc.addFileToVFS(asset.original_filename, dati[i]);
    doc.addFont(asset.original_filename, FONT_PDF, stile);
  });
  doc.setFont(FONT_PDF, "normal");
}
