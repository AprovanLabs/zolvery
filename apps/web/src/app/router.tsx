import {
  type AnchorHTMLAttributes,
  type ComponentType,
  useEffect,
  useRef,
  useSyncExternalStore,
} from 'react';
import { untilTouched } from './scroll';
import type { WebOnly } from './shell';

export type Params = Record<string, string>;

export interface Route {
  /** Such as `/play/:slug`. */
  path: string;
  component: ComponentType<{ params: Params }>;
  /** Routes with the same `keep` share one mounted page as the address moves between them. */
  keep?: string;
  /** The API path the page reads first, asked for alongside the session when the app opens here. */
  reads?: (params: Params) => string;
  /**
   * What the server puts in this page's HTML for readers that run no scripts, such as
   * crawlers. The build renders it for a signed-out reader, and browsers never show it.
   */
  prerender?: ComponentType;
  /** A page phone apps leave out, or keep only for moderators. */
  webOnly?: WebOnly;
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
  /** Other places on the page, such as how far a carousel was turned. */
  places?: Record<string, number>;
  /** How many entries lie between this one and the first page opened here. */
  depth?: number;
}
const kept = (): Kept => history.state ?? {};

// Written to history only on leaving, since browsers limit how often it may change.
let places: Record<string, number> = {};

/** Remembers a place on this page for when the player comes back to it. */
export function keepPlace(key: string, at: number) {
  places = { ...places, [key]: at };
}
export const placeKept = (key: string): number | undefined => places[key] ?? kept().places?.[key];

let letGo = () => {};
/** Scrolls back once the page has loaded enough to reach `y`. */
function restore(y: number) {
  letGo();
  let frame = 0;
  letGo = untilTouched(() => cancelAnimationFrame(frame), 1500);
  const step = () => {
    window.scrollTo(0, y);
    if (Math.abs(window.scrollY - y) > 2) frame = requestAnimationFrame(step);
    else letGo();
  };
  frame = requestAnimationFrame(step);
}

let returning = false;
/** What follows once history has unwound to its first entry. */
let unwound: (() => void) | null = null;
window.addEventListener('popstate', () => {
  places = {};
  if (unwound) {
    const then = unwound;
    unwound = null;
    returning = false;
    return then();
  }
  emit();
  const { y } = kept();
  if (returning && y) restore(y);
  returning = false;
});

const pathOf = (to: string) => to.split(/[?#]/)[0];

let divert: (to: string) => boolean = () => false;
/** Lets `fn` take over going somewhere. True means it did. */
export function diverting(fn: (to: string) => boolean) {
  divert = fn;
}

let base: string | null = null;

/**
 * Makes `home` the first entry of history for good. Going there returns to it,
 * and a page opened anywhere else gets it as the way back.
 */
export function rooted(home: string) {
  base = home;
  const here = location.pathname + location.search + location.hash;
  if (kept().depth || here === home) return;
  history.replaceState({ y: 0 }, '', home);
  history.pushState({ from: { to: home, steps: 1 }, depth: 1 }, '', here);
}

/**
 * Returns to the root and opens `to` one step above it. With `top`, the root
 * forgets where it was scrolled.
 */
export function restart(to: string, top = false, then?: () => void) {
  const home = base ?? '/';
  const finish = () => {
    letGo();
    if (location.pathname + location.search !== home) {
      places = {};
      history.replaceState(null, '', home);
    }
    if (top || to !== home) window.scrollTo(0, 0);
    if (to === home) emit();
    else navigate(to, false, false, true);
    then?.();
  };
  const { depth } = kept();
  if (!depth) return finish();
  const busy = !!unwound;
  unwound = () => {
    const { y } = kept();
    finish();
    if (!top && to === home && y) restore(y);
  };
  if (!busy) history.go(-depth);
}

/**
 * `stay` keeps the scroll position, as when filters change in the address.
 * `deeper` remembers this address as the way back even when only the query changes.
 */
export function navigate(to: string, replace = false, stay = false, deeper = false) {
  if (divert(to)) return;
  if (to === base) return restart(to);
  letGo();
  const { from, places: before, depth } = kept();
  const left = { ...before, ...places };
  places = {};
  // The root keeps its own entry under whatever opens from it.
  if (base && !depth) replace = false;
  const deep = depth ? { depth } : {};
  if (replace)
    history.replaceState(from || depth ? { ...(from ? { from } : {}), ...deep } : null, '', to);
  else {
    const here = location.pathname + location.search;
    const same = !deeper && pathOf(to) === location.pathname && !(base && !depth);
    const next = same ? from && { ...from, steps: from.steps + 1 } : { to: here, steps: 1 };
    history.replaceState(
      {
        ...(from ? { from } : {}),
        ...deep,
        y: window.scrollY,
        ...(Object.keys(left).length ? { places: left } : {}),
      },
      '',
    );
    history.pushState({ ...(next ? { from: next } : {}), depth: (depth ?? 0) + 1 }, '', to);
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

/** Hears every change of address. */
export const onMove = subscribe;

/** A step back inside the page, such as from a match to its setup. */
let inner: { current: () => void } | null = null;
const stepWatchers = new Set<() => void>();
const stepped = () => {
  for (const l of stepWatchers) l();
};
export function onStep(l: () => void) {
  stepWatchers.add(l);
  return () => void stepWatchers.delete(l);
}

/** Offers `go` as the way back within this page while it is given and no history lies behind it. */
export function useStepBack(go: (() => void) | null) {
  const ref = useRef(go ?? (() => {}));
  if (go) ref.current = go;
  const on = !!go;
  useEffect(() => {
    if (!on) return;
    inner = ref;
    stepped();
    return () => {
      if (inner === ref) inner = null;
      stepped();
    };
  }, [on]);
}

/**
 * Goes to `to` in place of this page. When this page was opened from one that
 * `from` accepts, steps back there first, so that choosing leaves no extra step.
 */
export function returnTo(to: string, from: (path: string) => boolean) {
  const came = kept().from;
  if (!came || !from(pathOf(came.to))) return navigate(to, true);
  addEventListener('popstate', () => navigate(to, true), { once: true });
  history.go(-came.steps);
}

/** Whether there is somewhere to go back to since the first page opened here. */
export const canGoBack = () => !!inner || !!kept().depth;

/** Goes back one step. False when there is nowhere to go. */
export function goBack() {
  if (inner && !kept().depth) {
    inner.current();
    return true;
  }
  if (!kept().depth) return false;
  returning = true;
  history.go(-1);
  return true;
}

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
  deeper,
  away,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & {
  to: string;
  steps?: number;
  deeper?: boolean;
  /** Loads `to` afresh, so that an app showing this page can catch it. */
  away?: boolean;
}) {
  if (away) return <a href={to} {...rest} />;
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
        } else navigate(to, false, false, deeper);
      }}
    />
  );
}
