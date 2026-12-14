import { supabase } from "@/integrations/supabase/client";
import { interpretaLogo } from "../../../supabase/functions/_shared/email-logo";

const PREFISSO = "email_logo:";
export type LoghiEmail = Record<string, string>;

export async function leggiLoghiEmail(): Promise<LoghiEmail> {
  const { data, error } = await supabase.from("gest_impostazioni").select("chiave, valore").like("chiave", `${PREFISSO}%`);
  if (error) throw new Error("Non è stato possibile leggere i loghi delle email. Riprova.");
  return Object.fromEntries((data ?? []).filter((r) => interpretaLogo(r.valore)).map((r) => [r.chiave.slice(PREFISSO.length), r.valore]));
}

export async function salvaLogoEmail(indirizzo: string, logo: string): Promise<void> {
  if (logo && !interpretaLogo(logo)) throw new Error("Il logo deve essere un’immagine PNG o JPEG di massimo 300 KB.");
  const { error } = await supabase.from("gest_impostazioni").upsert({
    chiave: `${PREFISSO}${indirizzo.trim().toLowerCase()}`, valore: logo,
    descrizione: "Logo nella firma delle email della casella",
  }, { onConflict: "chiave" });
  if (error) throw new Error(error.message);
}

/** Rasterize locally to a small PNG before persisting or embedding it in emails. */
export async function preparaLogoEmail(file: File): Promise<string> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) throw new Error("Scegli un’immagine PNG, JPEG o WebP.");
  if (file.size > 10 * 1024 * 1024) throw new Error("L’immagine è troppo grande: massimo 10 MB.");
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scala = Math.min(1, 480 / img.naturalWidth, 240 / img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scala));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scala));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Non è stato possibile preparare il logo.");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const logo = canvas.toDataURL("image/png");
    if (!interpretaLogo(logo)) throw new Error("Il logo è troppo complesso: scegli un’immagine più leggera.");
    return logo;
  } finally { URL.revokeObjectURL(url); }
}