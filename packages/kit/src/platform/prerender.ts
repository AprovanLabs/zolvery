// Pages rendered at build time, so readers that run no scripts find their text.
import { SIGN_IN_PROVIDERS, type SignInProvider } from './accounts';
import { billingOn } from './billing';
import { type Actor, GUEST } from './can';
import type { PrivacyContact } from './privacy';

/** Where the build leaves prerendered pages, beside the server. */
export const PRERENDERED_FILE = 'prerendered.json';

/** What a server tells a signed-out reader, as far as prerendered pages depend on it. */
export interface PageReader {
  actor: Actor;
  signIn?: boolean;
  providers?: readonly SignInProvider[];
  privacy: PrivacyContact;
}

/** Stand in for the contact until the server fills it in. */
export const CONTACT_HREF = 'https://contact-href.invalid/';
export const CONTACT_LABEL = 'contact-label-placeholder';

type Choice = Record<string, (r: PageReader) => PageReader>;

const contact =
  (email: boolean) =>
  (r: PageReader): PageReader => ({
    ...r,
    privacy: { ...r.privacy, contact: { href: CONTACT_HREF, label: CONTACT_LABEL, email } },
  });
const offered =
  (providers: SignInProvider[]) =>
  (r: PageReader): PageReader => ({
    ...r,
    signIn: true,
    providers,
  });
const disclosed = (r: PageReader): PageReader => ({ ...r, privacy: { ...r.privacy, plans: true } });

const KNOWN = Object.keys(SIGN_IN_PROVIDERS) as SignInProvider[];
const subsets = Array.from({ length: 2 ** KNOWN.length }, (_, n) =>
  KNOWN.filter((_, i) => n & (1 << i)),
);
const subset = (list: readonly SignInProvider[]) =>
  KNOWN.filter((p) => list.includes(p)).join('+') || 'email';

/** One thing that varies between servers: how to read it and every value it takes. */
interface Varies {
  of: (r: PageReader) => string;
  values: Choice;
}

const VARIES: Record<string, Varies> = {
  signIn: {
    of: (r) => (r.signIn ? subset(r.providers ?? []) : 'off'),
    values: {
      off: (r) => r,
      ...Object.fromEntries(subsets.map((s) => [subset(s), offered(s)])),
    },
  },
  plans: {
    of: (r) => (billingOn(r.actor) ? 'on' : r.privacy.plans ? 'told' : 'off'),
    values: {
      off: (r) => r,
      told: disclosed,
      on: (r) => disclosed({ ...r, actor: { ...r.actor, plan: 'free' } }),
    },
  },
  contact: {
    of: ({ privacy: { contact: c } }) => (!c ? 'none' : c.email ? 'email' : 'link'),
    values: { none: (r) => r, email: contact(true), link: contact(false) },
  },
};

/** Any other field of `PrivacyContact` is a fact that is either told or left out. */
const varies = (name: string): Varies =>
  Object.hasOwn(VARIES, name)
    ? VARIES[name]
    : {
        of: (r) => ((r.privacy as unknown as Record<string, unknown>)[name] ? '1' : '0'),
        values: {
          0: (r) => r,
          1: (r) => ({ ...r, privacy: { ...r.privacy, [name]: true } }),
        },
      };

/** The key under which pages load `GET /api/privacy`. */
const PRIVACY_LOAD = 'privacy';
/** What a prerendered page is given in place of loading, by the key of each load. */
export const prerenderLoads = (r: PageReader) => ({ [PRIVACY_LOAD]: r.privacy });

export interface PrerenderedPages {
  /** Pieces of markup that versions of a page share. */
  pieces: string[];
  /** For each path, which of the varying things matter and the pieces of each version. */
  pages: Record<string, { uses: string[]; versions: Record<string, number[]> }>;
}

const keyOf = (r: PageReader, uses: string[]) => uses.map((n) => varies(n).of(r)).join(',');
const IGNORED = new Set(['toJSON', 'then', 'constructor']);

/** Renders every page for every kind of reader and keeps what differs. */
export function prerenderPages(
  paths: string[],
  render: (path: string, reader: PageReader) => string,
): PrerenderedPages {
  const pieces = new Map<string, number>();
  const piece = (s: string) => {
    if (!pieces.has(s)) pieces.set(s, pieces.size);
    return pieces.get(s)!;
  };
  const out: PrerenderedPages['pages'] = {};
  for (const path of paths) {
    const all = new Set(Object.keys(VARIES));
    // Learns which other facts the page looks at.
    const watched = (privacy: PrivacyContact) =>
      new Proxy(privacy, {
        get(t, k, self) {
          if (typeof k === 'string' && !(k in Object.prototype) && !IGNORED.has(k)) all.add(k);
          return Reflect.get(t, k, self);
        },
      });
    let made: { r: PageReader; html: string }[];
    let names: string[];
    do {
      names = [...all];
      let readers: PageReader[] = [{ actor: GUEST, signIn: false, privacy: { contact: null } }];
      for (const n of names)
        readers = readers.flatMap((r) => Object.values(varies(n).values).map((f) => f(r)));
      made = readers.map((r) => ({ r, html: render(path, { ...r, privacy: watched(r.privacy) }) }));
    } while (all.size > names.length);
    const uses = names.filter((n) => {
      const rest = names.filter((m) => m !== n);
      const seen = new Map<string, string>();
      return made.some(({ r, html }) => {
        const k = keyOf(r, rest);
        if (!seen.has(k)) seen.set(k, html);
        return seen.get(k) !== html;
      });
    });
    const versions: Record<string, number[]> = {};
    for (const { r, html } of made)
      versions[keyOf(r, uses)] ??= html.split(/(?=<(?:h[1-6]|p|li|ul|a|footer)[\s>])/).map(piece);
    out[path] = { uses, versions };
  }
  return { pieces: [...pieces.keys()], pages: out };
}

/** The markup of a prerendered page for this reader, or null when there is none. */
export function prerenderedPage(
  built: PrerenderedPages,
  path: string,
  reader: PageReader,
  escapeHtml: (s: string) => string,
): string | null {
  const page = Object.hasOwn(built.pages, path) ? built.pages[path] : undefined;
  const version = page?.versions[keyOf(reader, page.uses)];
  if (!version) return null;
  const html = version.map((i) => built.pieces[i]).join('');
  const c = reader.privacy.contact;
  if (!c) return html;
  return html.replace(new RegExp(`${CONTACT_HREF}|${CONTACT_LABEL}`, 'g'), (m) =>
    escapeHtml(m === CONTACT_HREF ? c.href : c.label),
  );
}
