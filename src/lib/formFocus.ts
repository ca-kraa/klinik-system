const FOCUSABLE =
  'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), [contenteditable="true"]';


export function focusFirstInvalid(root?: ParentNode | null): boolean {
  if (typeof window === 'undefined') return false;
  
  
  const dialogs =
    typeof document === 'undefined'
      ? null
      : document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]');
  const scope: ParentNode | null =
    root ?? (dialogs && dialogs.length > 0 ? dialogs[dialogs.length - 1] : document);
  if (!scope) return false;

  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  const run = () => {
    const invalid = scope.querySelector<HTMLElement>(
      '[aria-invalid="true"], [data-invalid="true"]',
    );
    if (!invalid) return;
    invalid.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
    const candidate = invalid.matches(FOCUSABLE)
      ? invalid
      : invalid.querySelector<HTMLElement>(FOCUSABLE);
    
    
    const target = candidate && candidate.getClientRects().length > 0 ? candidate : invalid;
    
    window.setTimeout(() => {
      if (!target.matches(FOCUSABLE)) target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    }, 80);
  };

  window.requestAnimationFrame(() => window.requestAnimationFrame(run));
  return true;
}
