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
/** Most versions one stretch may have. Past it the build fails and names what it depends on. */
const MAX_VERSIONS = 256;
/** Most characters the server may hold in memory for all prerendered pages. */
const MAX_SIZE = 1024 * 1024;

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
  // Longer tokens count for more, so a bare `<ul>` doesn't pull its neighbors out of line.
  const weight = a.map((t) => Math.min(t.length, 200) + 1);
  const len = new Uint32Array((n - lo + 1) * w);
  for (let i = n - 1; i >= lo; i--)
    for (let j = m - 1; j >= lo; j--) {
      const at = (i - lo) * w + (j - lo);
      len[at] = a[i] === b[j] ? len[at + w + 1] + weight[i] : Math.max(len[at + w], len[at + 1]);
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
 * One list of tokens that holds every version in order, so each version is that list with
 * some tokens left out. Sections that sit side by side each get a place of their own.
 */
function outline(versions: string[][]): string[] {
  let all: string[] = [];
  for (const v of [...versions].sort((x, y) => y.length - x.length)) {
    const match = [...kept(all, v), v.length];
    const next: string[] = [];
    let j = 0;
    match.forEach((k, i) => {
      if (k >= 0) {
        for (; j < k; j++) next.push(v[j]);
        j = k + 1;
      }
      if (i < all.length) next.push(all[i]);
    });
    all = next;
  }
  return all;
}

/** One value, by index, for each varying thing. */
type Pick = number[];

const set = (p: Pick, a: number, v: number) => p.map((x, i) => (i === a ? v : x));
const product = (sizes: number[], axes: number[], base: Pick): Pick[] =>
  axes.reduce<Pick[]>(
    (all, a) => all.flatMap((p) => Array.from({ length: sizes[a] }, (_, v) => set(p, a, v))),
    [base],
  );

type Part = number | Stretch;

/** Splits a page into stretches, each varying with only the things that change it. */
function split(
  path: string,
  names: string[],
  render: (r: PageReader) => string,
  piece: (s: string) => number,
  learned: () => boolean,
): Part[] {
  const first: PageReader = { actor: GUEST, signIn: false, privacy: { contact: null } };
  const axes = names.map((n) => Object.entries(varies(n).values));
  const sizes = axes.map((a) => a.length);
  const every = axes.map((_, a) => a);
  const zero = every.map(() => 0);
  const last = sizes.map((s) => s - 1);
  const distinct = new Map<string, string[]>();
  const seen = new Map<string, { p: Pick; tokens: string[] }>();
  const get = (p: Pick) => {
    const k = p.join();
    let got = seen.get(k);
    if (!got) {
      const html = render(p.reduce((r, v, a) => axes[a][v][1](r), first));
      let tokens = distinct.get(html);
      if (!tokens) {
        tokens = html.split(/(?=<(?:h[1-6]|p|li|ul|a|footer)[\s>])/);
        distinct.set(html, tokens);
      }
      got = { p, tokens };
      seen.set(k, got);
    }
    return got.tokens;
  };
  const key = (p: Pick, uses: number[]) => uses.map((a) => axes[a][p[a]][0]).join(',');

  // Pairs of versions that differ in one thing: alone, with all else on, and with one other on.
  const steps: { p: Pick; q: Pick; a: number }[] = [];
  const vary = (p: Pick, a: number) => {
    for (let v = 0; v < sizes[a]; v++) {
      if (v === p[a]) continue;
      const q = set(p, a, v);
      get(q);
      steps.push({ p, q, a });
    }
  };
  get(zero);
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
  if (learned()) return [];

  const extra = new Map<string, Set<number>>();

  for (;;) {
    const all = outline([...distinct.values()]);
    const laid = new Map<string[], Uint8Array>();
    let grew = false;
    const has = (p: Pick) => {
      const t = get(p);
      let row = laid.get(t);
      if (!row) {
        row = new Uint8Array(all.length);
        let found = 0;
        kept(all, t).forEach((k, i) => {
          if (k < 0) return;
          row![i] = 1;
          found++;
        });
        if (found < t.length) grew = true;
        laid.set(t, row);
      }
      return row;
    };
    const rows = [...seen.values()].map(({ p }) => has(p));
    const moved = steps.map((s) => ({ a: s.a, p: has(s.p), q: has(s.q) }));

    // Neighboring tokens that vary with the same things share a stretch.
    const ranges: { from: number; to: number; uses: number[] }[] = [];
    for (let i = 0; i < all.length; i++) {
      if (rows.every((r) => r[i] === rows[0][i])) continue;
      const found = new Set(extra.get(all[i]));
      for (const s of moved) if (s.p[i] !== s.q[i]) found.add(s.a);
      const uses = [...found].sort((x, y) => x - y);
      const prev = ranges.at(-1);
      if (prev && prev.to === i && prev.uses.join() === uses.join()) prev.to = i + 1;
      else ranges.push({ from: i, to: i + 1, uses });
    }

    const filled = ranges.map((r) => {
      const text = (p: Pick) => {
        const row = has(p);
        let s = '';
        for (let i = r.from; i < r.to; i++) if (row[i]) s += all[i];
        return s;
      };
      const count = r.uses.reduce((n, a) => n * sizes[a], 1);
      const versions = new Map<string, string>();
      if (count <= MAX_VERSIONS)
        for (const p of product(sizes, r.uses, zero)) versions.set(key(p, r.uses), text(p));
      return { ...r, text, count, versions };
    });
    // A new version may hold a token the outline lacks, or leave out one all others had.
    if (grew) continue;
    const covered = new Set(
      ranges.flatMap((r) => all.slice(r.from, r.to).map((_, i) => r.from + i)),
    );
    const fresh = [...laid.values()];
    if (all.some((_, i) => !covered.has(i) && fresh.some((r) => r[i] !== rows[0][i]))) continue;

    let again = false;
    for (const { from, to, uses, count, versions, text } of filled) {
      if (count > MAX_VERSIONS) continue;
      for (const { p } of [...seen.values()]) {
        const want = text(p);
        if (versions.get(key(p, uses)) === want) continue;
        const others = every.filter((a) => !uses.includes(a) && p[a] !== 0);
        if (!others.length) throw new Error(`${path} changed between renders`);
        const culprits = others.filter((a) => text(set(p, a, 0)) !== want);
        for (let i = from; i < to; i++) {
          const add = extra.get(all[i]) ?? new Set<number>();
          for (const a of culprits.length ? culprits : others) add.add(a);
          extra.set(all[i], add);
        }
        again = true;
        break;
      }
    }
    if (again || grew) continue;

    const out: Part[] = [];
    let at = 0;
    const fixed = (to: number) => {
      const s = all.slice(at, to).join('');
      if (s) out.push(piece(s));
    };
    for (const { from, to, uses, count, versions } of filled) {
      fixed(from);
      at = to;
      const used = uses.map((a) => names[a]);
      if (count > MAX_VERSIONS) {
        if (learned()) return [];
        throw new Error(
          `A part of ${path} would need ${count} prerendered versions, more than ${MAX_VERSIONS}, because it depends on ${used.join(', ')}. Give each its own element. It starts: ${all[from].slice(0, 80)}`,
        );
      }
      out.push({
        uses: used,
        versions: Object.fromEntries([...versions].map(([k, s]) => [k, piece(s)])),
      });
    }
    fixed(all.length);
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
        path,
        [...all],
        (r) => render(path, { ...r, privacy: watched(r.privacy) }),
        piece,
        () => all.size > count,
      );
    } while (all.size > count);
  }
  const built = { pieces: [...pieces.keys()], pages: out };
  const size = JSON.stringify(built).length;
  if (size > MAX_SIZE)
    throw new Error(`Prerendered pages take ${size} characters, more than ${MAX_SIZE}`);
  return built;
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
