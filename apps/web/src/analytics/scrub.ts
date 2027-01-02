// What may leave the browser. Addresses keep only what names a public page.
import { EVENT_PROPS } from './events';

const DECLARED = new Set(EVENT_PROPS);

/**
 * Every page, and whether visits to it may be recorded. `:slug` and `:topic`
 * keep their value when it is public. Any other parameter is sent as written here.
 */
export const PAGES: Record<string, 'record' | 'count'> = {
  '/': 'record',
  '/browse': 'record',
  '/browse/:topic': 'record',
  '/games': 'record',
  '/play/:slug': 'record',
  '/terms': 'record',
  '/support': 'record',
  '/plans/terms': 'record',
  '/privacy': 'count',
  '/plans': 'count',
  '/plans/test/:id': 'count',
  '/signin': 'count',
  '/signin/dev': 'count',
  '/welcome': 'count',
  '/account': 'count',
  '/account/makers': 'count',
  '/players/:id': 'count',
  '/invite/:token': 'count',
  '/join/:token': 'count',
  '/make': 'count',
  '/make/:id': 'count',
  '/e/:link': 'count',
  '/table/:id': 'count',
  '/tables': 'count',
  '/find-players': 'count',
  '/friends': 'count',
  '/friends/add/:id': 'count',
  '/friends/invite/:id': 'count',
  '/boards/:slug': 'count',
  '/boards/:slug/content': 'count',
  '/archive/:slug': 'count',
  '/moderation': 'count',
  '/moderation/:area': 'count',
  '/moderation/puzzles/:slug': 'count',
  '/review/submit/:id': 'count',
  '/review/:id': 'count',
  '/offline': 'count',
};

/** Pages left out altogether. */
export const UNSEEN = /^\/(widget|chat|embed)(\/|$)/;

const OTHER = '/other';
const parts = (path: string) => path.split('/').filter(Boolean);
const ROUTES = Object.keys(PAGES)
  .sort((a, b) => a.split(':').length - b.split(':').length)
  .map((route) => ({ route, parts: parts(route) }));

export interface Known {
  origin: string;
  /** Whether a game is in the public catalog. */
  game(slug: string): boolean;
  topic(id: string): boolean;
  /** What describes a public game. */
  traits?(slug: string): Record<string, unknown> | undefined;
}

export interface Seen {
  route: string;
  /** The path as it may be sent. */
  path: string;
  /** The slug in the address, public or not. */
  slug?: string;
  record: boolean;
}

export function pageOf(pathname: string, known: Known): Seen {
  const got = parts(pathname);
  for (const r of ROUTES) {
    if (r.parts.length !== got.length) continue;
    if (!r.parts.every((p, i) => p.startsWith(':') || p === got[i])) continue;
    let slug: string | undefined;
    let whole = true;
    const path = r.parts.map((p, i) => {
      if (p === ':slug') slug = got[i];
      if (p === ':slug' && known.game(got[i])) return got[i];
      if (p === ':topic' && known.topic(got[i])) return got[i];
      if (p.startsWith(':')) whole = false;
      return p;
    });
    return {
      route: r.route,
      path: `/${path.join('/')}`,
      ...(slug ? { slug } : {}),
      record: whole && PAGES[r.route] === 'record',
    };
  }
  return { route: OTHER, path: OTHER, record: false };
}

const CAMPAIGN = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
const campaignValue = (v: unknown): v is string =>
  typeof v === 'string' && /^[\w .+-]{1,64}$/.test(v);

/** Files of the app and public games, whose addresses hold nothing private. */
const FILE =
  /^\/(assets\/[\w.-]+|g\/[0-9a-f]{32}\/(icon(\/[0-9a-f]+)?|rules\.js)|f\/[0-9a-f]{32})$/;

/** An address fit to send. Other sites keep only their host. */
export function cleanUrl(raw: string, known: Known): string {
  let u: URL;
  try {
    u = new URL(raw, known.origin);
  } catch {
    return '';
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
  if (u.origin !== known.origin) return u.origin;
  if (FILE.test(u.pathname)) return u.origin + u.pathname;
  const kept = new URLSearchParams();
  for (const k of CAMPAIGN) {
    const v = u.searchParams.get(k);
    if (campaignValue(v)) kept.set(k, v);
  }
  const q = kept.toString();
  return `${u.origin}${pageOf(u.pathname, known).path}${q ? `?${q}` : ''}`;
}

const cleanPath = (raw: string, known: Known) => pageOf(raw.split(/[?#]/)[0], known).path;

/** Free text, such as an error message, without addresses, emails, quoted values, or long ids. */
export function cleanText(raw: string, known: Known): string {
  return raw
    .slice(0, 500)
    .replace(/\b(?:https?|wss?|blob|data):[^\s"'`<>)]+/gi, (m) => cleanUrl(m, known) || '[url]')
    .replace(/[^\s@"'<>()]+@[^\s@"'<>()]+\.[a-z]{2,}/gi, '[email]')
    .replace(/(^|[\s(=:])\/[\w%.-]+\/[^\s"'`<>)]*/g, (_, lead) => `${lead}[path]`)
    .replace(/"[^"]*"|“[^”]*”|`[^`]*`/g, '"…"')
    .replace(/(^|[\s(=:])'[^']*'/g, "$1'…'")
    .replace(/\b(?=[\w-]*\d)[\w-]{16,}\b/g, '[id]')
    .replace(/\b\d{6,}\b/g, '[number]');
}

/** Properties never sent. */
const DROPPED = new Set([
  'title',
  '$title',
  '$el_text',
  // The same as `$elements_chain`, which the SDK always sends.
  '$elements',
  '$selected_content',
  '$referrer_info',
  '$search_engine',
  'ph_keyword',
  '$initial_person_info',
  '$set',
  '$set_once',
  '$exception_steps',
]);
const KEPT_AS_IS = new Set([
  'token',
  'distinct_id',
  '$device_id',
  '$session_id',
  '$window_id',
  '$anon_distinct_id',
  '$raw_user_agent',
  '$user_agent',
  '$insert_id',
  '$pageview_id',
  '$prev_pageview_id',
  '$lib_version',
  '$config_defaults',
  '$sdk_debug_extensions_init_time_ms',
]);

type Props = Record<string, any>;

const word = (v: unknown) => String(v ?? '').replace(/[^\w-]/g, '');

const CHAIN_KEPT = ['attr__class', 'attr__href', 'nth-child', 'nth-of-type'];

/**
 * The elements in the text form of a click, such as `a.row:attr__class="row"nth-child="1";div:…`.
 * Only quotes are escaped, each as `\"`. Null when the text can't be read.
 */
function readChain(chain: string): { tag: string; attrs: Props }[] | null {
  const all: { tag: string; attrs: Props }[] = [];
  let i = 0;
  while (i < chain.length) {
    const colon = chain.indexOf(':', i);
    if (colon < 0) return null;
    const tag = chain.slice(i, colon).split('.')[0];
    if (!/^[\w-]+$/.test(tag)) return null;
    const attrs: Props = {};
    i = colon + 1;
    while (i < chain.length && chain[i] !== ';') {
      const open = chain.indexOf('="', i);
      if (open < 0) return null;
      const name = chain.slice(i, open);
      if (!name || /[";]/.test(name)) return null;
      let close = chain.indexOf('"', open + 2);
      while (close > 0 && chain[close - 1] === '\\') close = chain.indexOf('"', close + 1);
      if (close < 0) return null;
      if (CHAIN_KEPT.includes(name))
        attrs[name] = chain.slice(open + 2, close).replace(/\\"/g, '"');
      i = close + 1;
    }
    all.push({ tag, attrs });
    i++;
  }
  return all;
}

/** What was clicked, keeping of each element only its tag, classes, place, and cleaned link. */
function cleanChain(chain: string, known: Known): string {
  return (readChain(chain) ?? [])
    .map(({ tag, attrs }) => {
      const classes = String(attrs.attr__class ?? '')
        .split(/\s+/)
        .map(word)
        .filter((c) => c && c !== 'bar-filled')
        .sort();
      const href = attrs.attr__href ? cleanUrl(attrs.attr__href, known) : '';
      const cls = classes.length ? `attr__class="${classes.join(' ')}"` : '';
      const link = href ? `attr__href="${href}"href="${href}"` : '';
      const nth = Number(attrs['nth-child']) || 0;
      const ofType = Number(attrs['nth-of-type']) || 0;
      return `${[tag, ...classes].join('.')}:${cls}${link}nth-child="${nth}"nth-of-type="${ofType}"`;
    })
    .join(';');
}

/** Properties of our own events. Any other name without a `$`, such as an ad click id, is dropped. */
const OURS = new Set(['token', 'distinct_id', 'game', 'mode', 'source', 'game_version']);

function cleanFrame(f: Props, known: Known): Props {
  const out: Props = { ...f };
  for (const k of ['filename', 'abs_path'])
    if (typeof out[k] === 'string' && /^(https?:)?\//.test(out[k]))
      out[k] = cleanUrl(out[k], known);
  if (typeof out.function === 'string') out.function = out.function.slice(0, 100);
  return out;
}

function cleanException(e: Props, known: Known): Props {
  const out: Props = { ...e, value: cleanText(String(e.value ?? ''), known) };
  if (Array.isArray(e.stacktrace?.frames))
    out.stacktrace = {
      ...e.stacktrace,
      frames: e.stacktrace.frames.map((f: Props) => cleanFrame(f, known)),
    };
  return out;
}

function cleanValue(key: string, v: any, known: Known): any {
  if (Array.isArray(v)) return v.map((x) => cleanValue(key, x, known));
  if (v && typeof v === 'object') return cleanProps(v, known, false);
  if (typeof v !== 'string' || KEPT_AS_IS.has(key)) return v;
  if (/(pathname)$/.test(key)) return cleanPath(v, known);
  if (/(url|referrer|href|uri)$/i.test(key)) {
    if (v === '$direct' || v === '') return v;
    return cleanUrl(v, known);
  }
  if (/^(https?:\/\/|\/)/.test(v)) return cleanUrl(v, known);
  return v;
}

/** Event properties with every address cleaned and free text from the page dropped. */
export function cleanProps(props: Props, known: Known, top = true): Props {
  const out: Props = {};
  for (const [key, v] of Object.entries(props)) {
    if (DROPPED.has(key)) continue;
    const campaign = key.replace(/^\$?(initial_|session_entry_)?/, '');
    if (
      top &&
      !key.startsWith('$') &&
      !OURS.has(key) &&
      !DECLARED.has(key) &&
      !CAMPAIGN.includes(key)
    )
      continue;
    if (CAMPAIGN.includes(campaign)) {
      if (campaignValue(v)) out[key] = v;
    } else if (key === '$heatmap_data' && v && typeof v === 'object') {
      const data: Props = {};
      for (const [url, points] of Object.entries(v)) {
        // PostHog matches heatmap pages exactly, so campaign labels would split them.
        const at = cleanUrl(url, known).split('?')[0];
        if (at) data[at] = [...(data[at] ?? []), ...(points as unknown[])];
      }
      out[key] = data;
    } else if (key === '$exception_list' && Array.isArray(v)) {
      out[key] = v.map((e) => cleanException(e, known));
    } else if (key === '$elements_chain') {
      const chain = typeof v === 'string' ? cleanChain(v, known) : '';
      if (chain) out[key] = chain;
    } else if (key === '$snapshot_data') {
      // The recorder masks these as it captures them.
      out[key] = v;
    } else if (key.startsWith('$exception_') && typeof v === 'string') {
      out[key] = cleanText(v, known);
    } else out[key] = cleanValue(key, v, known);
  }
  return out;
}
