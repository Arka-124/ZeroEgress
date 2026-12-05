import React from 'react';

/**
 * Slow-drifting colour fields behind the whole app. Glass needs something to refract:
 * on a flat background it is invisible. Pure CSS gradients (no blur filter), moved with
 * transforms only, so it stays cheap. Hidden for reduced transparency, still for
 * reduced motion and on low-power devices (see index.css).
 */
export const AmbientBackdrop: React.FC = () => (
  <div className="ambient-backdrop" aria-hidden="true">
    <div className="ambient-blob ambient-blob-a" />
    <div className="ambient-blob ambient-blob-b" />
    <div className="ambient-blob ambient-blob-c" />
    <div className="ambient-blob ambient-blob-tint" />
    <div className="ambient-grain" />
  </div>
);
