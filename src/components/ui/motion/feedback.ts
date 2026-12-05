/**
 * Small rewards when a job finishes: a confetti burst for big savings, a short vibration
 * on phones and an optional chime (off by default). Everything is generated on the
 * device; nothing is loaded or sent. Preferences and the running "bytes saved" total
 * live in localStorage on this device only.
 */

const SOUND_KEY = 'zeroegress-sound';
const SAVED_KEY = 'zeroegress-bytes-saved';
export const SAVINGS_EVENT = 'zeroegress:savings-updated';

const reducedMotion = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/* ------------------------------------------------------------------ preferences */

export function isSoundEnabled(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) === 'on';
  } catch {
    return false;
  }
}

export function setSoundEnabled(on: boolean): void {
  try {
    localStorage.setItem(SOUND_KEY, on ? 'on' : 'off');
  } catch {
    /* storage blocked: the setting just won't persist */
  }
  if (on) playChime();
}

/* ------------------------------------------------------------------ savings total */

export function getBytesSaved(): number {
  try {
    const n = Number(localStorage.getItem(SAVED_KEY));
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function addBytesSaved(bytes: number): void {
  if (!(bytes > 0)) return;
  try {
    localStorage.setItem(SAVED_KEY, String(getBytesSaved() + bytes));
  } catch {
    return;
  }
  window.dispatchEvent(new Event(SAVINGS_EVENT));
}

/* ------------------------------------------------------------------ effects */

let audio: AudioContext | null = null;

function playChime(): void {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    audio ??= new Ctx();
    const ctx = audio;
    const now = ctx.currentTime;
    [880, 1318.5].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const t = now + i * 0.09;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.06, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.34);
    });
  } catch {
    /* audio unavailable */
  }
}

function vibrate(): void {
  try {
    navigator.vibrate?.(14);
  } catch {
    /* not supported */
  }
}

const CONFETTI_COLOURS = ['--ze-accent', '#818cf8', '#fbbf24', '#f472b6', '#34d399'];

/** A light burst from a point on screen. Skipped for reduced motion. */
export function confettiBurst(x: number, y: number, count = 42): void {
  if (reducedMotion() || typeof document === 'undefined') return;
  const canvas = document.createElement('canvas');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;
  Object.assign(canvas.style, {
    position: 'fixed',
    inset: '0',
    width: '100vw',
    height: '100vh',
    pointerEvents: 'none',
    zIndex: '70',
  });
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    return;
  }
  ctx.scale(dpr, dpr);
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--ze-accent').trim() || '#2dd4bf';
  const parts = Array.from({ length: count }, () => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 0.9;
    const speed = 5 + Math.random() * 6;
    const colour = CONFETTI_COLOURS[Math.floor(Math.random() * CONFETTI_COLOURS.length)];
    return {
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      w: 4 + Math.random() * 4,
      h: 6 + Math.random() * 6,
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.3,
      colour: colour.startsWith('--') ? accent : colour,
    };
  });
  const start = performance.now();
  const DURATION = 1300;
  const tick = (now: number) => {
    const t = now - start;
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    const fade = Math.max(0, 1 - t / DURATION);
    for (const p of parts) {
      p.vy += 0.28;
      p.vx *= 0.985;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.colour;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, Math.abs(Math.cos(p.rot * 2)) * p.h + 1);
      ctx.restore();
    }
    if (t < DURATION) requestAnimationFrame(tick);
    else canvas.remove();
  };
  requestAnimationFrame(tick);
}

export interface CelebrateOptions {
  /** Bytes in and out, to decide how big the moment is and to add to the saved total. */
  inputBytes?: number;
  outputBytes?: number;
  /** Where the burst starts (usually the result card). */
  origin?: { x: number; y: number };
}

/** Big savings: at least 30% smaller and at least 256 KB saved. */
export function isBigSaving(inputBytes = 0, outputBytes = 0): boolean {
  const saved = inputBytes - outputBytes;
  return inputBytes > 0 && saved >= 256 * 1024 && saved / inputBytes >= 0.3;
}

let lastCue = 0;

/** Call once when a job finishes successfully. Batches get one chime, not one per file. */
export function celebrate({ inputBytes = 0, outputBytes = 0, origin }: CelebrateOptions = {}): void {
  if (inputBytes > 0 && outputBytes > 0 && outputBytes < inputBytes) addBytesSaved(inputBytes - outputBytes);
  const now = Date.now();
  if (now - lastCue > 700) {
    lastCue = now;
    vibrate();
    if (isSoundEnabled()) playChime();
  }
  if (isBigSaving(inputBytes, outputBytes)) {
    const x = origin?.x ?? window.innerWidth / 2;
    const y = origin?.y ?? window.innerHeight / 3;
    confettiBurst(x, y);
  }
}
