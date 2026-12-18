import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { WorkshopSummaryItems } from './WorkshopSummaryItems';
const mock = vi.hoisted(() => ({ setState: vi.fn(), flush: vi.fn(), project: {
  materials: [{ id: 'm', custom: { name: 'Legno prova' } }], labor: [{ id: 'l', workerId: 'w', hours: 3 }],
  transports: [{ id: 't', description: 'Trasporto prova' }], workers: [{ id: 'w', name: 'Operaio prova' }], materialCatalog: [],
} }));
vi.mock('@/hooks/useCloudWorkspace', () => ({ useCloudWorkspace: () => ({ state: mock.project, ready: true, status: 'idle', setState: mock.setState, flush: mock.flush }) }));
afterEach(() => { cleanup(); vi.clearAllMocks(); localStorage.clear(); });
for (const [collection, name] of [['materials', 'Legno prova'], ['labor', 'Manodopera · Operaio prova · 3 h'], ['transports', 'Trasporto prova']] as const) {
  it(`rimuove ${collection} dal workspace originale mantenendo tutte le altre voci`, () => {
    localStorage.setItem('officina:active-draft', 'test');
    render(<WorkshopSummaryItems department="falegnameria" writable />);
    fireEvent.click(screen.getByRole('button', { name: `Togli ${name} dal preventivo` }));
    const next = mock.setState.mock.calls[0][0];
    expect(next[collection]).toEqual([]);
    for (const other of ['materials', 'labor', 'transports']) if (other !== collection) expect(next[other]).toEqual(mock.project[other as keyof typeof mock.project]);
    expect(JSON.parse(localStorage.getItem('officina:falegnameria-module:v2:test')!)).toEqual(next);
  });
}
it('la sola lettura non può cancellare la voce originale', () => {
  render(<WorkshopSummaryItems department="falegnameria" writable={false} />);
  const button = screen.getByRole('button', { name: 'Togli Legno prova dal preventivo' });
  expect(button).toBeDisabled();
  fireEvent.click(button);
  expect(mock.setState).not.toHaveBeenCalled();
});
