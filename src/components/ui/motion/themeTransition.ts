/**
 * Switches the theme with a circular reveal from the point that was clicked, using the
 * View Transitions API. Falls back to an instant switch where it is missing or where
 * reduced motion is requested.
 */
type ViewTransitionDoc = Document & { startViewTransition?: (cb: () => void) => unknown };

export function switchTheme(apply: () => void, origin?: { x: number; y: number }): void {
  const doc = document as ViewTransitionDoc;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!doc.startViewTransition || reduced) {
    apply();
    return;
  }
  const x = origin?.x ?? window.innerWidth - 40;
  const y = origin?.y ?? 28;
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  const root = document.documentElement;
  root.style.setProperty('--vt-x', `${x}px`);
  root.style.setProperty('--vt-y', `${y}px`);
  root.style.setProperty('--vt-r', `${radius}px`);
  doc.startViewTransition(apply);
}
