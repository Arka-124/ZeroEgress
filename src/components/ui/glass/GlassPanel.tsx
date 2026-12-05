import React, { useCallback, useRef } from 'react';

type GlassTag = 'div' | 'header' | 'nav' | 'section' | 'aside' | 'footer' | 'dialog';

export interface GlassPanelProps extends React.HTMLAttributes<HTMLElement> {
  /** Element to render. Defaults to `div`. */
  as?: GlassTag;
  /** `strong` for text-heavy panels such as modals, `subtle` for chips and small buttons. */
  variant?: 'default' | 'strong' | 'subtle';
  /** Bend the backdrop like a lens (Chromium only; frosted glass elsewhere). */
  liquid?: boolean;
  /** Light that follows the pointer across the panel. */
  specular?: boolean;
  ref?: React.Ref<HTMLElement>;
}

const VARIANT_CLASS: Record<NonNullable<GlassPanelProps['variant']>, string> = {
  default: '',
  strong: 'glass-strong',
  subtle: 'glass-subtle',
};

/**
 * The one glass surface for floating UI: header, nav, modals, toasts, popovers.
 * Keep it off the main work area; glass is for layers that float above content.
 */
export const GlassPanel: React.FC<GlassPanelProps> = ({
  as = 'div',
  variant = 'default',
  liquid = false,
  specular = false,
  className = '',
  onPointerMove,
  children,
  ...rest
}) => {
  const frame = useRef<number | null>(null);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      onPointerMove?.(e);
      if (!specular || e.pointerType !== 'mouse') return;
      const el = e.currentTarget;
      const { clientX, clientY } = e;
      if (frame.current !== null) return;
      frame.current = requestAnimationFrame(() => {
        frame.current = null;
        const rect = el.getBoundingClientRect();
        el.style.setProperty('--glass-x', `${clientX - rect.left}px`);
        el.style.setProperty('--glass-y', `${clientY - rect.top}px`);
      });
    },
    [specular, onPointerMove]
  );

  const classes = [
    'glass',
    VARIANT_CLASS[variant],
    liquid ? 'glass-liquid' : '',
    specular ? 'glass-specular' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const Tag = as as React.ElementType;
  return (
    <Tag className={classes} onPointerMove={handlePointerMove} {...rest}>
      {children}
    </Tag>
  );
};
