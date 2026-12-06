import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import './index.css';
import App from './App.tsx';
import { installGlassEnvironment } from './components/ui/glass/glassEnvironment.ts';
import { applyProMode } from './navigation/prefs.ts';
import { installWebIntakeGuard, webLimitsApply } from './engine/webLimits.ts';
import { isTauriEnvironment } from './engine/platform.ts';
import { installWindowChrome } from './engine/windowChrome.ts';

// Decide how much of the glass material this device runs (lens warp, lite mode).
installGlassEnvironment();
// Desktop app only: frame classes (custom title bar, Mica) and a window theme that follows the app's.
installWindowChrome();
applyProMode();

// Offline caching is for the web app only. The desktop app ships its files inside the
// installer; a service worker there would keep serving the old version after an update.
if (isTauriEnvironment()) void removeDesktopServiceWorkers();
else registerSW({ immediate: true });

async function removeDesktopServiceWorkers() {
  if (!('serviceWorker' in navigator)) return;
  const registrations = await navigator.serviceWorker.getRegistrations();
  if (registrations.length === 0) return;
  await Promise.all(registrations.map((r) => r.unregister()));
  if ('caches' in window) await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
  // The page was served by the old worker, so load it again from the app itself.
  if (navigator.serviceWorker.controller) window.location.reload();
}

// The browser build takes files within its limits only (size, count); the desktop app has none.
if (webLimitsApply()) installWebIntakeGuard();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Signal cinematic preloader that React bundle has mounted and rendered
if (typeof window !== 'undefined') {
  window.dispatchEvent(new Event('zeroegress:app-ready'));
}
