import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { departmentAllowed, type DepartmentScope } from "@/lib/department-permissions";

export type PageKey = "preventivi" | "flow" | "contabilita" | "falegnameria" | "montaggi" | "produzione" | "logistica" | "pianificazione" | "dipendenti" | "gestionale" | "admin";
export type Level = "none" | "read" | "write";

type State = {
  loading: boolean;
  isAdmin: boolean;
  approved: boolean;
  roles: string[];
  perms: Record<string, Level>;
  settori: string[];
  /** settori di cui l'utente è responsabile (profiles.responsabile_settori, se presente) */
  responsabileSettori: string[];
};

export const usePermissions = () => {
  const { user, loading: authLoading } = useAuth();
  const [state, setState] = useState<State>({ loading: true, isAdmin: false, approved: false, roles: [], perms: {}, settori: [], responsabileSettori: [] });

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setState({ loading: false, isAdmin: false, approved: false, roles: [], perms: {}, settori: [], responsabileSettori: [] });
      return;
    }
    let cancelled = false;
    (async () => {
      const [{ data: roles }, { data: perms }, { data: profile }, responsabili] = await Promise.all([
        supabase.from("user_roles").select("role").eq("user_id", user.id),
        supabase.from("user_permissions").select("page_key, level").eq("user_id", user.id),
        supabase.from("profiles").select("approved, settori").eq("id", user.id).maybeSingle(),
        // Responsabili di settore: lettura separata, così finché la colonna non esiste
        // l'errore non tocca gli altri permessi (nessuno risulta responsabile, tranne l'admin).
        (supabase.from("profiles") as any).select("responsabile_settori").eq("id", user.id).maybeSingle()
          .then((r: any) => (r?.error ? [] : ((r?.data?.responsabile_settori ?? []) as string[])), () => [] as string[]),
      ]);
      if (cancelled) return;
      const roleList = (roles ?? []).map((r: any) => r.role as string);
      const isAdmin = roleList.includes("admin");
      const map: Record<string, Level> = {};
      (perms ?? []).forEach((p: any) => { map[p.page_key] = p.level as Level; });
      const settori = (((profile as any)?.settori ?? []) as string[]) || [];
      setState({ loading: false, isAdmin, approved: !!profile?.approved, roles: roleList, perms: map, settori, responsabileSettori: Array.isArray(responsabili) ? responsabili : [] });
    })();
    return () => { cancelled = true; };
  }, [user, authLoading]);

  const can = (page: PageKey, required: Level = "read") => {
    // Nel Gestionale entra SOLO chi ha il permesso acceso, amministratori compresi (regola del titolare, 29/12/2026):
    // lo stesso vale nel database (`has_permission` per la pagina «gestionale»).
    if (state.isAdmin && page !== "gestionale") return true;
    if (page === "gestionale" && !state.approved && !state.isAdmin) return false;
    // La Pianificazione è visibile a tutti gli utenti approvati.
    if (page === "pianificazione" && required === "read") return state.approved;
    const meets = (lvl: Level) => {
      if (required === "read") return lvl === "read" || lvl === "write";
      if (required === "write") return lvl === "write";
      return true;
    };
    if (meets(state.perms[page] ?? "none")) return true;
    // La Logistica è accessibile anche a chi ha i permessi di Produzione.
    if (page === "logistica") return meets(state.perms["produzione"] ?? "none");
    return false;
  };

  const isAmministrazione = state.isAdmin || (state.settori ?? []).includes("amministrazione");

  /** Responsabile di un settore (es. "stampa_3d"): l'amministratore lo è sempre. */
  const isResponsabile = (settore: string) => state.isAdmin || (state.responsabileSettori ?? []).includes(settore);

  const canDepartment = (scope: DepartmentScope, department: string, required: Level = "read") =>
    !state.loading && departmentAllowed(state.perms, state.isAdmin, scope, department, required,
      scope === "progettazione" ? can("preventivi", required) ||
        (department === "falegnameria" && can("falegnameria", required)) ||
        (department === "montaggi" && can("montaggi", required)) : true);

  return { ...state, can, canDepartment, isAmministrazione, isResponsabile };
};
