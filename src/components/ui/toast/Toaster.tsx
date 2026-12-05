import React, { useEffect, useState } from 'react';
import { CheckCircle2, Info } from 'lucide-react';
import { GlassPanel } from '../glass';
import { TOAST_EVENT, type ToastDetail } from './toast';

export const Toaster: React.FC = () => {
  const [current, setCurrent] = useState<(ToastDetail & { id: number }) | null>(null);

  useEffect(() => {
    let timer = 0;
    const onToast = (e: Event) => {
      const detail = (e as CustomEvent<ToastDetail>).detail;
      window.clearTimeout(timer);
      setCurrent({ ...detail, id: Date.now() });
      timer = window.setTimeout(() => setCurrent(null), 3200);
    };
    window.addEventListener(TOAST_EVENT, onToast);
    return () => {
      window.removeEventListener(TOAST_EVENT, onToast);
      window.clearTimeout(timer);
    };
  }, []);

  if (!current) return null;
  const Icon = current.tone === 'ok' ? CheckCircle2 : Info;
  return (
    <div className="fixed inset-x-0 bottom-6 z-[70] flex justify-center px-4 pointer-events-none" role="status" aria-live="polite">
      <GlassPanel key={current.id} variant="strong" className="animate-pop-in flex items-center gap-2.5 rounded-full px-4 py-2 text-sm text-zinc-100">
        <Icon className={`h-4 w-4 ${current.tone === 'ok' ? 'text-emerald-400' : 'text-accent'}`} />
        {current.text}
      </GlassPanel>
    </div>
  );
};
