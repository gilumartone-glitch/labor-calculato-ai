import { supabase } from "@/integrations/supabase/client";

export type ContabContact = {
  id: string;
  type: "cliente" | "fornitore" | "entrambi";
  name: string;
  email?: string;
  phone?: string;
  vat?: string;
  createdAt: string;
};

const KEY = "main";

/** Carica i contatti dall'anagrafica condivisa (contabilita_state.data.contacts). */
export async function loadContabContacts(): Promise<ContabContact[]> {
  const { data: rows, error } = await (supabase.rpc as any)("get_contabilita_state_public", { _key: KEY });
  const data = Array.isArray(rows) ? rows[0] ?? null : rows;
  if (error || !data?.data) return [];
  const arr = (data.data as any).contacts;
  if (!Array.isArray(arr)) return [];
  return arr.map((c: any) => ({
    id: String(c.id ?? crypto.randomUUID()),
    type: c.type === "fornitore" || c.type === "entrambi" ? c.type : "cliente",
    name: String(c.name ?? "").trim(),
    email: c.email,
    phone: c.phone,
    vat: c.vat,
    createdAt: c.createdAt ?? new Date().toISOString(),
  })).filter((c) => c.name);
}

/**
 * Aggiunge un contatto all'anagrafica condivisa.
 * Passa dalla funzione del database che tocca solo l'elenco dei contatti: mai
 * rileggere e riscrivere da qui l'intera contabilità, perché la lettura
 * condivisa non contiene gli stipendi e riscriverla li cancellerebbe.
 */
export async function addContabContact(input: { name: string; type: "cliente" | "fornitore" | "entrambi"; email?: string; phone?: string }): Promise<ContabContact> {
  const name = input.name.trim();
  if (!name) throw new Error("Nome contatto richiesto");
  const { data, error } = await (supabase.rpc as any)("add_contabilita_contact", {
    _key: KEY,
    _name: name,
    _type: input.type,
    _email: input.email ?? null,
    _phone: input.phone ?? null,
  });
  if (error) throw error;
  const c = (data ?? {}) as any;
  return {
    id: String(c.id ?? ""),
    type: c.type === "fornitore" || c.type === "entrambi" ? c.type : "cliente",
    name: String(c.name ?? name),
    email: c.email,
    phone: c.phone,
    vat: c.vat,
    createdAt: c.createdAt ?? new Date().toISOString(),
  };
}
