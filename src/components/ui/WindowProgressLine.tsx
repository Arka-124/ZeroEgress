import React, { useEffect, useState } from 'react';
import { subscribeWindowProgress, windowProgress } from '../../engine/windowChrome.ts';

/** A thin teal line along the very top of the desktop window while any job runs. */
export const WindowProgressLine: React.FC = () => {
  const [ratio, setRatio] = useState<number | null>(windowProgress);
  useEffect(() => subscribeWindowProgress(setRatio), []);

  return (
    <div className={`window-progress ${ratio === null ? '' : 'window-progress-on'}`} aria-hidden="true">
      <span style={{ transform: `scaleX(${Math.max(0.02, Math.min(1, ratio ?? 0))})` }} />
    </div>
  );
};
