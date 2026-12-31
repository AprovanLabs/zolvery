import { afterEach, describe, expect, it, vi } from 'vitest';
import { type AssistJob, changesFit, isRunning, withChanges } from 'zolvery/platform';
import { templateFor } from 'zolvery/templates';
import { BILLING_ON, billing, flags, subscribe } from '../billing/testing';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import { fakePublishing, PASSED } from '../publish/testing';
import { assistFeature } from '.';
import { CREDIT } from './credits';
import { fakeDrawer } from './fake';
import { aboutGame, askIcon, ICON_PROMPT, readIcon } from './icon';
import { createJobs } from './jobs';
import { BadAnswer } from './prompt';
import { ModelError, type ModelProvider, type ModelRequest } from './provider';
import { ACCENTS, accentIn, cleanIcon, INK, ROOT, rootOf } from './svg';

const svg = (inner: string) => `${ROOT}${inner}</svg>`;
const DOTS = '<circle cx="80" cy="128" r="50"/><circle cx="176" cy="128" r="50"/>';
const icon = (r = 60, fill: string = ACCENTS.blue) =>
  svg(`<circle cx="128" cy="128" r="${r}" fill="${fill}"/><path d="M100 128h56" fill="none"/>`);
const clean = (r: number, accent: string) => cleanIcon(icon(r), 6000, accent);
const whole = `SUMMARY: Made it.\n<<<WRITE game.tsx\nexport const game = defineGame({ name: 'Pond', description: 'Hop frogs.' });\nconst v = <Board accent="leaf" />;\n>>>END`;

describe('drawn icons', () => {
  it('rebuilds an icon in the house style', () => {
    const out = cleanIcon(
      `<svg xmlns="http://www.w3.org/2000/svg" width="64" viewBox="0 0 256 256" stroke="#111"><title>T</title><!-- c --><g id="a" transform="rotate(10, 128, 128)"><path d="M10 10a5 5 0 0110 10z"/>${DOTS}</g></svg>`,
    );
    expect(out.startsWith(ROOT)).toBe(true);
    expect(out).toContain('<g transform="rotate(10 128 128)">');
    expect(out).not.toMatch(/title|<!--|id=|width="64"|#111/);
    expect(cleanIcon(out)).toBe(out);
    // An older icon keeps its own canvas.
    const small = cleanIcon(`<svg viewBox="0 0 100 100">${DOTS}</svg>`);
    expect(small.startsWith(rootOf(100))).toBe(true);
    expect(small).toContain('stroke-width="5.47"');
  });

  it('keeps to black, white, and one accent', () => {
    const drawn = svg(
      `<circle r="9" fill="#7090f0"/><circle r="9" fill="${ACCENTS.blue}"/><circle r="9" fill="${ACCENTS.blue}"/><circle r="9" fill="#f00" stroke="#222"/><circle r="9" fill="#eee"/>`,
    );
    const out = cleanIcon(drawn);
    expect(out.match(new RegExp(ACCENTS.blue, 'g'))).toHaveLength(4);
    expect(out).toContain(`stroke="${INK}"/>`);
    expect(out).toContain('fill="#fff"/>');
    expect(cleanIcon(drawn, 6000, ACCENTS.pink).match(/#ff9ec4/g)).toHaveLength(4);
    expect(accentIn('<svg><path style="fill:#E32135" stroke="#111"/></svg>')).toBe('#e32135');
    expect(accentIn(svg(DOTS))).toBeNull();
  });

  it('refuses anything else', () => {
    for (const bad of [
      '<script>alert(1)</script>',
      '<image href="https://a.test/x.png"/>',
      '<foreignObject><div/></foreignObject>',
      '<text>Hi</text>',
      '<polyline points="0 0 5 5"/>',
      'loose words',
      '<circle r="5" onclick="x()"/>',
      '<circle r="5" xlink:href="#a"/>',
      '<circle r="5" style="fill:red"/>',
      '<circle r="5" fill="url(https://a.test)"/>',
      '<circle r="5" opacity="0.5"/>',
      '<circle r="1e9"/>',
      '<circle/>',
      '<path d="M0 0 L 5"/>',
      '<path d="javascript:x"/>',
      '<g transform="url(x)"/>',
      '<polygon points="1 2 3"/>',
      '<g>',
      '</g>',
      '<circle r="5"/>'.repeat(80),
    ])
      expect(() => cleanIcon(svg(DOTS + bad)), bad).toThrow(BadAnswer);
    expect(() => cleanIcon(`<svg onload="x()">${DOTS}</svg>`)).toThrow(BadAnswer);
    expect(() => cleanIcon(svg('<circle r="5"/>'))).toThrow('two shapes');
    expect(() => cleanIcon(`<svg viewBox="0 0 24 12">${DOTS}</svg>`)).toThrow('viewBox');
    expect(() => cleanIcon(`${ROOT}${DOTS}`)).toThrow();
    expect(() => cleanIcon(svg(DOTS), 100)).toThrow('detailed');
  });

  it('reads answers', () => {
    expect(readIcon(`\`\`\`svg\n${icon()}\n\`\`\``, 6000)).toEqual({ svg: cleanIcon(icon()) });
    expect(readIcon("I can't draw that.", 6000)).toEqual({ declined: "I can't draw that." });
    expect(() => readIcon('', 6000)).toThrow(BadAnswer);
    expect(() => readIcon(`${ROOT}${DOTS}`, 6000)).toThrow(BadAnswer);
  });

  it('describes the game and chooses the accent', () => {
    const files = {
      'game.tsx': `export const game = defineGame({ name: 'Pond', description: 'It\\'s wet.' });\n<Board accent="leaf" />`,
    };
    const about = aboutGame(files, 'x', 'frogs');
    expect(about).toEqual({ name: 'Pond', pitch: "It's wet.", accent: 'green' });
    expect(aboutGame({ 'game.tsx': 'code', 'rules.md': '# Hop.\n' }, 'Mine').pitch).toBe('Hop.');
    expect(aboutGame({ 'game.tsx': 'code' }, 'Mine', 'frogs').pitch).toBe('frogs');
    expect(ICON_PROMPT).toContain(ROOT);

    expect(askIcon(about, null)).toEqual({
      text: "Game: Pond: It's wet.\nAccent color: green (#5fcf95).",
      accent: ACCENTS.green,
    });
    expect(askIcon(about, null, 'A golden frog').text).toContain(
      'yellow (#ffd84d).\nThe maker asks: A golden frog',
    );
    const red = icon(60, '#e32135');
    expect(askIcon(about, red, 'Add a crown.')).toEqual({
      text: `Edit this icon. Add a crown.\n\n${red}`,
      accent: '#e32135',
    });
    const moved = askIcon(about, icon(), 'Change it from blue to orange.');
    expect(moved.accent).toBe(ACCENTS.orange);
    expect(moved.text).toContain('orange (#ff9a62)');
    expect(askIcon(about, icon(), 'Give it a different color.').accent).toBe(ACCENTS.green);
    expect(askIcon(about, icon(), 'Make it red').accent).toBe('#ff7b72');
    expect(askIcon(about, icon()).text).toContain('looks clearly different');
  });

  it('has a stand-in whose icons pass', async () => {
    const ask = askIcon({ name: 'A', pitch: '', accent: 'blue' }, null, 'pink');
    const r = await fakeDrawer().complete(
      { system: '', turns: [{ role: 'user', text: ask.text }], maxOutput: 1 },
      new AbortController().signal,
    );
    expect((readIcon(r.text, 6000) as { svg: string }).svg).toContain(ACCENTS.pink);
  });
});

describe('icon requests', () => {
  let s: Awaited<ReturnType<typeof arena>>;
  afterEach(() => s.close());

  type Answer = string | Error | ((signal: AbortSignal) => Promise<string>);
  async function start() {
    const pub = fakePublishing();
    const games: Answer[] = [];
    const icons: Answer[] = [];
    const asked: ModelRequest[] = [];
    const drawn: string[] = [];
    const model = (
      name: string,
      cost: number,
      from: Answer[],
      seen: (r: ModelRequest) => void,
    ): ModelProvider => ({
      model: name,
      quote: () => 20 * CREDIT,
      estimate: () => cost * CREDIT,
      async complete(r, signal) {
        seen(r);
        const a = from.shift() ?? 'Nothing.';
        if (a instanceof Error) throw a;
        const text = typeof a === 'string' ? a : await a(signal);
        return { text, cost: cost * CREDIT, truncated: false };
      },
    });
    const models = {
      best: model('best', 20, games, (r) => asked.push(r)),
      standard: model('standard', 10, games, (r) => asked.push(r)),
      icon: model('artist', 3, icons, (r) => drawn.push(r.turns.at(-1)!.text)),
    };
    s = await arena(
      {},
      ['ann'],
      [flags, billing, pub.feature, moderation, assistFeature(models)],
      BILLING_ON,
    );
    const finish = (who: string, id: string, until = (j: AssistJob) => !isRunning(j)) =>
      vi.waitFor(async () => {
        const j: AssistJob = (await s.as(who)(`/assist/jobs/${id}`)).body;
        if (!until(j)) throw new Error('waiting');
        return j;
      });
    const run = async (who: string, path: string, body: object) => {
      const r = await s.as(who)(path, body);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      return finish(who, r.body.id);
    };
    const pay = async () => {
      subscribe(s, s.ids.ann, 'max');
      await s.as('ann')('/assist/adult', {});
    };
    return { pub, games, icons, asked, drawn, finish, run, pay };
  }
  const held = (signal: AbortSignal) =>
    new Promise<string>((_, no) => signal.addEventListener('abort', () => no(signal.reason)));

  it('draws an icon for each new game in a step of its own', async () => {
    const t = await start();
    await t.pay();
    const status = (await s.as('ann')('/assist')).body;
    expect(status.icon).toBe(3);
    expect(status.tiers[0]).toEqual({ tier: 'best', create: 23, change: 20 });
    expect((await s.as('mod')('/assist/budget')).body.iconModel).toBe('artist');

    t.games.push(whole);
    t.icons.push(icon());
    const made = await t.run('ann', '/assist/games', { prompt: 'A frog game' });
    expect(made).toMatchObject({ status: 'done', accepted: true, credits: 23 });
    expect(made.changes!.find((c) => c.path === 'icon.svg')?.after).toBe(clean(60, ACCENTS.green));
    expect(t.drawn[0]).toBe('Game: Pond: Hop frogs.\nAccent color: green (#5fcf95).');

    const report = { target: { kind: 'ai', job: made.id }, reason: 'offensive' };
    expect((await s.as('ann')('/reports', report)).status).toBe(200);
    const [c] = (await s.as('mod')('/moderation')).body.cases;
    expect(c.subject.suggestion).toMatchObject({
      icon: clean(60, ACCENTS.green),
      model: 'best, artist',
    });

    // Later changes leave the icon alone.
    t.games.push('SUMMARY: Renamed.\n<<<EDIT game.tsx\nPond\n=======\nLake\n>>>END');
    await t.run('ann', `/assist/games/${made.game}`, { prompt: 'Rename', seq: 2 });
    expect(t.asked[1].turns[0].text).not.toContain('<svg');
    expect(t.drawn).toHaveLength(1);
  });

  it('keeps the game and refunds the icon when drawing fails', async () => {
    const t = await start();
    await t.pay();
    t.games.push(whole, whole);
    t.icons.push('<svg></svg>', svg('<text>a</text>'), new ModelError('Down', CREDIT));
    const bad = await t.run('ann', '/assist/games', { prompt: 'x' });
    expect(bad).toMatchObject({ status: 'done', accepted: true, credits: 20 });
    expect(bad.changes!.some((c) => c.path === 'icon.svg')).toBe(false);
    expect(t.drawn[1]).toContain("That icon can't be used");
    expect((await t.run('ann', '/assist/games', { prompt: 'y' })).credits).toBe(20);
  });

  it('keeps the game when its icon is skipped or cut off', async () => {
    const t = await start();
    const maker = s.as('maker');
    t.games.push(whole);
    t.icons.push(held);
    const { id } = (await maker('/assist/games', { prompt: 'x' })).body;
    const now = await t.finish('maker', id, (j) => j.status === 'drawing');
    expect(now.changes).toBeUndefined();
    expect((await maker('/assist')).body.creating.id).toBe(id);
    const stored = createJobs(s.app.store, { kept: 5, keepMs: 1e9 }).get(s.ids.maker, id)!;
    expect(stored.view.changes).toBeDefined();
    await maker(`/assist/jobs/${id}/cancel`, {});
    expect(await t.finish('maker', id)).toMatchObject({ status: 'done', accepted: true });

    // The same request left behind by a restart.
    t.pub.add('left', s.ids.maker, { files: templateFor('blank')!.files });
    createJobs(s.app.store, { kept: 5, keepMs: 1e9 }).put({
      ...stored,
      view: { ...stored.view, id: 'cut', game: 'left', seq: 1 },
    });
    const again = assistFeature();
    await again.setup({
      ...s.app,
      route: () => {},
      every: () => {},
      onClose: () => {},
      services: { ...s.app.services, provide: () => {} },
    } as typeof s.app);
    expect((await maker('/assist/jobs/cut')).body).toMatchObject({
      status: 'done',
      accepted: true,
      seq: 2,
    });
  });

  it('iterates on an icon apart from the game', async () => {
    const t = await start();
    t.pub.add('g', s.ids.maker);
    t.pub.check = async () => PASSED;
    const maker = s.as('maker');
    const path = '/assist/games/g';
    t.games.push("SUMMARY: Renamed.\n<<<EDIT game.tsx\n'Old'\n=======\n'New'\n>>>END");
    const change = await t.run('maker', path, { prompt: 'Rename', seq: 1 });
    t.pub.check = async () => {
      throw new Error('Icons need no checks');
    };

    const own = ACCENTS[aboutGame({}, 'Old').accent];
    t.icons.push(icon(60), icon(70));
    const one = await t.run('maker', path, { prompt: '', seq: 1, icon: true });
    expect(one).toMatchObject({ status: 'done', icon: true, reportable: true });
    expect(one.prompt).toBe('Draw an icon for this game.');
    expect(t.drawn[0]).toMatch(/^Game: Old\nAccent color/);
    expect((await maker(path, { prompt: 'x', seq: 1, from: one.id })).status).toBe(409);

    const two = await t.run('maker', path, { prompt: 'Bigger', seq: 1, icon: true, from: one.id });
    expect(t.drawn[1]).toContain('Edit this icon. Bigger');
    expect(t.drawn[1]).toContain('r="60"');
    expect(two.changes).toEqual([{ path: 'icon.svg', before: null, after: clean(70, own) }]);
    expect((await maker(`/assist/jobs/${two.id}/accept`, {})).body.accepted).toBe(true);
    expect((await maker(`/assist/jobs/${change.id}/accept`, {})).body.accepted).toBe(true);
    expect((await s.as('mod')('/assist/budget')).body.spent).toBeCloseTo((16 * CREDIT) / 1e6);

    t.icons.push(icon(70));
    const same = await t.run('maker', path, { prompt: '', seq: 3, icon: true });
    expect(same.prompt).toContain('different');
    expect(same.changes).toBeUndefined();
    t.icons.push(new ModelError('Down'));
    expect(await t.run('maker', path, { prompt: 'x', seq: 3, icon: true })).toMatchObject({
      status: 'failed',
      error: 'Down',
    });
    expect((await maker(path, { prompt: 'x', seq: 3, icon: 'yes' })).status).toBe(400);
  });

  it('replaces an uploaded picture with a drawing', async () => {
    const t = await start();
    const files = { 'game.tsx': '', 'icon.png': { base64: 'AAAA' } };
    t.pub.add('p', s.ids.maker, { files });
    t.icons.push(icon());
    const j = await t.run('maker', '/assist/games/p', { prompt: 'A cat', seq: 1, icon: true });
    expect(t.drawn[0]).toContain('The maker asks: A cat');
    const again = JSON.parse(JSON.stringify(files));
    expect(changesFit(again, j.changes!)).toBe(true);
    expect(Object.keys(withChanges(files, j.changes!)).sort()).toEqual(['game.tsx', 'icon.svg']);
    expect((await s.as('maker')(`/assist/jobs/${j.id}/accept`, {})).body.accepted).toBe(true);
    expect(withChanges(withChanges(files, j.changes!), j.changes!, true)).toEqual(files);
  });

  it('keeps icon history apart from game history', async () => {
    await start();
    const jobs = createJobs(s.app.store, { kept: 1, keepMs: 1e9 });
    for (const [i, id] of ['a', 'b', 'c'].entries())
      jobs.put({
        owner: s.ids.maker,
        title: 't',
        paid: false,
        view: {
          id,
          game: 'g',
          prompt: 'p',
          at: Date.now() + i,
          seq: 1,
          status: 'done',
          ...(i ? { icon: true } : {}),
        },
        suggestion: { prompt: 'p', summary: '', answer: '', model: 'm' },
      });
    jobs.trim(s.ids.maker);
    expect(jobs.of(s.ids.maker, 'g').map((j) => j.id)).toEqual(['c', 'a']);
  });
});
