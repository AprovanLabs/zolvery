import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { inUs, standing } from './consent';
import { DAILY, gate, spend } from './gate';
import { maskAttribute, maskText } from './mask';
import { liftFor } from './room';
import { cleanProps, cleanText, cleanUrl, type Known, PAGES, pageOf, UNSEEN } from './scrub';

const O = 'https://z.test';
const known: Known = { origin: O, game: (s) => s === 'chess', topic: (t) => t === 'cards' };
const yes = () => true;

it('names only public pages in full', () => {
  expect(pageOf('/play/chess', known)).toMatchObject({ path: '/play/chess', record: true });
  expect(pageOf('/play/mine', known)).toMatchObject({ path: '/play/:slug', record: false });
  expect(pageOf('/browse/cards', known).path).toBe('/browse/cards');
  expect(pageOf('/invite/s3cret', known)).toMatchObject({ path: '/invite/:token', record: false });
  expect(pageOf('/review/submit/x', known).path).toBe('/review/submit/:id');
  expect(pageOf('/nope/x', known)).toMatchObject({ path: '/other', record: false });
});

it('knows every page of the app', () => {
  const src = join(import.meta.dirname, '..');
  const files = [
    ...readdirSync(src).map((d) => join(src, d, 'index.tsx')),
    join(src, '../pwa/index.tsx'),
  ];
  const paths = files.flatMap((f) => {
    try {
      return [...readFileSync(f, 'utf8').matchAll(/\bpath: '(\/[^']*)'/g)].map((m) => m[1]);
    } catch {
      return [];
    }
  });
  expect(paths.length).toBeGreaterThan(10);
  expect(paths.filter((p) => !(p in PAGES) && !UNSEEN.test(p))).toEqual([]);
});

it('strips secrets from addresses', () => {
  expect(cleanUrl(`${O}/join/abc?code=1#x`, known)).toBe(`${O}/join/:token`);
  expect(cleanUrl(`${O}/?q=private&utm_source=news&gclid=9`, known)).toBe(`${O}/?utm_source=news`);
  expect(cleanUrl(`${O}/?utm_source=a@b.c`, known)).toBe(`${O}/`);
  expect(cleanUrl('https://example.com/me?id=1', known)).toBe('https://example.com');
  expect(cleanUrl(`${O}/assets/index-a1.js?v=1`, known)).toBe(`${O}/assets/index-a1.js`);
  expect(cleanUrl('mailto:a@b.c', known)).toBe('');
});

it('strips personal details from error messages', () => {
  const t = cleanText(
    `No "Ada" for ada@example.com at ${O}/table/t1?k=2 or /invite/abc id 0123456789abcdef01 5551234`,
    known,
  );
  expect(t).toBe(`No "…" for [email] at ${O}/table/:id or [path] id [id] [number]`);
  expect(cleanText("Can't read 'Ada'", known)).toBe("Can't read '…'");
});

it('cleans every address among properties', () => {
  const url = `${O}/players/p1?x=1`;
  expect(
    cleanProps(
      {
        token: 'phc_1',
        title: 'Ada',
        $el_text: 'Ada',
        $current_url: url,
        $pathname: '/players/p1',
        $referrer: '$direct',
        $session_entry_referrer: 'https://a.test/b',
        $web_vitals_LCP_event: { $current_url: url, value: 3 },
        $heatmap_data: { [url]: [1], [`${O}/players/p2`]: [2] },
        gclid: 'abc',
        $elements_chain:
          'a.row:attr__class="row"attr__href="/players/p1"nth-child="1"nth-of-type="1"',
        $exception_list: [
          { type: 'Error', value: 'at /a/b', stacktrace: { frames: [{ filename: url }] } },
        ],
        $exception_steps: [1],
        utm_source: 'news',
        $session_entry_utm_term: '<x>',
      },
      known,
    ),
  ).toEqual({
    token: 'phc_1',
    $current_url: `${O}/players/:id`,
    $pathname: '/players/:id',
    $referrer: '$direct',
    $session_entry_referrer: 'https://a.test',
    $web_vitals_LCP_event: { $current_url: `${O}/players/:id`, value: 3 },
    $heatmap_data: { [`${O}/players/:id`]: [1, 2] },
    $elements_chain: `a.row:attr__class="row"attr__href="${O}/players/:id"href="${O}/players/:id"nth-child="1"nth-of-type="1"`,
    $exception_list: [
      {
        type: 'Error',
        value: 'at [path]',
        stacktrace: { frames: [{ filename: `${O}/players/:id` }] },
      },
    ],
    utm_source: 'news',
  });
});

it('keeps only the shape and cleaned link of what was clicked', () => {
  const clean = (chain: unknown) => cleanProps({ $elements_chain: chain }, known).$elements_chain;
  const link = '/players/p1?x=1;y=2';
  expect(
    clean(
      `a.bar-filled.row.wide:attr__aria-label="Ada \\"A\\";b:attr__class=\\"secret\\""attr__class="wide row bar-filled"attr__href="${link}"attr_id="ada"href="${link}"nth-child="2"nth-of-type="1"text="Ada";div:attr__title="Ada"nth-child="3"nth-of-type="2"`,
    ),
  ).toBe(
    `a.row.wide:attr__class="row wide"attr__href="${O}/players/:id"href="${O}/players/:id"nth-child="2"nth-of-type="1";div:nth-child="3"nth-of-type="2"`,
  );
  expect(clean('a:attr__href="mailto:a@b.c"nth-child="Ada"')).toBe(
    'a:nth-child="0"nth-of-type="0"',
  );
  for (const bad of ['Ada', 'a:text="Ada', 'a:Ada', 'Ada Lovelace:text="x"', ['a'], ''])
    expect(clean(bad)).toBeUndefined();
});

const at = (event: string, path: string, more = {}) => ({
  event,
  properties: { $current_url: O + path, ...more },
  $set: { a: 1 },
});

it('lets through only expected events', () => {
  expect(gate(at('$pageview', '/play/chess'), known, { app: 'w' }, yes)).toEqual({
    event: '$pageview',
    properties: {
      $current_url: `${O}/play/chess`,
      app: 'w',
      route: '/play/:slug',
      game: 'chess',
      $geoip_disable: true,
    },
  });
  expect(gate(at('$identify', '/'), known, {}, yes)).toBeNull();
  expect(gate(at('$pageview', '/widget/chess'), known, {}, yes)).toBeNull();
  expect(gate(at('$autocapture', '/account'), known, {}, yes)).toBeNull();
  expect(gate(at('$pageview', '/account'), known, {}, yes)).not.toBeNull();
  expect(gate(at('$pageview', '/'), known, {}, () => false)).toBeNull();
  expect(gate(at('$snapshot', '/'), known, {}, () => false)).not.toBeNull();
  const heat = { $heatmap_data: { [`${O}/?utm_source=news`]: [1], [`${O}/account`]: [2] } };
  expect(gate(at('$$heatmap', '/', heat), known, {}, yes)?.properties).toMatchObject({
    $heatmap_data: { [`${O}/`]: [1] },
  });
  const err = { $exception_list: [{ value: 'ResizeObserver loop limit exceeded' }] };
  expect(gate(at('$exception', '/', err), known, {}, yes)).toBeNull();
});

afterEach(() => vi.unstubAllGlobals());

it('caps what one browser sends in a day', () => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
  });
  for (let i = 0; i < DAILY.errors; i++) expect(spend('errors', 'd1')).toBe(true);
  expect(spend('errors', 'd1')).toBe(false);
  expect(spend('events', 'd1')).toBe(true);
  expect(spend('errors', 'd2')).toBe(true);
});

it('asks first unless told otherwise', () => {
  const v = { choice: null, refuses: false, zone: 'America/Chicago' };
  expect(standing('ask', v)).toEqual({ on: false, prompt: 'ask' });
  expect(standing('notice', v)).toEqual({ on: true, prompt: 'tell' });
  expect(standing('notice', { ...v, zone: 'Europe/Paris' })).toEqual({ on: false, prompt: 'ask' });
  expect(standing('notice', { ...v, refuses: true })).toEqual({ on: false, prompt: null });
  expect(standing('notice', { ...v, choice: 'off' })).toEqual({ on: false, prompt: null });
  expect(standing('ask', { ...v, choice: 'on' })).toEqual({ on: true, prompt: null });
  expect(inUs('America/Toronto')).toBe(false);
  expect(inUs('')).toBe(false);
});

const el = (mark: string | null, tagName = 'DIV') => {
  const e = {
    tagName,
    getAttribute: () => mark,
    closest: (s: string) => (s === '[data-replay]' && mark ? e : null),
  };
  return e as unknown as Element;
};

it('masks recordings except where marked', () => {
  expect(maskText('Ada L', el(null))).toBe('*** *');
  expect(maskText('Ada', el('hide'))).toBe('***');
  expect(maskText('Ada', null)).toBe('***');
  expect(maskText('Chess', el('show'))).toBe('Chess');
  const m = maskAttribute(known);
  expect(m('aria-label', 'Account: Ada', el(null))).toBe('');
  expect(m('aria-label', 'Play', el('show'))).toBe('Play');
  expect(m('href', '/players/p1', el(null, 'A'))).toBe('#');
  expect(m('href', '/players/p1', el('show', 'A'))).toBe(`${O}/players/:id`);
  expect(m('src', '/p/abc', el('show', 'IMG'))).toBe('');
  expect(m('value', 'ada', el('show', 'INPUT'))).toBe('***');
  expect(m('style', 'background:url(/p/1)', el('show'))).toBe('');
  expect(m('data-player', 'ada', el(null))).toBe('');
  expect(m('class', 'row', el(null))).toBe('row');
  expect(m('aria-pressed', 'true', el('hide'))).toBe('false');
  expect(m('fill', 'currentColor', el('hide'))).toBe('none');
  expect(m('class', 'btn bar-filled', el('hide'))).toBe('btn');
});

it('keeps the prompt clear of key controls', () => {
  const box = { left: 10, top: 600, right: 380, bottom: 700 };
  const at = (top: number, left = 20) => ({ left, top, right: left + 300, bottom: top + 40 });
  expect(liftFor(box, [at(300), at(620, 500)], 140)).toBe(0);
  expect(liftFor(box, [at(650)], 140)).toBe(60);
  expect(liftFor(box, [at(650), at(580)], 140)).toBe(130);
  expect(liftFor(box, [at(560)], 140)).toBeNull();
  expect(liftFor(box, [at(650)], 140, 60)).toBe(60);
  expect(liftFor(box, [at(640)], 140, 60)).toBeNull();
});
