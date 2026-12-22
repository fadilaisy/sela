import type { ReactNode } from 'react';
import { Component, createRef } from 'react';
import { DUR, motionAllowed } from '../motion.ts';

export interface CrossFadeProps {
  /** What is shown. A new key fades the old content out and the new one in, in the same place. */
  k: string;
  children: ReactNode;
  className?: string;
}

/**
 * Swaps one state for another (a waiting card for the offer when it arrives, the
 * publish form for "Offer sent"). Just before React replaces the old content, a
 * copy of its DOM is kept on top, inert and hidden from assistive technology, and
 * fades out while the new content fades and grows in underneath. A copy, because
 * the old state can't be rendered again once the data has moved on. Instant
 * without motion.
 */
export class CrossFade extends Component<CrossFadeProps> {
  private box = createRef<HTMLDivElement>();

  getSnapshotBeforeUpdate(prev: CrossFadeProps): HTMLElement | null {
    if (prev.k === this.props.k || !motionAllowed()) return null;
    const live = this.box.current?.querySelector<HTMLElement>(':scope > .sela-swap__live');
    return live ? (live.cloneNode(true) as HTMLElement) : null;
  }

  componentDidUpdate(_prev: CrossFadeProps, _state: unknown, ghost: HTMLElement | null) {
    const box = this.box.current;
    if (!ghost || !box) return;
    box.querySelectorAll(':scope > .sela-swap__out').forEach((n) => n.remove());
    ghost.className = 'sela-swap__out';
    ghost.setAttribute('aria-hidden', 'true');
    ghost.setAttribute('inert', '');
    ghost.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    box.appendChild(ghost);
    const remove = () => ghost.remove();
    ghost.addEventListener('animationend', (e) => e.target === ghost && remove());
    setTimeout(remove, DUR + 100);
    box.querySelector(':scope > .sela-swap__live')?.classList.add('sela-swap__in');
  }

  render() {
    return (
      <div ref={this.box} className={['sela-swap', this.props.className].filter(Boolean).join(' ')}>
        <div key={this.props.k} className="sela-swap__live">{this.props.children}</div>
      </div>
    );
  }
}
