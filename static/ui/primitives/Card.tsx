import type { HTMLAttributes, ReactNode } from 'react';
import { useId } from 'react';

export interface CardProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  title?: ReactNode;
  /** Muted text or controls at the right of the heading. */
  meta?: ReactNode;
  /** No padding; rows run edge to edge (tables, lists). */
  flush?: boolean;
  as?: 'section' | 'aside' | 'div';
  headingLevel?: 2 | 3;
}

/** White card with an ink section heading. Labelled by its heading for landmarks. */
export function Card({ title, meta, flush, as: Tag = 'section', headingLevel = 2, className, children, ...rest }: CardProps) {
  const id = useId();
  const H = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <Tag
      aria-labelledby={title ? id : undefined}
      className={['sela-card', flush && 'sela-card--flush', className].filter(Boolean).join(' ')}
      {...rest}
    >
      {(title || meta) && (
        <div className="sela-card__head">
          {title && <H id={id} className="sela-card__title">{title}</H>}
          {meta && <span className="sela-meta">{meta}</span>}
        </div>
      )}
      {children}
    </Tag>
  );
}
