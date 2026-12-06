import React from 'react';

export interface BadgeProps {
  children: React.ReactNode;
  variant?: 'default' | 'success' | 'warning' | 'info' | 'outline';
  size?: 'sm' | 'md';
  className?: string;
  dot?: boolean;
}

export const Badge: React.FC<BadgeProps> = ({
  children,
  variant = 'default',
  size = 'sm',
  className = '',
  dot = false,
}) => {
  const sizeStyles = size === 'sm' ? 'text-[10px] px-1.5 py-0.5 gap-1.5' : 'text-[11px] px-2 py-1 gap-2';

  const variantStyles = {
    default: 'bg-transparent text-zinc-300 border-[var(--glass-hairline)]',
    success: 'bg-transparent text-emerald-400 border-current',
    warning: 'bg-transparent text-amber-400 border-current',
    info: 'bg-transparent text-zinc-200 border-[var(--ze-line)]',
    outline: 'bg-transparent text-zinc-400 border-[var(--glass-hairline)]',
  }[variant];

  const dotColors = {
    default: 'bg-zinc-400',
    success: 'bg-emerald-400',
    warning: 'bg-amber-400',
    info: 'bg-zinc-200',
    outline: 'bg-zinc-500',
  }[variant];

  return (
    <span
      className={`inline-flex items-center font-mono font-medium rounded-none border uppercase tracking-[0.08em] ${sizeStyles} ${variantStyles} ${className}`}
    >
      {dot && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColors}`} />}
      {children}
    </span>
  );
};
