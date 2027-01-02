// Showing pushed notifications in browsers that leave that to the worker.
import { APP_ICONS, markAlert, type PushMessage } from 'zolvery/platform';

export interface Shown {
  title: string;
  /** A path on this site. */
  path: string;
  /** Turns waiting, when the message says. */
  count: number | null;
  options: {
    body: string;
    tag?: string;
    renotify?: boolean;
    icon: string;
    badge: string;
    image?: string;
    data: { path: string; web?: true };
  };
}

/** The path of an address on this site. Only the path counts, so nothing leads elsewhere. */
export function pathOf(raw: unknown, origin: string): string {
  if (typeof raw !== 'string' || !raw) return '/';
  try {
    const u = new URL(raw, origin);
    return u.pathname.startsWith('//') ? '/' : u.pathname + u.search;
  } catch {
    return '/';
  }
}

/** `path` with the mark that tells a new window a notification opened it, or without it. */
export function alertPath(path: string, on = true): string {
  const u = markAlert(new URL(path, 'https://site.invalid'), on);
  return u.pathname + u.search;
}

/** What to show for a message. Every push must show something. */
export function shown(raw: unknown, origin: string): Shown {
  const m = (raw ?? {}) as Partial<PushMessage>;
  const n = (m.notification ?? {}) as Partial<PushMessage['notification']>;
  const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
  const path = alertPath(pathOf(n.navigate, origin), false);
  const count = m.app_badge ?? n.app_badge;
  const tag = text(n.tag);
  const image = text(n.image);
  return {
    title: text(n.title) ?? 'Zolvery',
    path,
    count: Number.isInteger(count) && count! >= 0 ? count! : null,
    options: {
      body: text(n.body) ?? 'Something happened at one of your tables.',
      ...(tag ? { tag, renotify: true } : {}),
      icon: APP_ICONS.small,
      badge: APP_ICONS.badge,
      ...(image ? { image: pathOf(image, origin) } : {}),
      data: m.web_only === true ? { path, web: true } : { path },
    },
  };
}

/** An open window to bring forward: one on that page, or one on the home page. */
export function windowFor<C extends { url: string }>(all: readonly C[], path: string) {
  const at = (page: string) => all.find((c) => new URL(c.url).pathname === page);
  const same = at(path.split('?')[0]);
  return same ? { client: same, move: false } : { client: at('/'), move: true };
}
