import type { DepartmentState } from '@/components/calculator/types';

export type QuoteCollection = 'pieces' | 'materials' | 'operations' | 'perimeters' | 'transports';
export function removeQuoteItem(state: DepartmentState, collection: QuoteCollection, id: string, pieceId?: string): DepartmentState {
  if (pieceId) return { ...state, pieces: state.pieces.map(p => p.id === pieceId ? { ...p, perimeters: p.perimeters.filter(r => r.id !== id) } : p) };
  return { ...state, [collection]: state[collection].filter(row => row.id !== id) };
}

/** Only explicit array edits in an otherwise identical loaded snapshot may empty a draft. */
export function isExplicitQuoteEdit(local: Record<string, any>, remote: Record<string, any>): boolean {
  const strip = (snap: Record<string, any>) => {
    const { salesCarts, departments, subProjects, ...rest } = snap;
    return { ...rest, departments: departments && Object.fromEntries(Object.entries(departments).map(([key, value]) => {
      const { pieces, materials, operations, perimeters, transports, ...meta } = value as Record<string, any>;
      return [key, meta];
    })), subProjects: subProjects?.map(({ productWorks, ...sub }: any) => sub) };
  };
  if (!local.departments || !remote.departments || Array.isArray(local.departments) || Array.isArray(remote.departments)) return false;
  if (!Object.keys(remote.departments).every(k => local.departments[k] && ['pieces', 'materials', 'operations', 'perimeters', 'transports'].every(c => Array.isArray(local.departments[k][c])))) return false;
  if (remote.salesCarts && !local.salesCarts) return false;
  return JSON.stringify(strip(local)) === JSON.stringify(strip(remote));
}
