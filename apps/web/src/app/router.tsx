import { type AnchorHTMLAttributes, type ComponentType, useSyncExternalStore } from 'react';

export type Params = Record<string, string>;

export interface Route {
  /** Such as `/play/:slug`. */
  path: string;
  component: ComponentType<{ params: Params }>;
  /** Routes with the same `keep` share one mounted page as the address moves between them. */
  keep?: string;
}

/** Another address for a page, such as a short link. Returns where it leads, or null. */
export type Alias = (path: string) => string | null;

let aliases: Alias[] = [];
const settle = () => {
  for (const alias of aliases) {
    const to = alias(location.pathname);
    if (to) return history.replaceState(history.state, '', to + location.search + location.hash);
  }
};
/** Moves the address to the page it stands for, now and whenever it changes. */
export function follow(all: Alias[]) {
  aliases = all;
  settle();
}

const listeners = new Set<() => void>();
const emit = () => {
  settle();
  for (const l of listeners) l();
};

/** What a history entry remembers. */
interface Kept {
  /** The page this one was opened from, and how many steps back it is. */
  from?: { to: string; steps: number };
  /** Where this entry was scrolled to when the player left it. */
  y?: number;
}
const kept = (): Kept => history.state ?? {};

let restoring = 0;
/** Scrolls back once the page has loaded enough to reach `y`. */
function restore(y: number) {
  cancelAnimationFrame(restoring);
  const until = performance.now() + 1500;
  const stop = () => cancelAnimationFrame(restoring);
  for (const e of ['wheel', 'touchstart', 'keydown'])
    window.addEventListener(e, stop, { once: true, passive: true });
  const step = () => {
    window.scrollTo(0, y);
    if (Math.abs(window.scrollY - y) > 2 && performance.now() < until)
      restoring = requestAnimationFrame(step);
  };
  restoring = requestAnimationFrame(step);
}

let returning = false;
window.addEventListener('popstate', () => {
  emit();
  const { y } = kept();
  if (returning && y) restore(y);
  returning = false;
});

const pathOf = (to: string) => to.split(/[?#]/)[0];

/** `stay` keeps the scroll position, as when filters change in the address. */
export function navigate(to: string, replace = false, stay = false) {
  cancelAnimationFrame(restoring);
  const { from } = kept();
  if (replace) history.replaceState(from ? { from } : null, '', to);
  else {
    const here = location.pathname + location.search;
    const same = pathOf(to) === location.pathname;
    const next = same ? from && { ...from, steps: from.steps + 1 } : { to: here, steps: 1 };
    history.replaceState({ ...(from ? { from } : {}), y: window.scrollY }, '');
    history.pushState(next ? { from: next } : null, '', to);
  }
  if (!stay) window.scrollTo(0, 0);
  emit();
}

/** Where the back arrow leads. `steps` returns through history, to the same scroll position. */
export interface Back {
  to: string;
  label: string;
  steps?: number;
}

/**
 * The way back to the page this one was opened from, when `label` names it.
 * Otherwise `fallback`.
 */
export function wayBack(fallback: Back, label: (path: string) => string | null): Back {
  const { from } = kept();
  const name = from && label(pathOf(from.to));
  return from && name ? { to: from.to, label: name, steps: from.steps } : fallback;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const usePath = () => useSyncExternalStore(subscribe, () => location.pathname);
/** The query of the address, such as `?mode=daily`. */
export const useSearch = () => useSyncExternalStore(subscribe, () => location.search);

export function match(pattern: string, path: string): Params | null {
  const want = pattern.split('/').filter(Boolean);
  const got = path.split('/').filter(Boolean);
  if (want.length !== got.length) return null;
  const params: Params = {};
  for (let i = 0; i < want.length; i++) {
    if (want[i].startsWith(':')) {
      try {
        params[want[i].slice(1)] = decodeURIComponent(got[i]);
      } catch {
        return null;
      }
    } else if (want[i] !== got[i]) return null;
  }
  return params;
}

export function Link({
  to,
  steps,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string; steps?: number }) {
  return (
    <a
      href={to}
      {...rest}
      onClick={(e) => {
        rest.onClick?.(e);
        if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
          return;
        e.preventDefault();
        if (steps) {
          returning = true;
          history.go(-steps);
        } else navigate(to);
      }}
    />
  );
}
