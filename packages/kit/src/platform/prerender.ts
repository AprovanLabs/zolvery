// Pages rendered at build time, so readers that run no scripts find their text.
import { SIGN_IN_PROVIDERS, type SignInProvider } from './accounts';
import { ANALYTICS_CONSENTS } from './analytics';
import { billingOn } from './billing';
import { type Actor, GUEST } from './can';
import type { PrivacyContact } from './privacy';
import { VOICE_READERS } from './voice';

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

/**
 * Every value of each other field of `PrivacyContact` that isn't on or off.
 * `prerender.test.ts` fails when a field or value is missing here.
 */
const PRIVACY_CHOICES: Record<string, readonly (string | number)[]> = {
  voice: Object.keys(VOICE_READERS),
  analytics: ANALYTICS_CONSENTS,
};

const ABSENT = '-';
const factOf = (r: PageReader, name: string) =>
  (r.privacy as unknown as Record<string, unknown>)[name];
const told =
  (name: string, value: unknown) =>
  (r: PageReader): PageReader => ({ ...r, privacy: { ...r.privacy, [name]: value } });

/** Any other field of `PrivacyContact` is a fact that is either told or left out. */
const varies = (name: string): Varies =>
  Object.hasOwn(VARIES, name)
    ? VARIES[name]
    : {
        of: (r) => {
          const v = factOf(r, name);
          return v === undefined || v === null || v === false ? ABSENT : `=${String(v)}`;
        },
        values: {
          [ABSENT]: (r) => r,
          ...Object.fromEntries(
            (Object.hasOwn(PRIVACY_CHOICES, name) ? PRIVACY_CHOICES[name] : [true]).map((v) => [
              `=${v}`,
              told(name, v),
            ]),
          ),
        },
      };

/** The key under which pages load `GET /api/privacy`. */
const PRIVACY_LOAD = 'privacy';
/** What a prerendered page is given in place of loading, by the key of each load. */
export const prerenderLoads = (r: PageReader) => ({ [PRIVACY_LOAD]: r.privacy });

/** A stretch of a page that depends on some of the varying things. */
interface Stretch {
  uses: string[];
  versions: Record<string, number>;
}

export interface PrerenderedPages {
  /** Pieces of markup that versions of a page share. */
  pieces: string[];
  /** Each path's page, as pieces that never change and stretches that do. */
  pages: Record<string, (number | Stretch)[]>;
}

const keyOf = (r: PageReader, uses: string[]) => uses.map((n) => varies(n).of(r)).join(',');
const IGNORED = new Set(['toJSON', 'then', 'constructor']);
/** How many mixed combinations check that the stretches fit together. */
const SAMPLES = 200;

/** For each token of `a`, the index of the token of `b` it stays as, or -1. */
function kept(a: string[], b: string[]): number[] {
  const out = a.map(() => -1);
  let lo = 0;
  while (lo < a.length && lo < b.length && a[lo] === b[lo]) {
    out[lo] = lo;
    lo++;
  }
  let n = a.length;
  let m = b.length;
  while (n > lo && m > lo && a[n - 1] === b[m - 1]) out[--n] = --m;
  const w = m - lo + 1;
  const len = new Uint32Array((n - lo + 1) * w);
  for (let i = n - 1; i >= lo; i--)
    for (let j = m - 1; j >= lo; j--) {
      const at = (i - lo) * w + (j - lo);
      len[at] = a[i] === b[j] ? len[at + w + 1] + 1 : Math.max(len[at + w], len[at + 1]);
    }
  for (let i = lo, j = lo; i < n && j < m; ) {
    const at = (i - lo) * w + (j - lo);
    if (a[i] === b[j]) out[i++] = j++;
    else if (len[at + w] >= len[at + 1]) i++;
    else j++;
  }
  return out;
}

/**
 * Lays a version over the first one. Odd cells hold the first version's tokens and even
 * cells the gaps between them. A change fills the first cell it covers.
 */
function align(a: string[], b: string[]) {
  const cells: string[] = Array(2 * a.length + 1).fill('');
  const changes: [number, number][] = [];
  const match = [...kept(a, b), b.length];
  let i = 0;
  let j = 0;
  match.forEach((k, at) => {
    if (k < 0) return;
    if (at > i || k > j) {
      changes.push([2 * i, 2 * at]);
      cells[2 * i] = b.slice(j, k).join('');
    }
    if (at < a.length) cells[2 * at + 1] = a[at];
    i = at + 1;
    j = k + 1;
  });
  return { cells, changes };
}

/** One value, by index, for each varying thing. */
type Pick = number[];
interface Range {
  from: number;
  to: number;
  uses: Set<number>;
}

const product = (sizes: number[], axes: number[], base: Pick): Pick[] =>
  axes.reduce<Pick[]>(
    (all, a) =>
      all.flatMap((p) =>
        Array.from({ length: sizes[a] }, (_, v) => p.map((x, i) => (i === a ? v : x))),
      ),
    [base],
  );

/** Splits a page into stretches, each varying with only the things that change it. */
function split(names: string[], render: (r: PageReader) => string, piece: (s: string) => number) {
  const first: PageReader = { actor: GUEST, signIn: false, privacy: { contact: null } };
  const axes = names.map((n) => Object.entries(varies(n).values));
  const sizes = axes.map((a) => a.length);
  const every = axes.map((_, a) => a);
  const zero = every.map(() => 0);
  const last = sizes.map((s) => s - 1);
  const set = (p: Pick, a: number, v: number) => p.map((x, i) => (i === a ? v : x));
  const tokens = (p: Pick) =>
    render(p.reduce((r, v, a) => axes[a][v][1](r), first)).split(
      /(?=<(?:h[1-6]|p|li|ul|a|footer)[\s>])/,
    );
  const base = tokens(zero);
  const seen = new Map<string, ReturnType<typeof align> & { p: Pick }>();
  const get = (p: Pick) => {
    const k = p.join();
    let got = seen.get(k);
    if (!got) {
      got = { p, ...align(base, tokens(p)) };
      seen.set(k, got);
    }
    return got;
  };
  get(zero);

  // Pairs of versions that differ in one thing: alone, with all else on, and with one other on.
  const steps: [Pick, Pick, number][] = [];
  const vary = (p: Pick, a: number) => {
    for (let v = 0; v < sizes[a]; v++) {
      if (v === p[a]) continue;
      const q = set(p, a, v);
      get(q);
      steps.push([p, q, a]);
    }
  };
  get(last);
  for (const a of every) {
    vary(zero, a);
    vary(last, a);
    for (let v = 1; v < sizes[a]; v++) for (const b of every) if (b !== a) vary(set(zero, a, v), b);
  }
  let seed = 1;
  for (let n = 0; n < SAMPLES; n++)
    get(
      sizes.map((s) => {
        seed = (seed * 48271) % 2147483647;
        return seed % s;
      }),
    );

  const text = (p: Pick, r: Range) =>
    get(p)
      .cells.slice(r.from, r.to + 1)
      .join('');
  const key = (p: Pick, uses: number[]) => uses.map((a) => axes[a][p[a]][0]).join(',');
  const extra = new Map<number, Set<number>>();

  for (;;) {
    const ranges: Range[] = [];
    const changes = [...seen.values()].flatMap((s) => s.changes).sort((x, y) => x[0] - y[0]);
    for (const [from, to] of changes) {
      const prev = ranges.at(-1);
      if (prev && from <= prev.to) prev.to = Math.max(prev.to, to);
      else ranges.push({ from, to, uses: new Set() });
    }
    let again = false;
    const filled = ranges.map((r) => {
      for (let c = r.from; c <= r.to; c++) for (const a of extra.get(c) ?? []) r.uses.add(a);
      for (const [p, q, a] of steps) if (!r.uses.has(a) && text(p, r) !== text(q, r)) r.uses.add(a);
      const uses = [...r.uses].sort((x, y) => x - y);
      const versions = new Map<string, string>();
      for (const p of product(sizes, uses, zero)) versions.set(key(p, uses), text(p, r));
      return { r, uses, versions };
    });
    // A new version may join two ranges.
    for (const s of seen.values())
      for (const [from, to] of s.changes)
        if (!ranges.some((r) => r.from <= from && to <= r.to)) again = true;
    if (again) continue;
    for (const { r, uses, versions } of filled)
      for (const { p } of [...seen.values()]) {
        if (versions.get(key(p, uses)) === text(p, r)) continue;
        const others = every.filter((a) => !r.uses.has(a) && p[a] !== 0);
        if (!others.length) throw new Error('A prerendered page changed between renders');
        const culprits = others.filter((a) => text(set(p, a, 0), r) !== text(p, r));
        const add = extra.get(r.from) ?? new Set<number>();
        for (const a of culprits.length ? culprits : others) add.add(a);
        extra.set(r.from, add);
        again = true;
        break;
      }
    if (again) continue;

    const out: (number | Stretch)[] = [];
    const cells = get(zero).cells;
    let at = 0;
    const fixed = (to: number) => {
      const s = cells.slice(at, to).join('');
      if (s) out.push(piece(s));
    };
    for (const { r, uses, versions } of filled) {
      fixed(r.from);
      out.push({
        uses: uses.map((a) => names[a]),
        versions: Object.fromEntries([...versions].map(([k, s]) => [k, piece(s)])),
      });
      at = r.to + 1;
    }
    fixed(cells.length);
    return out;
  }
}

/** Renders every page for the kinds of reader it tells apart and keeps what differs. */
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
    const all = new Set([...Object.keys(VARIES), ...Object.keys(PRIVACY_CHOICES)]);
    // Learns which other facts the page looks at.
    const watched = (privacy: PrivacyContact) =>
      new Proxy(privacy, {
        get(t, k, self) {
          if (typeof k === 'string' && !(k in Object.prototype) && !IGNORED.has(k)) all.add(k);
          return Reflect.get(t, k, self);
        },
      });
    let count: number;
    do {
      count = all.size;
      out[path] = split(
        [...all],
        (r) => render(path, { ...r, privacy: watched(r.privacy) }),
        piece,
      );
    } while (all.size > count);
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
  if (!page) return null;
  let html = '';
  for (const part of page) {
    const i = typeof part === 'number' ? part : part.versions[keyOf(reader, part.uses)];
    if (i === undefined) return null;
    html += built.pieces[i];
  }
  const c = reader.privacy.contact;
  if (!c) return html;
  return html.replace(new RegExp(`${CONTACT_HREF}|${CONTACT_LABEL}`, 'g'), (m) =>
    escapeHtml(m === CONTACT_HREF ? c.href : c.label),
  );
}
