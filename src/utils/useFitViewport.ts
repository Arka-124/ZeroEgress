import { useEffect, type RefObject } from 'react';

/** Space taken below `el` until the end of the page: the rest of <main>, its padding and the footer. */
function spaceBelow(el: HTMLElement): number | null {
  const main = el.closest('main');
  const last = main?.lastElementChild;
  if (!main || !last) return null;
  let below = last.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom + parseFloat(getComputedStyle(main).paddingBottom || '0');
  for (let s = main.nextElementSibling; s; s = s.nextElementSibling) {
    const pos = getComputedStyle(s).position;
    if (pos !== 'fixed' && pos !== 'absolute') below += s.getBoundingClientRect().height;
  }
  return below;
}

/**
 * Sizes a placeholder (an empty drop zone) so the page ends exactly at the bottom of the
 * window: it grows to fill a large or full-screen window and shrinks in a small one, so the
 * header, the placeholder and the footer fit without scrolling. Below `minPx` it keeps its
 * normal size and the page scrolls as usual.
 */
export function useFitViewport(ref: RefObject<HTMLElement | null>, enabled = true, minPx = 220): void {
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    let frame = 0;

    const fit = () => {
      frame = 0;
      const below = spaceBelow(el);
      if (below === null) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      const avail = Math.floor(window.innerHeight - top - below);
      const fits = avail >= minPx;
      const height = fits ? `${avail}px` : '';
      if (el.style.height !== height) {
        el.style.height = height;
        el.style.minHeight = fits ? '0px' : '';
      }
      el.classList.toggle('ze-fit', fits);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(fit);
    };

    fit();
    window.addEventListener('resize', schedule);
    // Anything above or below that changes size (a notice, fonts loading, the window) moves the target.
    const ro = new ResizeObserver(schedule);
    const main = el.closest('main');
    if (main) ro.observe(main);
    document.fonts?.ready.then(schedule).catch(() => {});

    return () => {
      window.removeEventListener('resize', schedule);
      ro.disconnect();
      if (frame) cancelAnimationFrame(frame);
      el.style.height = '';
      el.style.minHeight = '';
      el.classList.remove('ze-fit');
    };
  }, [ref, enabled, minPx]);
}
