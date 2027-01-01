import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type AssistJob, isRunning } from 'zolvery/platform';
import { templateFor } from 'zolvery/templates';
import { MIGRATIONS } from '../auth/players';
import { rewrite } from '../auth/testing';
import { openStore } from '../core/store';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import { fakePublishing, PASSED } from '../publish/testing';
import assist, { assistFeature } from '.';
import { assistPlan, createLedger, HARD_CAP, LEDGER_SQL } from './ledger';
import {
  DEFAULT_MODEL,
  dollarsFrom,
  openRouter,
  openRouterFrom,
  STANDARD_MODEL,
  tuningOf,
} from './openrouter';
import { addImports, applyAnswer, ask, changesBetween, kitNames, showFiles } from './prompt';
import { MICROS, ModelError, type ModelReply, type ModelRequest } from './provider';

const edit = (from: string, to: string, path = 'game.tsx') =>
  `SUMMARY: Renamed it.\n<<<EDIT ${path}\n${from}\n=======\n${to}\n>>>END`;
const FAILED = {
  ok: false,
  checks: [{ id: 'build', title: 'Builds', status: 'fail' as const, detail: 'Bad' }],
  tests: [],
  problems: [{ message: 'Bad', file: 'game.tsx' }],
};

describe('ledger', () => {
  const open = async (file = ':memory:') => {
    const s = openStore(file);
    await s.migrate('auth', MIGRATIONS);
    await s.migrate('assist', [LEDGER_SQL]);
    for (const id of ['x', 'y', 'z'])
      await s.run(
        `INSERT INTO players (id, subject, email, name, name_key, created)
         VALUES (?, ?, '', ?, ?, 0) ON CONFLICT DO NOTHING`,
        id,
        id,
        id,
        id,
      );
    return s;
  };

  it('refuses anything past the cap and renews the next day', async () => {
    let now = Date.parse('2026-12-30T03:00:00Z');
    const l = await createLedger(await open(), () => now);
    expect(HARD_CAP).toBe(2 * MICROS);
    const a = (await l.reserve('x', 1.5 * MICROS))!;
    expect(await l.reserve('y', 0.6 * MICROS)).toBeNull();
    await l.settle(a, 0.5 * MICROS);
    await l.settle(a, 0);
    expect(await l.spend()).toMatchObject({ spent: 0.5 * MICROS, reserved: 0 });
    const b = (await l.reserve('y', 1.5 * MICROS))!;
    await l.settle(b, null);
    expect(await l.short('z', 1)).toBe('all');
    expect(await l.reserve('z', 1)).toBeNull();
    now += 86_400_000;
    expect(await l.short('z', HARD_CAP)).toBeNull();
    await expect(l.setCap(HARD_CAP + 1)).rejects.toThrow();
    await l.setCap(MICROS);
    await l.setCap(0);
    expect(await l.reserve('x', 0)).toBeNull();
  });

  it("holds each maker to half of the day's cap", async () => {
    let now = Date.parse('2026-12-30T03:00:00Z');
    const l = await createLedger(await open(), () => now);
    await l.settle((await l.reserve('x', 0.6 * MICROS))!, null);
    const held = (await l.reserve('x', 0.4 * MICROS))!;
    expect(await l.short('x', 1)).toBe('share');
    expect(await l.reserve('x', 1)).toBeNull();
    expect(await l.reserve('y', 0.5 * MICROS)).not.toBeNull();
    await l.settle(held, 0.1 * MICROS);
    expect(await l.short('x', 0.3 * MICROS)).toBeNull();
    await l.setCap(MICROS * 1.5);
    expect(await l.short('x', 0.1 * MICROS)).toBe('share');
    now += 86_400_000;
    expect(await l.reserve('x', 0.5 * MICROS)).not.toBeNull();
    // One call is allowed even when it alone passes the share.
    expect(await l.reserve('z', 0.9 * MICROS)).not.toBeNull();
  });

  it('lets chosen accounts spend the whole cap', async () => {
    const l = await createLedger(
      await open(),
      undefined,
      assistPlan(5 * MICROS, async (id) => id === 'x'),
    );
    await l.settle((await l.reserve('x', MICROS))!, null);
    await l.settle((await l.reserve('y', MICROS))!, null);
    expect(await l.short('x', 3 * MICROS)).toBeNull();
    expect(await l.short('y', 2 * MICROS)).toBe('share');
  });

  it('survives a restart and charges interrupted calls in full', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ledger-'));
    const file = join(dir, 'db');
    const one = await open(file);
    const l = await createLedger(one);
    await l.setCap(MICROS);
    await l.reserve('x', 0.8 * MICROS);
    await one.close();
    const two = await open(file);
    const again = await createLedger(two);
    expect(await again.spend()).toEqual({
      cap: MICROS,
      spent: 0.8 * MICROS,
      reserved: 0,
      calls: 1,
    });
    expect(await again.reserve('y', 0.3 * MICROS)).toBeNull();
    expect(await again.short('x', 1)).toBe('share');
    await two.close();
    rmSync(dir, { recursive: true });
  });
});

describe('answers', () => {
  const files = { 'game.tsx': 'a\nb\nb\n', 'icon.png': { base64: 'AAAA' } };
  const shown = showFiles(files)!;
  const apply = (t: string) => applyAnswer(t, files, shown.editable);

  it('applies edits, writes, and deletes', () => {
    const p = apply(
      `${edit('a', 'A $&')}\n<<<WRITE rules.md\nHi\n>>>END\n<<<EDIT game.tsx\nb\nb\n=======\n>>>END`,
    );
    expect(p.summary).toBe('Renamed it.');
    expect(changesBetween(files, p.files)).toEqual([
      { path: 'game.tsx', before: 'a\nb\nb\n', after: 'A $&\n' },
      { path: 'rules.md', before: null, after: 'Hi\n' },
    ]);
    expect(apply('SUMMARY: Gone.\n<<<DELETE game.tsx>>>').files['game.tsx']).toBeUndefined();
    expect(apply('SUMMARY: No.').files).toEqual(files);
    expect(apply('<<<WRITE rules.md\nHi\n>>>END\nSUMMARY: Added rules.').summary).toBe(
      'Added rules.',
    );
  });

  it('reads blocks with mistyped markers', () => {
    for (const block of [
      '>>>WRITE rules.md\nHi\n>>>END',
      '  <<<WRITE `rules.md`\n```md\nHi\n```\n<<<END',
    ])
      expect(apply(`SUMMARY: Hi.\n${block}`).files['rules.md']).toBe('Hi\n');
    const loose = apply('<<<WRITE rules.md\nHi\n\n<<<DELETE none.css>>>\n<<<WRITE a.ts\n1\n>>>END');
    expect(loose.files).toEqual({ ...files, 'rules.md': 'Hi\n', 'a.ts': '1\n' });
    expect(apply('WRITE rules.md\nHi\n>>>>>>END').files['rules.md']).toBe('Hi\n');
    const copied =
      '<<<EDIT game.tsx\nold text copied exactly from the file, unique within it\na\n=======\nnew text\nA\n>>>>>>> REPLACE';
    expect(apply(copied).files['game.tsx']).toBe('A\nb\nb\n');
    expect(() => apply("SUMMARY: Done.\n```tsx\nimport { Board } from 'zolvery';\n```")).toThrow();
  });

  it('adds kit imports an answer forgot', () => {
    const names = kitNames(
      '# API reference\nfunction refuse(r: string): never;\n<Stat> {}\n<Row> {}\n<Tile> {}\nconst FASTEST_SOLVE: X;\nfunction bestOf<T>(a: T[]): T;\nfunction draw(): void;\n## Tests\nfunction playGame()',
    );
    expect(names).not.toContain('draw');
    expect(names).not.toContain('playGame');
    const code = `import { Row } from 'zolvery';
const Tile = () => null;
function bestOf(a) { return a[0]; }
refuse('No'); draw(); // <Row />
const b = { today: FASTEST_SOLVE };
const v = <><Row /><Tile /><Stat label="x" /></>;`;
    const out = addImports({ 'game.tsx': code }, {}, names)['game.tsx'];
    expect(out).toBe(`import { refuse, Stat, FASTEST_SOLVE } from 'zolvery';\n${code}`);
    expect(addImports({ 'game.tsx': code }, { 'game.tsx': code }, names)['game.tsx']).toBe(code);
  });

  it('says when a draft is still a starter', () => {
    const told = (f: Record<string, any>) => ask(showFiles(f)!, 'Make chess');
    expect(told(templateFor('blank')!.files)).toContain('empty starter');
    expect(told(templateFor('dice')!.files)).toContain('untouched sample');
    expect(told(files)).not.toMatch(/starter|sample/);
    expect(told(files).endsWith('The maker asks:\nMake chess')).toBe(true);
    const later = ask(shown, 'More', [{ prompt: 'Add boats', outcome: 'accepted: Boats.' }]);
    expect(later).toContain('- "Add boats" (accepted: Boats.)');
  });

  it('refuses answers that do not fit', () => {
    for (const bad of [
      '',
      edit('zzz', 'y'),
      edit('b', 'y'),
      '<<<WRITE art.png\nx\n>>>END',
      '<<<WRITE ../x.ts\nx\n>>>END',
      '<<<WRITE x.exe\nx\n>>>END',
      '<<<WRITE x.ts\nx',
    ])
      expect(() => apply(bad), bad).toThrow();
  });

  it('leaves the icon to the model that draws it', () => {
    const f = { 'game.tsx': 'a\n', 'icon.svg': '<svg/>' };
    const s = showFiles(f)!;
    expect(s.text).not.toContain('icon.svg');
    expect(shown.text).not.toContain('icon.png');
    const answer = `SUMMARY: Drew.\n<<<WRITE icon.svg\n<x/>\n>>>END\n${edit('<svg/>', 'y', 'icon.svg')}\n<<<DELETE icon.svg>>>`;
    expect(applyAnswer(answer, f, s.editable).files).toEqual(f);
    expect(apply(answer).files).toEqual(files);
  });

  it('leaves out large data and refuses large code', () => {
    const big = 'x'.repeat(60_000);
    expect(showFiles({ 'game.tsx': 'a', 'words.txt': big })!.text).toContain('words.txt (59 KB)');
    expect(showFiles({ 'game.tsx': big })).toBeNull();
    expect(showFiles({ 'game.tsx': big }, 96_000)).not.toBeNull();
  });
});

describe('openrouter', () => {
  const req: ModelRequest = { system: 's', turns: [{ role: 'user', text: 'hi' }], maxOutput: 1000 };
  const make = (status: number, body: unknown, seen: any[] = []) =>
    openRouter({
      key: 'k',
      model: 'm',
      price: { input: 2, output: 10 },
      fetcher: (async (_: string, init: RequestInit) => {
        seen.push(JSON.parse(init.body as string));
        return new Response(JSON.stringify(body), { status });
      }) as typeof fetch,
    });
  const signal = new AbortController().signal;

  it('is off without a key and needs a price', () => {
    expect(openRouterFrom({})).toBeNull();
    expect(openRouterFrom({ OPENROUTER_API_KEY: ' ' })).toBeNull();
    expect(openRouterFrom({ OPENROUTER_API_KEY: 'k' })).not.toBeNull();
    expect(() => openRouterFrom({ OPENROUTER_API_KEY: 'k', ZOLVERY_AI_MODEL: 'x/y' })).toThrow();
    expect(
      openRouterFrom({ OPENROUTER_API_KEY: 'k', ZOLVERY_AI_MODEL: 'x/y', ZOLVERY_AI_PRICE: '1,5' })
        ?.best.model,
    ).toBe('x/y');
  });

  it('pairs the best model with a cheaper one', () => {
    const k = { OPENROUTER_API_KEY: 'k' };
    const both = openRouterFrom(k)!;
    expect([both.best.model, both.standard?.model]).toEqual([DEFAULT_MODEL, STANDARD_MODEL]);
    expect(both.standard!.estimate!(req, 500)).toBeLessThan(both.best.estimate!(req, 500));
    expect(both.best.estimate!(req, 500)).toBeLessThan(both.best.quote(req));
    expect(openRouterFrom({ ...k, ZOLVERY_AI_MODEL: STANDARD_MODEL })!.standard).toBeUndefined();
    expect(
      openRouterFrom({ ...k, ZOLVERY_AI_STANDARD_MODEL: DEFAULT_MODEL })!.standard,
    ).toBeUndefined();
    expect(() => openRouterFrom({ ...k, ZOLVERY_AI_STANDARD_MODEL: 'x/y' })).toThrow(
      'STANDARD_PRICE',
    );
    expect(both.icon).toBeUndefined();
    expect(openRouterFrom({ ...k, ZOLVERY_AI_ICON_MODEL: DEFAULT_MODEL })!.icon?.model).toBe(
      DEFAULT_MODEL,
    );
    const drawn = openRouterFrom({ ...k, ZOLVERY_AI_ICON_MODEL: 'anthropic/claude-haiku-5.5' })!;
    expect([drawn.best.model, drawn.icon?.model]).toEqual([
      DEFAULT_MODEL,
      'anthropic/claude-haiku-5.5',
    ]);
    expect(() => openRouterFrom({ ...k, ZOLVERY_AI_ICON_MODEL: 'x/y' })).toThrow('ICON_PRICE');
    expect(openRouterFrom({}, 'paid')).not.toBeNull();
    expect(dollarsFrom(undefined, 'X', 50)).toBeNull();
    expect(dollarsFrom('7.5', 'X', 50)).toBe(7.5);
    for (const bad of ['0', '-1', '51', 'lots']) expect(() => dollarsFrom(bad, 'X', 50)).toThrow();
  });

  it('caps price and tokens and reports cost', async () => {
    const seen: any[] = [];
    const p = make(
      200,
      { choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }], usage: { cost: 0.01 } },
      seen,
    );
    expect(p.quote(req)).toBeGreaterThan(10_000);
    expect(await p.complete(req, signal)).toEqual({ text: 'ok', cost: 10_000, truncated: false });
    expect(seen[0]).toMatchObject({
      max_tokens: 1000,
      provider: { max_price: { prompt: 2, completion: 10, request: 0 }, data_collection: 'deny' },
    });
  });

  it('gives cheaper models the room they need', () => {
    const luna = openRouterFrom({ OPENROUTER_API_KEY: 'k', ZOLVERY_AI_MODEL: 'openai/gpt-6-luna' });
    const plain = openRouter({ key: 'k', model: 'm', price: { input: 0.1, output: 0.5 } });
    expect(luna!.best.quote(req)).toBeGreaterThan(plain.quote(req));
    expect(tuningOf(luna!.best.model)).toEqual({ effort: 'medium', maxOutput: 20_000 });
    expect(tuningOf(DEFAULT_MODEL)).toEqual({});
  });

  it('knows which failures are free', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(make(429, {}).complete(req, signal)).rejects.toMatchObject({ cost: 0 });
    await expect(make(502, {}).complete(req, signal)).rejects.toMatchObject({ cost: null });
    await expect(make(200, { error: { code: 400 } }).complete(req, signal)).rejects.toMatchObject({
      cost: null,
    });
    log.mockRestore();
  });
});

describe('assist routes', () => {
  let s: Awaited<ReturnType<typeof arena>>;
  afterEach(() => s.close());

  async function start(answers: (string | Error | Promise<ModelReply>)[] = [], quote = 100_000) {
    const pub = fakePublishing();
    const asked: ModelRequest[] = [];
    s = await arena(
      {},
      ['ann'],
      [
        pub.feature,
        moderation,
        assistFeature({
          model: 'test',
          quote: () => quote,
          async complete(r) {
            asked.push(r);
            const a = answers.shift();
            if (a instanceof Error) throw a;
            if (typeof a === 'string') return { text: a, cost: 40_000, truncated: false };
            return a ?? { text: 'SUMMARY: Nothing.', cost: 0, truncated: false };
          },
        }),
      ],
    );
    pub.add('g', s.ids.maker);
    pub.add('h', s.ids.ann);
    const maker = s.as('maker');
    const ask = (prompt = 'Rename it', game = 'g') =>
      maker(`/assist/games/${game}`, { prompt, seq: 1 });
    const finish = async (id: string): Promise<AssistJob> =>
      vi.waitFor(async () => {
        const j = (await maker(`/assist/jobs/${id}`)).body;
        if (isRunning(j)) throw new Error('running');
        return j;
      });
    const budget = async () => (await s.as('mod')('/assist/budget')).body;
    return { pub, asked, maker, ask, finish, budget };
  }

  it('stays off without a key', async () => {
    s = await arena({}, [], [fakePublishing().feature, assist]);
    expect((await s.as('maker')('/assist')).body.enabled).toBe(false);
    expect((await s.as('maker')('/assist/games/g', { prompt: 'x', seq: 1 })).status).toBe(503);
  });

  it('lets the maker report a suggestion to moderators', async () => {
    const t = await start([edit("'Old'", "'Rude'"), new ModelError('Down')]);
    const job = await t.finish((await t.ask('Rename it')).body.id);
    expect(job.reportable).toBe(true);
    const report = (who: string, id = job.id, more = {}) =>
      s.as(who)('/reports', { target: { kind: 'ai', job: id }, reason: 'offensive', ...more });
    expect((await report('ann')).status).toBe(404);
    expect((await report('maker', job.id, { block: true })).status).toBe(400);
    expect((await report('maker')).status).toBe(200);
    await t.maker(`/assist/jobs/${job.id}/cancel`, {});

    const mod = s.as('mod');
    const [c] = (await mod('/moderation')).body.cases;
    expect(c.subject).toMatchObject({
      kind: 'ai',
      title: 'g',
      player: null,
      hideable: false,
      gone: false,
      suggestion: { prompt: 'Rename it', summary: 'Renamed it.', model: 'test' },
    });
    expect(c.subject.suggestion.answer).toContain("'Rude'");
    expect(c.reports[0].by.name).toBe('Maker');
    expect((await mod(`/moderation/${c.subject.key}`, { action: 'hide' })).status).toBe(400);
    expect((await mod(`/moderation/${c.subject.key}`, { action: 'dismiss' })).status).toBe(200);
    expect((await mod('/moderation')).body.cases).toEqual([]);

    const failed = await t.finish((await t.ask()).body.id);
    expect(failed.reportable).toBeUndefined();
    expect((await report('maker', failed.id)).status).toBe(404);
    await s.remove('maker');
    expect(await s.app.store.all('SELECT * FROM mod_targets')).toEqual([]);
  });

  it('proposes a checked change and records its cost', async () => {
    const t = await start([edit("'Old'", "'New'")]);
    expect((await t.maker('/assist')).body).toMatchObject({ enabled: true, spent: false });
    const job = await t.finish((await t.ask()).body.id);
    expect(job).toMatchObject({ status: 'done', summary: 'Renamed it.', seq: 1 });
    expect(job.changes![0].after).toContain("'New'");
    expect(await t.budget()).toMatchObject({ cap: 2, spent: 0.04, reserved: 0, calls: 1 });
  });

  it('is only for the maker of the draft', async () => {
    const t = await start();
    expect((await s.as(null)('/assist')).status).toBe(401);
    expect((await s.as('ann')('/assist/games/h', { prompt: 'x', seq: 1 })).status).toBe(403);
    expect((await t.ask('x', 'h')).status).toBe(404);
    expect((await t.ask(' ')).status).toBe(400);
    expect((await t.maker('/assist/games/g', { prompt: 'x', seq: 9 })).status).toBe(409);
    expect((await t.maker('/assist/budget')).status).toBe(403);
    expect(t.asked).toHaveLength(0);
  });

  it('reserves before calling and stops at the cap', async () => {
    let done!: (r: ModelReply) => void;
    const t = await start([new Promise((r) => (done = r))], 1.5 * MICROS);
    const { id } = (await t.ask()).body;
    expect(await t.budget()).toMatchObject({ reserved: 1.5, spent: 0 });
    expect((await t.ask()).status).toBe(409);
    done({ text: 'SUMMARY: No.', cost: null, truncated: false });
    await t.finish(id);
    expect((await t.maker('/assist')).body.spent).toBe(true);
    expect((await t.ask()).status).toBe(429);
    expect(t.asked).toHaveLength(1);
  });

  it('stops a maker at their share and leaves the rest for others', async () => {
    const costly = { text: edit('missing', 'x'), cost: 0.6 * MICROS, truncated: false };
    const t = await start([Promise.resolve(costly)], 0.6 * MICROS);
    const { id } = (await t.ask()).body;
    // The repair would pass the share.
    expect((await t.finish(id)).status).toBe('failed');
    expect(t.asked).toHaveLength(1);
    expect((await t.maker('/assist')).body).toMatchObject({ spent: true, share: true });
    const refused = await t.ask();
    expect(refused.status).toBe(429);
    expect(refused.body.error).toContain('your share');
    await rewrite(s, 'UPDATE players SET maker = 1 WHERE id = ?', s.ids.ann);
    expect((await s.as('ann')('/assist')).body.spent).toBe(false);
    expect((await s.as('ann')('/assist/games/h', { prompt: 'x', seq: 1 })).status).toBe(200);
  });

  it('repairs once, then withholds a failing change', async () => {
    const t = await start([
      edit("'Old'", "'Bad'"),
      edit("'Bad'", "'Good'"),
      edit("'Old'", "'Bad'"),
      edit("'Bad'", "'Worse'"),
    ]);
    t.pub.check = async (f) => (String(f['game.tsx']).includes('Good') ? PASSED : FAILED);
    const fixed = await t.finish((await t.ask()).body.id);
    expect(fixed.status).toBe('done');
    expect(fixed.changes![0].before).toContain('Old');
    const failed = await t.finish((await t.ask()).body.id);
    expect(failed).toMatchObject({ status: 'failed', report: { ok: false } });
    expect(failed.changes).toBeUndefined();
    expect((await t.budget()).calls).toBe(4);
  });

  it('charges failures by what is known', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const t = await start([new ModelError('Nope'), new Error('socket')]);
    expect(await t.finish((await t.ask()).body.id)).toMatchObject({ error: 'Nope' });
    expect((await t.budget()).spent).toBe(0);
    expect((await t.finish((await t.ask()).body.id)).status).toBe('failed');
    expect((await t.budget()).spent).toBe(0.1);
    log.mockRestore();
  });

  it('lets moderators lower the cap but not raise it', async () => {
    const t = await start();
    const mod = s.as('mod');
    expect((await mod('/assist/budget', { cap: 3 })).status).toBe(400);
    expect((await mod('/assist/budget', { cap: -1 })).status).toBe(400);
    expect((await mod('/assist/budget', { cap: 0.05 })).body.cap).toBe(0.05);
    expect((await t.ask()).status).toBe(429);
  });
});
