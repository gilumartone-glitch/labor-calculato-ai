import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { bankScheduleSlot, BANK_SYNC_TIMES, BANK_REFRESH_TIMES } from "../_shared/bank-schedule.ts";
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" } });
Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Metodo non consentito." }, 405);
  try {
    const body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 1 || !["scheduled", "activate", "verify"].includes(body.action)) return json({ error: "Richiesta non valida." }, 400);
    const url = Deno.env.get("SUPABASE_URL") ?? "";
    const token = Deno.env.get("BANK_SCHEDULE_TOKEN");
    if (!token) return json({ error: "Autorizzazione degli aggiornamenti non configurata." }, 503);
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");
    if (body.action === "scheduled") {
      if (req.headers.get("x-bank-schedule-token") !== token) return json({ error: "Non autorizzato." }, 401);
      if (!bankScheduleSlot()) return json({ status: "blocked", reason: "outside_schedule", imported: 0 });
    } else {
      const client = createClient(url, Deno.env.get("SUPABASE_ANON_KEY") ?? "", { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
      const { data: { user } } = await client.auth.getUser();
      if (!user) return json({ error: "Accedi per configurare gli aggiornamenti." }, 401);
      const { data: allowed } = await client.rpc("can_reconcile_bank", { _uid: user.id });
      if (!allowed) return json({ error: "Non autorizzato." }, 403);
      if (body.action === "activate") {
        const { error } = await admin.rpc("activate_bank_schedule", { _token: token, _endpoint: `${url}/functions/v1/bank-scheduled-sync` });
        if (error) return json({ error: "Attivazione degli aggiornamenti non riuscita." }, 503);
        return json({ enabled: true, times: BANK_SYNC_TIMES, bank_times: BANK_REFRESH_TIMES, timezone: "Europe/Rome", banks: ["Credem", "BNL", "PayPal", "Stripe"] });
      }
    }
    const [{ data: config }, { data: settings }] = await Promise.all([
      admin.from("bank_schedule_config").select("enabled").eq("id", true).maybeSingle(),
      admin.from("bank_provider_settings").select("sync_enabled,provider,costs_verified").eq("id", true).maybeSingle(),
    ]);
    if (!config?.enabled || !settings?.sync_enabled || settings.provider !== "open_banking_io" || !settings.costs_verified) return json({ status: "blocked", reason: "schedule_disabled", imported: 0 });
    const providers = body.action === "scheduled" && bankScheduleSlot(undefined, true) ? ["obio-sync", "paypal-sync", "stripe-sync"] : body.action === "scheduled" ? ["paypal-sync", "stripe-sync"] : [];
    const nomeDi = (name: string) => name === "obio-sync" ? "Credem e BNL" : name === "stripe-sync" ? "Stripe" : "PayPal";
    const results = await Promise.all(providers.map(async name => {
      try {
        const response = await fetch(`${url}/functions/v1/${name}`, { method: "POST", headers: { "Content-Type": "application/json", "x-bank-schedule-token": token }, body: JSON.stringify({ action: "scheduled" }), signal: AbortSignal.timeout(120000) });
        const data = await response.json();
        const status = !response.ok || data.error ? "error" : data.status ?? "success";
        // Store only sanitized result codes and counts, never headers or raw errors.
        if (name === "obio-sync" && !Array.isArray(data.results) && (data.code ?? data.reason) !== "not_needed" && (status !== "success" && status !== "partial")) await admin.from("bank_sync_log").insert({ bank: "Credem/BNL", outcome: status === "blocked" ? "blocked" : "error", message: `Aggiornamento automatico non eseguito: ${String(data.reason ?? data.code ?? "errore").replace(/[^a-z_]/gi, "").slice(0, 40) || "errore"}.` });
        if (name === "paypal-sync") await admin.from("bank_sync_log").insert({ bank: "PayPal", outcome: status === "success" ? "success" : "error", message: status === "success" ? `Aggiornamento automatico PayPal: ${Number(data.imported ?? 0)} nuovi movimenti.` : "Aggiornamento automatico PayPal non completato." });
        // Stripe non collegato (chiave mai inserita) non è un errore da segnalare ogni giorno
        if (name === "stripe-sync" && (status === "success" || response.status !== 400)) await admin.from("bank_sync_log").insert({ bank: "Stripe", outcome: status === "success" ? "success" : "error", message: status === "success" ? `Aggiornamento automatico Stripe: ${Number(data.imported ?? 0)} nuovi movimenti.` : "Aggiornamento automatico Stripe non completato." });
        if (name === "stripe-sync" && response.status === 400) return { provider: "Stripe", status: "success", imported: 0, failed: 0 };
        return { provider: nomeDi(name), status, imported: Number(data.imported ?? 0), failed: Number(data.failed ?? 0) };
      } catch {
        await admin.from("bank_sync_log").insert({ bank: name === "obio-sync" ? "Credem/BNL" : nomeDi(name), outcome: "error", message: "Aggiornamento automatico non completato: servizio non disponibile." });
        return { provider: nomeDi(name), status: "error", imported: 0 };
      }
    }));
    return json({ status: results.every(r => r.status === "success") ? "success" : "partial", results });
  } catch { return json({ error: "Aggiornamento automatico non completato." }, 500); }
});