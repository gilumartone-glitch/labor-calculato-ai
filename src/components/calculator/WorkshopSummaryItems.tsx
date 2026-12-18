import { useEffect } from 'react';
import { Trash2 } from 'lucide-react';
import { useCloudWorkspace } from '@/hooks/useCloudWorkspace';
import { ReadOnlyBoundary, useReadOnly } from '@/components/ReadOnlyBoundary';

/** Edits the same workspace as the department, not a detached quote copy. */
export function WorkshopSummaryItems({ department, writable }: { department: 'falegnameria' | 'montaggi'; writable: boolean }) {
  return <ReadOnlyBoundary readOnly={!writable}><Items department={department} /></ReadOnlyBoundary>;
}
function Items({ department }: { department: 'falegnameria' | 'montaggi' }) {
  const draft = localStorage.getItem('officina:active-draft') || 'default';
  const localKey = `officina:${department}-module:v2:${draft}`;
  const readOnly = useReadOnly();
  const cloud = useCloudWorkspace<any>(`${department}_project:${draft}`, null, { localStorageKeys: [localKey] });
  useEffect(() => () => cloud.flush(), [cloud.flush]);
  useEffect(() => {
    if (!cloud.ready || !cloud.state) return;
    localStorage.setItem(localKey, JSON.stringify(cloud.state));
    window.dispatchEvent(new Event('workshop-summary-updated'));
  }, [cloud.ready, cloud.state, localKey]);
  if (!cloud.ready || !cloud.state) return null;
  const project = cloud.state;
  const rows = ['materials', 'labor', 'transports'].flatMap(collection => (project[collection] ?? []).map((r: any) => ({
    collection, id: r.id,
    name: collection === 'materials' ? r.custom?.name || project.materialCatalog?.find((m: any) => m.id === r.materialId)?.name || 'Materiale'
      : collection === 'labor' ? `Manodopera · ${project.workers?.find((w: any) => w.id === r.workerId)?.name || 'Lavoratore'} · ${r.hours || 0} h`
      : r.description || 'Trasporto',
  })));
  const remove = (collection: string, id: string) => {
    if (readOnly) return;
    const next = { ...project, [collection]: project[collection].filter((r: any) => r.id !== id) };
    cloud.setState(next);
    localStorage.setItem(localKey, JSON.stringify(next));
    if (department === 'falegnameria' && collection === 'labor') localStorage.removeItem(`officina:falegnameria-costi:${draft}`);
    window.dispatchEvent(new Event('workshop-summary-updated'));
  };
  return <>{rows.length > 0 && <h4 className="mt-3 font-semibold">Voci di {department === 'falegnameria' ? 'Costruzione' : 'Montaggi'}</h4>}<ul className="mt-3 space-y-2 text-sm">{rows.map((r: any) => <li key={`${r.collection}:${r.id}`} className="flex justify-between gap-3 border-t border-dashed border-ink/20 pt-2">
    <span>{r.name}</span><button type="button" aria-label={`Togli ${r.name} dal preventivo`} title={`Togli ${r.name} dal preventivo`} className="text-destructive shrink-0 inline-flex items-center justify-center rounded-sm p-2 hover:bg-destructive/10" onClick={() => remove(r.collection, r.id)}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
  </li>)}</ul>
    {department === 'montaggi' && project.trasferte && <button type="button" aria-label="Togli trasferta dal preventivo" title="Togli trasferta dal preventivo" className="mt-2 text-destructive inline-flex items-center justify-center rounded-sm p-2 hover:bg-destructive/10" onClick={() => { if (readOnly) return; const next = { ...project, trasferte: null }; cloud.setState(next); localStorage.setItem(localKey, JSON.stringify(next)); window.dispatchEvent(new Event('workshop-summary-updated')); }}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>}
    {cloud.status === 'error' && <p role="alert">La cancellazione non è ancora salvata. Non chiudere la scheda.</p>}
  </>;
}
