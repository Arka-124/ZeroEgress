import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import './index.css';
import App from './App.tsx';
import { installWebIntakeGuard, webLimitsApply } from './engine/webLimits.ts';

// Register offline Service Worker caching
registerSW({ immediate: true });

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
