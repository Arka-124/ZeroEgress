/**
 * Marks elements that can be previewed with Space (Quick Look).
 * Usage: <div ref={quickLookRef(file)}>…</div>. The file stays in memory only.
 */
export interface QuickLookItem {
  blob: Blob;
  name: string;
}

const items = new WeakMap<Element, QuickLookItem>();

export function quickLookRef(blob: Blob | undefined | null, name?: string) {
  return (el: HTMLElement | null) => {
    if (!el || !blob) return;
    items.set(el, { blob, name: name ?? (blob instanceof File ? blob.name : 'file') });
    el.dataset.quicklook = 'true';
    return () => {
      items.delete(el);
      delete el.dataset.quicklook;
    };
  };
}

export function quickLookItemAt(el: Element | null): QuickLookItem | null {
  const host = el?.closest('[data-quicklook]');
  return host ? (items.get(host) ?? null) : null;
}
