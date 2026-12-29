// Il sollecito di pagamento in HTML: carattere dei documenti (Ubuntu), logo subito dopo i saluti, dati dell'azienda in calce.
// File senza dipendenze: lo usano sia la funzione che spedisce sia il Gestionale per l'anteprima (stesso identico risultato).

/** Il carattere dei documenti stampati, con i ripieghi per i programmi di posta che non lo hanno. */
export const FONT_EMAIL = "Ubuntu, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

const escHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * `logo` è l'indirizzo dell'immagine (nell'invio vero `cid:…`), oppure null. Il testo è quello di `emailSollecito`:
 * i saluti sono la riga «Distinti saluti», i dati in calce stanno dopo la riga «--».
 */
export function htmlSollecito(testo: string, logo: string | null): string {
  const righe = testo.split(/\r?\n/);
  const saluti = righe.findIndex((r) => /^Distinti saluti/.test(r));
  const calce = righe.indexOf("--");
  const blocco = (r: string[]) => r.map(escHtml).join("<br>");
  const corpo = saluti < 0 ? (calce < 0 ? righe : righe.slice(0, calce)) : righe.slice(0, saluti + 1);
  const firma = saluti < 0 ? [] : righe.slice(saluti + 1, calce < 0 ? undefined : calce).filter((r, i, a) => r !== "" || i < a.length - 1);
  const piede = calce < 0 ? [] : righe.slice(calce + 1);
  const img = logo ? `<img src="${escHtml(logo)}" alt="Logo" style="max-width:240px;max-height:120px;width:auto;height:auto;display:block;margin:10px 0">` : "";
  return `<div style="font-family:${FONT_EMAIL};font-size:14px;line-height:1.55;color:#1b1b1b"><div>${blocco(corpo)}</div>${img}<div>${blocco(firma)}</div>${piede.length ? `<div style="margin-top:14px;padding-top:10px;border-top:1px solid #cfd8dc;font-size:12px;line-height:1.5;color:#555">${blocco(piede)}</div>` : ""}</div>`;
}
