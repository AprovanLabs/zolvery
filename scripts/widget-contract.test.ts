import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  APNS,
  APP_LINKS,
  type ApiError,
  type AppCatalog,
  type AskWidgetKey,
  WIDGET_CONTRACT as C,
  isWidgetAction,
  isWidgetEntry,
  isWidgetIcon,
  isWidgetId,
  isWidgetKey,
  isWidgetStageCell,
  LATEST_WIDGET,
  WIDGET_STAGE as S,
  tableWidget,
  turnKey,
  WIDGET_ACTION_ICONS,
  WIDGET_CARD_ICONS,
  WIDGET_LEVEL,
  WIDGET_LEVEL_HEADER,
  WIDGET_STAGE_LEVEL,
  type WidgetCatalog,
  type WidgetKey,
  type WidgetListing,
  type WidgetSame,
  type WidgetSpare,
  type WidgetSpot,
  type WidgetStage,
  type WidgetState,
  type WidgetTap,
  widgetLevel,
  widgetPickPath,
  widgetSections,
} from 'zolvery/platform';

const fixtures = JSON.parse(readFileSync('docs/widget-fixtures.json', 'utf8'));
const { unknown, unknownCard, ...known } = fixtures.states;
const states = known as Record<string, WidgetState>;

/** Fails to compile when a field is missing here. */
const fields = <T>(all: Record<keyof T, true>) => Object.keys(all);
/** Fields only watches use, with examples under `watch`. */
const watch = fixtures.watch as {
  catalog: WidgetCatalog;
  request: WidgetTap;
  state: WidgetState;
  same: WidgetSame;
};
const TAP = fields<Omit<WidgetTap, 'surface'>>({
  token: true,
  cell: true,
  action: true,
  push: true,
  room: true,
  picker: true,
});
const ADDED = fields<
  Pick<WidgetState, 'opens' | 'title' | 'result' | 'refresh' | 'action' | 'card'>
>({ opens: true, title: true, result: true, refresh: true, action: true, card: true });

const page = (path: string) => {
  const at = path.split('?')[0]!;
  const fits = APP_LINKS.some((l) => (l.endsWith('*') ? at.startsWith(l.slice(0, -1)) : at === l));
  expect(fits, path).toBe(true);
};
const png = (b64: string) => {
  const b = Buffer.from(b64, 'base64');
  expect(b.subarray(1, 4).toString()).toBe('PNG');
  return b;
};
const listing = (g: WidgetListing) => {
  expect(isWidgetId(g.slug)).toBe(true);
  page(g.path);
  if (g.icon !== null) expect(isWidgetIcon(g.icon)).toBe(true);
  expect(g.subtitle?.length ?? 0).toBeLessThanOrEqual(C.subtitle);
  expect(g.section?.length ?? 0).toBeLessThanOrEqual(C.section);
};

it('answers older and unreadable clients at level 1', () => {
  for (const h of [undefined, '', '1', '0', 'two', '2.5', ['2']]) expect(widgetLevel(h)).toBe(1);
  expect(widgetLevel('2')).toBe(2);
  for (const h of [String(WIDGET_STAGE_LEVEL), '4']) expect(widgetLevel(h)).toBe(3);
});

it('keeps entries apart from games', () => {
  expect(isWidgetEntry(LATEST_WIDGET)).toBe(true);
  expect(isWidgetEntry(tableWidget('k3v9x2m7qa'))).toBe(true);
  expect(isWidgetEntry('chess')).toBe(false);
  for (const id of ['', '_a/b', '_..', `_${'a'.repeat(80)}`]) expect(isWidgetId(id)).toBe(false);
  expect(readdirSync('games').filter((g) => g.startsWith('_'))).toEqual([]);
});

it('documents the constants clients copy', () => {
  const doc = readFileSync('docs/widget-contract.md', 'utf8');
  expect(doc.toLowerCase()).toContain(`${WIDGET_LEVEL_HEADER}: ${WIDGET_LEVEL}`);
  for (const s of [C.keyPath, LATEST_WIDGET, `${C.refreshMin} and ${C.refreshMax}`])
    expect(doc).toContain(s);
  for (const icon of [...WIDGET_ACTION_ICONS, ...WIDGET_CARD_ICONS])
    expect(doc).toContain(`\`${icon}\``);
});

it('gives examples of stages', () => {
  const doc = readFileSync('docs/widget-contract.md', 'utf8');
  expect(doc.toLowerCase()).toContain(`${WIDGET_LEVEL_HEADER}: ${WIDGET_STAGE_LEVEL}`);
  const STAGE = fields<Omit<WidgetStage, 'spare'>>({
    w: true,
    h: true,
    spots: true,
    idle: true,
    bare: true,
    hideBar: true,
    private: true,
  });
  const SPOT = fields<Omit<WidgetSpot, 'crown' | 'main'>>({
    r: true,
    label: true,
    cell: true,
    open: true,
    again: true,
    action: true,
    pick: true,
    round: true,
  });
  const { malformed, oddSpots, ...good } = fixtures.stages as Record<string, WidgetState>;
  const stages = Object.values(good).map((s) => {
    listing(s.game);
    png(s.image);
    expect(s.labels).toHaveLength(s.rows * s.cols);
    return s.stage!;
  });
  const spots = stages.flatMap((s) => s.spots);
  for (const [names, seen] of [
    [STAGE, new Set(stages.flatMap(Object.keys))],
    [SPOT, new Set(spots.flatMap(Object.keys))],
  ] as const)
    for (const f of names) {
      expect(seen).toContain(f);
      expect(doc).toContain(`\`${f}\``);
    }
  for (const s of stages) {
    expect(Math.max(s.w, s.h)).toBeLessThanOrEqual(S.side);
    expect(Math.max(s.w / s.h, s.h / s.w)).toBeLessThanOrEqual(S.ratio);
    expect(s.spots.length).toBeLessThanOrEqual(S.spots);
    if (s.idle !== undefined) expect(isWidgetStageCell(s.idle)).toBe(true);
    for (const p of s.spots) {
      const [x, y, w, h] = p.r;
      expect(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= s.w && y + h <= s.h).toBe(true);
      expect(
        [p.cell, p.open, p.again, p.action, p.pick].filter((v) => v !== undefined).length,
      ).toBeLessThan(2);
      if (p.cell !== undefined) expect(isWidgetStageCell(p.cell)).toBe(true);
      if (p.open) page(p.open);
      if (p.action !== undefined) expect(isWidgetAction(p.action)).toBe(true);
    }
  }
  expect(stages.some((s) => s.spots.length === S.spots)).toBe(true);
  expect(malformed!.stage!.w).toBe(0);
  expect(oddSpots!.stage!.spots.length).toBeGreaterThan(1);
  for (const n of [-1, 1.5, S.cellMax + 1, '1']) expect(isWidgetStageCell(n)).toBe(false);
});

it('describes choosing a game', () => {
  const doc = readFileSync('docs/widgets.md', 'utf8');
  for (const s of [
    `${C.icon} by ${C.icon}`,
    `${C.iconBytes / 1024} KB`,
    '/preview/[A-Za-z0-9_/-]{1,200}\\.png',
    `${C.subtitle} characters`,
    `${C.listed} items`,
    `${C.pickPath}?current=`,
    `${C.pickPath}/<id>`,
  ])
    expect(doc).toContain(s);
  const more = readFileSync('docs/widget-contract.md', 'utf8');
  for (const s of [`${C.section} characters`, `${C.listed} items`, `${C.tables} are tables`])
    expect(more).toContain(s);
  expect(readdirSync('games')).not.toContain(C.pickPath.split('/').pop());
  expect(widgetPickPath()).toBe(C.pickPath);
  expect(widgetPickPath('_latest')).toBe(`${C.pickPath}?current=_latest`);
  for (const bad of ['/preview/../x.png', '//evil.test/preview/a.png', '/preview/a.svg', 7])
    expect(isWidgetIcon(bad)).toBe(false);
});

it('gives examples of keys, lists, and requests', () => {
  const offer: Pick<AppCatalog, 'widget'> = fixtures.offer;
  expect(offer.widget).toEqual({ keys: true });
  const { path, ask, renew, answer } = fixtures.key as {
    path: string;
    ask: AskWidgetKey;
    renew: AskWidgetKey;
    answer: WidgetKey;
  };
  expect(path).toBe(C.keyPath);
  expect(ask).toEqual({});
  expect(renew).toEqual({ key: answer.key });
  expect(isWidgetKey(answer.key)).toBe(true);
  expect(answer.expires).toBeGreaterThan(1e12);

  const catalog = fixtures.catalog as WidgetCatalog;
  expect(catalog.v).toBe(1);
  catalog.games.forEach(listing);
  const LISTED = fields<Omit<WidgetListing, 'strong' | 'turn'>>({
    slug: true,
    name: true,
    icon: true,
    path: true,
    subtitle: true,
    section: true,
  });
  expect(new Set(catalog.games.flatMap(Object.keys))).toEqual(new Set(LISTED));
  expect(catalog.games.some((g) => g.icon === null)).toBe(true);
  expect(widgetSections(catalog.games).map((s) => s.games.length)).toEqual([2, 1]);

  const taps = Object.values(fixtures.requests as Record<string, WidgetTap>);
  expect(new Set(taps.flatMap(Object.keys))).toEqual(new Set(TAP));
  for (const t of taps) {
    if (t.cell !== undefined || t.action !== undefined) expect(t.token).toBeTruthy();
    if (t.action !== undefined) {
      expect(isWidgetAction(t.action)).toBe(true);
      expect(t.cell).toBeUndefined();
    }
    if (t.push) expect(t.push.transport).toBe(APNS);
  }
  const refused = fixtures.refused as { status: number; body: ApiError };
  expect(refused.status).toBe(401);
  expect(refused.body.error).toBeTruthy();
});

it('gives examples of every new field', () => {
  const all = Object.values(states);
  const seen = new Set(all.flatMap(Object.keys));
  for (const f of ADDED) expect(seen).toContain(f);
  expect(all.some((s) => s.action === null)).toBe(true);
  expect(all.some((s) => s.action?.strong)).toBe(true);
  for (const s of all) {
    listing(s.game);
    expect([s.game.subtitle, s.game.section]).toEqual([undefined, undefined]);
    expect(s.v).toBe(1);
    png(s.image);
    expect(s.labels).toHaveLength(s.rows * s.cols);
    for (const t of s.taps) expect(t).toBeLessThan(s.rows * s.cols);
    if (isWidgetEntry(s.game.slug)) {
      expect(s.refresh).toBeGreaterThanOrEqual(C.refreshMin);
      expect(s.refresh).toBeLessThanOrEqual(C.refreshMax);
      expect(s.action).not.toBeUndefined();
      if (s.over) expect(s.result).toBeTruthy();
      if (!s.card) expect(s.pieces?.length).toBeGreaterThan(1);
    }
    if (s.opens || s.card) expect([s.taps, s.holding]).toEqual([[], false]);
    if (s.result) expect(s.over).toBe(true);
    for (const line of [s.title, s.result]) expect(line?.length ?? 0).toBeLessThanOrEqual(C.line);
    if (s.action) {
      expect(isWidgetAction(s.action.id)).toBe(true);
      expect(WIDGET_ACTION_ICONS).toContain(s.action.icon);
      expect(s.action.label.length).toBeLessThanOrEqual(C.label);
    }
    if (s.card) {
      expect([s.rows, s.cols]).toEqual([1, 1]);
      expect(WIDGET_CARD_ICONS).toContain(s.card.icon);
      expect(s.card.title.length).toBeLessThanOrEqual(C.label);
      expect(s.card.text?.length ?? 0).toBeLessThanOrEqual(C.text);
    }
  }
});

it('gives the bar its sides', () => {
  const all = Object.values(states);
  expect(all.some((s) => s.up === 0 && !s.taps.length)).toBe(true);
  expect(all.some((s) => s.up && s.title)).toBe(true);
  expect(all.some((s) => s.winner && s.result)).toBe(true);
  expect(all.some((s) => s.note && s.scores)).toBe(true);
  for (const s of all) {
    const sides = s.pieces?.length ?? 0;
    expect(sides).toBeLessThanOrEqual(4);
    for (const p of s.pieces ?? []) expect(png(p).readUInt32BE(16)).toBe(96);
    if (s.up !== undefined) expect([s.over, s.up < sides]).toEqual([false, true]);
    if (s.winner !== undefined) {
      expect([s.over, s.winner < sides, s.won]).toEqual([true, true, s.winner === 0]);
    }
    if (s.scores) expect(s.scores).toHaveLength(sides);
    expect(s.note?.length ?? 0).toBeLessThanOrEqual(C.line);
  }
});

it('gives an example of an unchanged board', () => {
  const same = fixtures.same as WidgetSame;
  expect(Object.keys(same)).toEqual(
    fields<Omit<WidgetSame, 'live'>>({ v: true, same: true, refresh: true }),
  );
  expect(same).toMatchObject({ v: 1, same: true });
  expect(same.refresh).toBeGreaterThanOrEqual(C.refreshMin);
});

it('gives examples for watches', () => {
  const doc = readFileSync('docs/widget-contract.md', 'utf8');
  const names = [
    ...fields<Pick<WidgetCatalog, 'surface'>>({ surface: true }),
    ...fields<Pick<WidgetListing, 'strong'>>({ strong: true }),
    ...fields<Pick<WidgetSpot, 'crown' | 'main'>>({ crown: true, main: true }),
    ...fields<Pick<WidgetState, 'feel' | 'live'>>({ feel: true, live: true }),
  ];
  const { catalog, request, state, same } = watch;
  const seen = new Set(
    [catalog, request, state, same, ...catalog.games, ...state.stage!.spots].flatMap(Object.keys),
  );
  for (const n of names) {
    expect(seen).toContain(n);
    expect(doc).toMatch(new RegExp(`\`${n}[\`:]`));
  }
  for (const feel of ['select', 'nope', 'none']) expect(doc).toContain(`\`${feel}\``);
  for (const s of [`${C.listedMore} items`, `${S.watchPixels} pixels`, 'surface=watch'])
    expect(doc).toContain(s);
  expect(catalog.surface).toBe(request.surface);
  catalog.games.forEach(listing);
  listing(state.game);
  png(state.image);
  expect(state.stage!.hideBar).toBe(true);
  expect(state.labels).toHaveLength(state.rows * state.cols);
  for (const p of state.stage!.spots)
    if (p.cell !== undefined) expect(isWidgetStageCell(p.cell)).toBe(true);
  expect(same).toMatchObject({ v: 1, same: true });
});

it('describes pointing out an entry', () => {
  const doc = readFileSync('docs/widget-contract.md', 'utf8');
  const names = [
    ...fields<Pick<WidgetListing, 'turn'>>({ turn: true }),
    ...fields<Pick<WidgetStage, 'spare'>>({ spare: true }),
    ...fields<Pick<WidgetSpare, 'later'>>({ later: true }),
  ];
  for (const n of names) expect(doc).toMatch(new RegExp(`\`${n}[\`:{ ]`));
  expect(doc).toContain(`${C.turn} characters`);
  expect(turnKey('8f2c1a9b-0000', Number.MAX_SAFE_INTEGER).length).toBeLessThanOrEqual(C.turn);
});

it('gives examples clients must tolerate', () => {
  expect(WIDGET_ACTION_ICONS).not.toContain(unknown.action.icon);
  expect(unknown.refresh).toBeLessThan(C.refreshMin);
  expect(WIDGET_CARD_ICONS).not.toContain(unknownCard.card.icon);
});
