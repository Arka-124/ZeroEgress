import React from 'react';

/** The drop-zone icon inside two slow dashed rings; the rings tighten and speed up while dragging. */
export const VaultEmblem: React.FC<{ active?: boolean; className?: string; children: React.ReactNode }> = ({
  active = false,
  className = '',
  children,
}) => (
  <div className={`vault ${className}`} data-active={active ? 'true' : 'false'}>
    <span className="vault-ring vault-ring-outer" aria-hidden="true" />
    <span className="vault-ring" aria-hidden="true" />
    {children}
  </div>
);
