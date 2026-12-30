import { TIGER } from './board';

const FUR = '#ff9a62';
const INK = 'var(--z-ink)';
const PAPER = 'var(--z-paper)';

/** A tiger's or a goat's face. */
export function Animal({ kind }: { kind: number }) {
  if (kind === TIGER)
    return (
      <svg className="bc-animal" viewBox="0 0 48 48" data-piece="tiger" aria-hidden="true">
        <path fill={FUR} d="M11 5a6.5 6.5 0 1 0 .01 0zM37 5a6.5 6.5 0 1 0 .01 0z" />
        <path fill={INK} d="M11 9.5a2 2 0 1 0 .01 0zM37 9.5a2 2 0 1 0 .01 0z" />
        <path fill={FUR} d="M24 8c11 0 19 7 19 17 0 11-8 18-19 18S5 36 5 25c0-10 8-17 19-17z" />
        <path fill={PAPER} d="M24 27c4-3 11-1 11 5 0 5-5 8-11 8s-11-3-11-8c0-6 7-8 11-5z" />
        <path d="M24 9v7M18 10l1.5 5M30 10l-1.5 5M6 23l5 1.5M6.5 30l4.5-1M42 23l-5 1.5M41.5 30L37 29" />
        <path
          fill={INK}
          d="M16.5 20a2.4 2.4 0 1 0 .01 0zM31.5 20a2.4 2.4 0 1 0 .01 0zM21 29.5h6l-3 3z"
        />
        <path d="M24 32.5c0 3-2.5 4-4.5 2.5M24 32.5c0 3 2.5 4 4.5 2.5" />
      </svg>
    );
  return (
    <svg className="bc-animal" viewBox="0 0 48 48" data-piece="goat" aria-hidden="true">
      <path
        fill="var(--z-gold)"
        d="M17 15c-1-6-4-10-9-11 2 4 3 8 4 13zM31 15c1-6 4-10 9-11-2 4-3 8-4 13z"
      />
      <path fill={PAPER} d="M15 19c-5-1-9 1-11 5 4 2 8 1 11-1zM33 19c5-1 9 1 11 5-4 2-8 1-11-1z" />
      <path fill={PAPER} d="M20 36l4 9 4-9z" />
      <path
        fill={PAPER}
        d="M24 11c7 0 10 5 10 11 0 5-2 9-3 13-1 4-4 5-7 5s-6-1-7-5c-1-4-3-8-3-13 0-6 3-11 10-11z"
      />
      <path fill={INK} d="M19.5 21a2 2 0 1 0 .01 0zM28.5 21a2 2 0 1 0 .01 0z" />
      <path d="M21.5 33.5c1.5 1.5 3.5 1.5 5 0" />
    </svg>
  );
}
