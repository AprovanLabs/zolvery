// Ties the page's navigation and session to a native app around it.
import { useEffect } from 'react';
import { type Session, signInPath } from 'zolvery/platform';
import { type Bridge, bridge } from './bridge';
import { canGoBack, diverting, goBack, navigate, onMove, onStep } from './router';

const here = () => location.pathname + location.search;

/** Pages a chat shows. */
export const inChatPages = (path: string) => /^\/(chat|table|t)\/[^/]+/.test(path);

/**
 * Where a link out of a chat leads: a path to open in the app, or null to go
 * back to choosing a game.
 */
export function outOfChat(to: string): string | null {
  const url = new URL(to, 'https://app.invalid');
  const path = url.pathname;
  if (path === '/' || path === '/tables' || /^\/(play|browse)(\/|$)/.test(path)) return null;
  if (path.startsWith('/api/auth')) return signInPath(url.searchParams.get('next') ?? '/');
  return path + url.search + url.hash;
}

/** A path on this site, or null for anything else. */
export function ownPath(to: unknown, origin: string): string | null {
  if (typeof to !== 'string' || !to.startsWith('/') || to.startsWith('//')) return null;
  try {
    const url = new URL(to, origin);
    if (url.origin !== origin || /^\/api(\/|$)/.test(url.pathname)) return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

/** Connects navigation to the app. `dismiss` closes an open dialog and says whether there was one. */
export function attach(b: Bridge, dismiss: () => boolean) {
  const chat = b.surface === 'chat';
  document.documentElement.dataset.surface = b.surface;
  const dress = () => {
    document.documentElement.dataset.style = b.style();
  };
  dress();
  b.on('style', () => {
    dress();
  });

  const leave = (to: string) => {
    if (!chat || inChatPages(to)) return false;
    const out = outOfChat(to);
    void b.ready.then(() => {
      if (out && b.can('openApp')) void b.call('openApp', { path: out });
      else void b.call('close', {});
    });
    return true;
  };
  diverting(leave);

  // Plain links, such as those that open in a new tab.
  addEventListener('click', (e) => {
    if (e.defaultPrevented) return;
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a || a.hasAttribute('download')) return;
    const url = new URL(a.href, location.href);
    if (url.origin === location.origin) {
      if (chat && leave(url.pathname + url.search + url.hash)) e.preventDefault();
    } else if (url.protocol === 'https:' && b.can('openOutside')) {
      e.preventDefault();
      void b.call('openOutside', { url: url.href });
    }
  });

  b.on('navigate', ({ path }) => {
    const to = ownPath(path, location.origin);
    if (!to) return false;
    if (to !== here()) navigate(to);
    return true;
  });
  b.on('back', () => dismiss() || goBack());

  let told = '';
  let soon: ReturnType<typeof setTimeout> | undefined;
  const tell = () => {
    clearTimeout(soon);
    // After the page has drawn and named itself.
    soon = setTimeout(() => {
      const now = {
        path: here(),
        title: document.title.replace(/( · )?Zolvery$/, ''),
        canGoBack: canGoBack(),
      };
      const key = JSON.stringify(now);
      if (key === told) return;
      told = key;
      void b.call('route', now);
    }, 30);
  };
  onMove(tell);
  onStep(tell);
  new MutationObserver(tell).observe(document.head, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  tell();

  if (chat) {
    void b.ready.then(() => {
      if (b.style() === 'compact') void b.call('expand', {});
    });
    // Typing needs the whole sheet.
    addEventListener('focusin', (e) => {
      if (b.style() === 'compact' && (e.target as Element).matches?.('input, textarea'))
        void b.call('expand', {});
    });
  }
}

/** Keeps the app told who is playing, and reads the session again when it comes back. */
export function useNativeSession({ actor, offline }: Session, refresh: () => Promise<void>) {
  useEffect(
    () =>
      bridge?.on('resume', () => {
        void refresh();
      }),
    [refresh],
  );
  const { id, name } = actor;
  const guest = !!actor.guest;
  useEffect(() => {
    if (bridge && !offline) void bridge.call('sessionChanged', { id, name, guest });
  }, [id, name, guest, offline]);
}
