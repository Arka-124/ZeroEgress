/** Small per-device preferences: favourites, recent tools, Pro mode, first-run tour. */

const FAV_KEY = 'zeroegress-favourites';
const RECENT_KEY = 'zeroegress-recent-tools';
const PRO_KEY = 'zeroegress-pro-mode';
const TOUR_KEY = 'zeroegress-tour-done';
export const PREFS_EVENT = 'zeroegress:prefs-updated';
const RECENT_MAX = 6;

function readList(key: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage blocked: preference just won't persist */
  }
  window.dispatchEvent(new Event(PREFS_EVENT));
}

export const getFavourites = (): string[] => readList(FAV_KEY);
export const isFavourite = (id: string): boolean => getFavourites().includes(id);
export function toggleFavourite(id: string): void {
  const list = getFavourites();
  write(FAV_KEY, JSON.stringify(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
}

export const getRecent = (): string[] => readList(RECENT_KEY);
export function recordRecent(id: string): void {
  write(RECENT_KEY, JSON.stringify([id, ...getRecent().filter((x) => x !== id)].slice(0, RECENT_MAX)));
}

export function isProMode(): boolean {
  try {
    return localStorage.getItem(PRO_KEY) === 'on';
  } catch {
    return false;
  }
}
export function setProMode(on: boolean): void {
  document.documentElement.classList.toggle('ze-pro', on);
  write(PRO_KEY, on ? 'on' : 'off');
}
/** Apply the saved Pro mode before first paint. */
export function applyProMode(): void {
  document.documentElement.classList.toggle('ze-pro', isProMode());
}

export function isTourDone(): boolean {
  try {
    return localStorage.getItem(TOUR_KEY) === 'done';
  } catch {
    return true; // no storage: don't nag on every visit
  }
}
export function setTourDone(done: boolean): void {
  try {
    if (done) localStorage.setItem(TOUR_KEY, 'done');
    else localStorage.removeItem(TOUR_KEY);
  } catch {
    /* ignore */
  }
}

/* Self-destructing outputs: results wipe themselves after this many minutes (0 = off). */
const SELF_DESTRUCT_KEY = 'zeroegress-self-destruct';
export const SELF_DESTRUCT_CHOICES = [0, 5, 15, 60] as const;
export function getSelfDestructMinutes(): number {
  try {
    const n = Number(localStorage.getItem(SELF_DESTRUCT_KEY));
    return (SELF_DESTRUCT_CHOICES as readonly number[]).includes(n) ? n : 0;
  } catch {
    return 0;
  }
}
export function setSelfDestructMinutes(minutes: number): void {
  write(SELF_DESTRUCT_KEY, String(minutes));
}
/** Next choice in the off → 5 → 15 → 60 → off cycle. */
export function nextSelfDestruct(current = getSelfDestructMinutes()): number {
  const i = (SELF_DESTRUCT_CHOICES as readonly number[]).indexOf(current);
  return SELF_DESTRUCT_CHOICES[(i + 1) % SELF_DESTRUCT_CHOICES.length];
}
