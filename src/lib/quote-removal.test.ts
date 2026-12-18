import { expect, it } from 'vitest';
import { isExplicitQuoteEdit, removeQuoteItem, type QuoteCollection } from './quote-removal';
import type { DepartmentState } from '@/components/calculator/types';
const empty: DepartmentState = { pieces: [], materials: [], operations: [], perimeters: [], transports: [] };
for (const collection of ['pieces', 'materials', 'operations', 'perimeters', 'transports'] as QuoteCollection[]) {
  it(`elimina anche l'ultima voce ${collection} mantenendo le altre e permettendo il salvataggio vuoto`, () => {
    const state = { ...empty, [collection]: [{ id: 'removed' }] } as DepartmentState;
    const next = removeQuoteItem(state, collection, 'removed');
    expect(next[collection]).toEqual([]);
    expect(state[collection]).toHaveLength(1);
    expect(isExplicitQuoteEdit({ departments: { tappezzeria: next } }, { departments: { tappezzeria: state } })).toBe(true);
  });
}
it('rimuove una lavorazione del pezzo senza eliminare il pezzo o quelle degli altri', () => {
  const state = { ...empty, pieces: [{ id: 'a', perimeters: [{ id: 'cut' }, { id: 'sew' }] }, { id: 'b', perimeters: [{ id: 'cut' }] }] } as DepartmentState;
  const next = removeQuoteItem(state, 'perimeters', 'cut', 'a');
  expect(next.pieces[0].perimeters.map(r => r.id)).toEqual(['sew']);
  expect(next.pieces[1]).toBe(state.pieces[1]);
});
it('non accetta uno scheletro non caricato o la perdita dei metadati del progetto', () => {
  const remote = { jobName: 'Prova', departments: { tappezzeria: empty } };
  expect(isExplicitQuoteEdit({}, remote)).toBe(false);
  expect(isExplicitQuoteEdit({ departments: { tappezzeria: empty } }, remote)).toBe(false);
  expect(isExplicitQuoteEdit({ jobName: 'Prova', departments: { tappezzeria: {} } }, remote)).toBe(false);
});
it('togliere il Sipario elimina il prodotto intero con tutte le sue lavorazioni e conserva il Fondale', () => {
  const sipario = { id: 'sipario', confectionType: 'Sipario', productName: 'Velluto', perimeters: [{ id: 'taglio' }, { id: 'cucitura' }] };
  const fondale = { id: 'fondale', confectionType: 'Fondale', productName: 'Velluto', perimeters: [{ id: 'taglio-fondale' }] };
  const state = { ...empty, pieces: [sipario, fondale] } as DepartmentState;
  const next = removeQuoteItem(state, 'pieces', 'sipario');
  expect(next.pieces).toEqual([fondale]);
  expect(state.pieces).toEqual([sipario, fondale]);
});
