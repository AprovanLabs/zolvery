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
window.addEventListener('popstate', emit);

/** `stay` keeps the scroll position, as when filters change in the address. */
export function navigate(to: string, replace = false, stay = false) {
  history[replace ? 'replaceState' : 'pushState'](null, '', to);
  if (!stay) window.scrollTo(0, 0);
  emit();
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

export function Link({ to, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {
  return (
    <a
      href={to}
      {...rest}
      onClick={(e) => {
        rest.onClick?.(e);
        if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
          return;
        e.preventDefault();
        navigate(to);
      }}
    />
  );
}
