/** Tiny app-wide toast: call toast() from anywhere; <Toaster /> in App shows it. */
export const TOAST_EVENT = 'zeroegress:toast';
export interface ToastDetail {
  text: string;
  tone?: 'ok' | 'info';
}
export function toast(text: string, tone: ToastDetail['tone'] = 'info'): void {
  window.dispatchEvent(new CustomEvent<ToastDetail>(TOAST_EVENT, { detail: { text, tone } }));
}
