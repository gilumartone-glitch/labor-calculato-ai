import { createContext, useContext, useLayoutEffect, useRef, type ReactNode, type SyntheticEvent } from "react";

const ReadOnlyContext = createContext(false);
export const useReadOnly = () => useContext(ReadOnlyContext);
export const READ_ONLY_ALLOWED = '[data-readonly-allow="true"], [role="tab"], summary';

/** Read-only is an interaction boundary, not a replacement for server authorization. */
export function ReadOnlyBoundary({ readOnly, children, className }: { readOnly: boolean; children: ReactNode; className?: string }) {
  const inherited = useReadOnly();
  const locked = inherited || readOnly;
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = root.current;
    if (!locked || !element) return;
    const changed = new Set<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLButtonElement>();
    const disable = () => {
      element.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLButtonElement>('input, textarea, select, button').forEach((control) => {
        if (!control.matches(READ_ONLY_ALLOWED) && !control.disabled) {
          changed.add(control);
          control.disabled = true;
        }
      });
    };
    disable();
    const observer = new MutationObserver(disable);
    observer.observe(element, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    return () => { observer.disconnect(); changed.forEach((control) => { control.disabled = false; }); };
  }, [locked]);

  // React events from portalled dialogs still bubble through this boundary.
  const preventMutation = (event: SyntheticEvent) => {
    if (!locked || !(event.target instanceof Element)) return;
    const control = event.target.closest('button, input, textarea, select, [role="button"], [role="checkbox"], [role="switch"], [contenteditable="true"]');
    if (control && !control.matches(READ_ONLY_ALLOWED)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  return <ReadOnlyContext.Provider value={locked}>
    <div ref={root} className={className} onClickCapture={preventMutation} onChangeCapture={preventMutation}
      onSubmitCapture={(event) => { if (locked) { event.preventDefault(); event.stopPropagation(); } }}>
      {children}
    </div>
  </ReadOnlyContext.Provider>;
}