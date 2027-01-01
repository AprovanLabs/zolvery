import { readdirSync, readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { boardsServer } from './boards-server';
import { draft, maker, reconfigure, source } from './people';
import { begin, frameOf, watchErrors } from './realtime';

type Packs = Record<string, Record<string, { c: number[][] }>>;
const packs: Packs = JSON.parse(readFileSync('apps/web/src/app/sounds/packs.json', 'utf8'));
const takes = Object.values(packs).flatMap((p) =>
  Object.entries(p).flatMap(([name, e]) =>
    e.c.map(([from, length]) => ({ name, from, length, loop: name in packs.loops })),
  ),
);

type Started = { from: number; length: number; loop: boolean };

/** Notes every recording the page starts. */
async function listen(page: Page) {
  const fetched: string[] = [];
  page.on('request', (r) => {
    const m = /\/assets\/(\w+)-\w[\w-]*\.mp3$/.exec(r.url());
    if (m) fetched.push(m[1]);
  });
  await page.addInitScript(() => {
    if (window !== window.top) return;
    const started: Started[] = [];
    (window as any).started = started;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when, from = 0, length) {
      started.push({
        from,
        length: this.loop ? this.loopEnd - this.loopStart : (length ?? 0),
        loop: this.loop,
      });
      (window as any).latest = { clock: this.context, when: when ?? 0 };
      return start.call(this, when, from, length);
    };
    // Meters what reaches the speakers.
    (window as any).peak = 0;
    const connect = AudioNode.prototype.connect as (to: AudioNode) => AudioNode;
    AudioNode.prototype.connect = function (this: AudioNode, to: AudioNode) {
      const made = connect.call(this, to);
      if (to instanceof AudioDestinationNode) {
        const meter = this.context.createAnalyser();
        connect.call(this, meter);
        const wave = new Float32Array(meter.fftSize);
        setInterval(() => {
          meter.getFloatTimeDomainData(wave);
          for (const v of wave) (window as any).peak = Math.max((window as any).peak, Math.abs(v));
        }, 10);
      }
      return made;
    } as typeof AudioNode.prototype.connect;
  });
  const peak = () => page.evaluate(() => (window as any).peak as number);
  const heard = async () =>
    (await page.evaluate(() => (window as any).started as Started[])).map(
      (s) =>
        takes.find(
          (t) =>
            t.loop === s.loop &&
            Math.abs(t.length - s.length) < 0.001 &&
            Math.abs(t.from - s.from) < 0.06,
        )?.name ?? '?',
    );
  const forget = () =>
    page.evaluate(() => {
      (window as any).started.length = 0;
    });
  // The mixer drops a repeat that comes too soon by the audio clock, which can
  // stall while audio starts up.
  const apart = () =>
    expect
      .poll(() =>
        page.evaluate(() => {
          const { clock, when } = (window as any).latest;
          return clock.currentTime - when;
        }),
      )
      .toBeGreaterThan(0.1);
  return { fetched, heard, forget, apart, peak };
}

const cell = (page: Page, col: number) =>
  frameOf(page).getByRole('button', { name: new RegExp(`^Column ${col}, row 3,`) });
const ready = (page: Page) => expect(page.locator('.game-frame[data-ready]')).toBeVisible();
const mute = (page: Page) => page.getByRole('button', { name: 'Mute sound' });
const unmute = (page: Page) => page.getByRole('button', { name: 'Turn sound on' });
const decoded = (page: Page, pack = 'core') =>
  page.waitForResponse((r) => new RegExp(`/${pack}-[\\w-]+\\.mp3$`).test(r.url()));

test('sounds moves and results, and remembers being muted @phone', async ({ page }) => {
  const errors = watchErrors(page);
  const ear = await listen(page);
  await page.goto('/');
  await expect(page.getByRole('link').first()).toBeVisible();
  expect(ear.fetched).toEqual([]);

  const core = decoded(page);
  await page.goto('/play/four-in-a-row?mode=local');
  expect((await core).headers()['content-type']).toBe('audio/mpeg');
  await ready(page);
  await reconfigure(page, 'Opponent', 'person');
  const status = frameOf(page).getByRole('status');
  await expect(status).toHaveText('Player 1, drop a token.');
  await page.waitForTimeout(300);
  await ear.forget();

  for (const [i, col] of [1, 2, 1, 2, 1, 2].entries()) {
    await cell(page, col).click();
    await expect(status).toHaveText(`Player ${2 - (i % 2)}, drop a token.`);
    await expect.poll(async () => (await ear.heard()).length).toBe(i + 1);
    await ear.apart();
  }
  expect(new Set(await ear.heard())).toEqual(new Set(['place']));
  // Every browser plays at about the same loudness.
  await expect.poll(ear.peak).toBeGreaterThan(0.3);
  expect(await ear.peak()).toBeLessThan(1);
  await cell(page, 1).click();
  // Both players share this device.
  await expect.poll(ear.heard).toContain('draw');
  expect(ear.fetched).toEqual(['core']);

  await mute(page).click();
  await expect(unmute(page)).toBeVisible();
  await expect(page.locator('iframe')).toBeFocused();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(status).toHaveText('Player 1, drop a token.');
  await ear.forget();
  await cell(page, 1).click();
  await expect(status).toHaveText('Player 2, drop a token.');
  await page.waitForTimeout(600);
  expect(await ear.heard()).toEqual([]);

  ear.fetched.length = 0;
  await page.reload();
  await ready(page);
  await expect(unmute(page)).toBeVisible();
  await page.waitForTimeout(300);
  expect(ear.fetched).toEqual([]);

  // The choice holds in other games and other tabs.
  const other = await page.context().newPage();
  await other.goto('/play/tic-tac-toe?mode=local');
  await unmute(other).click();
  await expect(mute(page)).toBeVisible();
  await mute(other).click();
  await other.close();

  await unmute(page).click();
  await expect(mute(page)).toBeVisible();
  await expect.poll(ear.heard).toEqual(['place']);
  await ear.apart();
  await cell(page, 2).click();
  await expect.poll(ear.heard).toEqual(['place', 'place']);
  expect(errors).toEqual([]);
});

test('sounds the result when the page shows it', async ({ page }) => {
  const s = await boardsServer();
  try {
    const ear = await listen(page);
    const slug = await s.custom(`
import { Board, Button, defineGame, remember, replays, useReplay } from 'zolvery';
export const game = defineGame({
  name: 'Slow Finish',
  setup: () => ({ plays: replays() }),
  moves: { go(s) { remember(s.plays, { seat: 0 }); } },
  end: (s) => (s.plays.count ? { winners: [0], label: 'Finished' } : null),
});
export default function View({ state, move, myTurn }) {
  const show = useReplay(state.plays, () => ({ time: 30 }));
  return <Board width={440}>
    {myTurn && <Button primary onClick={() => move('go')}>Go</Button>}
    {show.busy && <Button onClick={show.skip}>Skip</Button>}
  </Board>;
}`);
    await page.goto(`${s.url}/play/${slug}?mode=local`);
    const game = frameOf(page);
    const result = page.locator('.play-result');
    await game.getByRole('button', { name: 'Go' }).click();
    const skip = game.getByRole('button', { name: 'Skip' });
    await expect(skip).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(result).toHaveCount(0);
    expect(await ear.heard()).not.toContain('win');
    await skip.click();
    await expect(result).toContainText('Finished');
    await expect.poll(ear.heard).toContain('win');
  } finally {
    await s.close();
  }
});

test('still sounds moves when motion is reduced', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const ear = await listen(page);
  await page.goto('/play/four-in-a-row?mode=local');
  await ready(page);
  await page.waitForTimeout(500);
  await cell(page, 4).click();
  await expect.poll(ear.heard).toContain('place');
});

test('starts silent inside another site', async ({ page }) => {
  const ear = await listen(page);
  await page.goto('/embed/four-in-a-row');
  await ready(page);
  await cell(page, 4).click();
  await page.waitForTimeout(600);
  expect(ear.fetched).toEqual([]);
  await unmute(page).click();
  await expect.poll(ear.heard).toEqual(['place']);
  await mute(page).click();
  await expect(unmute(page)).toBeVisible();
});

test('decodes every pack so that its takes line up', async ({ page }) => {
  await page.goto('/');
  const files = readdirSync('dist/web/assets').filter((f) => f.endsWith('.mp3'));
  expect(files).toHaveLength(Object.keys(packs).length);
  const sent = files.map((f) => ({
    f,
    all: Object.values(packs[f.split('-')[0]]).flatMap((e) => e.c),
  }));
  const wrong = await page.evaluate(async (sent) => {
    const wrong: string[] = [];
    const decoder = new OfflineAudioContext(1, 1, 32000);
    for (const { f, all } of sent) {
      const buffer = await decoder.decodeAudioData(
        await (await fetch(`/assets/${f}`)).arrayBuffer(),
      );
      const x = buffer.getChannelData(0);
      const rate = buffer.sampleRate;
      const loudest = (from: number, to: number) => {
        let best = 0;
        let at = 0;
        for (let i = Math.floor(from * rate); i < Math.min(x.length, to * rate); i++)
          if (Math.abs(x[i]) > best) [best, at] = [Math.abs(x[i]), i / rate];
        return { best, at };
      };
      const mark = loudest(0, 0.2);
      const shift = mark.at - 0.105;
      if (mark.best < 0.5 || Math.abs(shift) > 0.06) wrong.push(`${f} marker`);
      for (const [from, length] of all) {
        const start = from + shift;
        if (start + length > buffer.duration) wrong.push(`${f} ends early`);
        else if (loudest(start, start + length).best < 0.02) wrong.push(`${f} silent at ${from}`);
      }
    }
    return wrong;
  }, sent);
  expect(wrong).toEqual([]);
});

test('plays on when recordings fail to load', async ({ page }) => {
  await page.route('**/*.mp3', (r) => r.abort());
  await page.goto('/play/four-in-a-row?mode=local');
  await ready(page);
  await cell(page, 4).click();
  await expect(frameOf(page).getByRole('button', { name: /Bot$/ })).toHaveCount(1);
});

test('voices Hockey from the shared catalog', async ({ page }) => {
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  const ear = await listen(page);
  await page.goto('/play/hockey?mode=local');
  await begin(page);
  await expect.poll(ear.heard).toContain('whistle');
  await page.keyboard.down('ArrowDown');
  await expect.poll(ear.heard).toContain('gliding');
  await page.keyboard.up('ArrowDown');
  await page.keyboard.press('e');
  await expect.poll(ear.heard).toContain('tok');
  expect(await ear.heard()).not.toContain('?');
  expect(ear.fetched).not.toContain('bounces');
  expect(errors).toEqual([]);
});

test('voices a throw in Darts', async ({ page }) => {
  const ear = await listen(page);
  await page.goto('/play/darts?mode=local');
  await ready(page);
  const board = frameOf(page).getByRole('application', { name: 'Dartboard' });
  await expect(board).toHaveAttribute('data-live', 'true', { timeout: 10000 });
  const b = (await board.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height * 0.3);
  await page.mouse.down();
  await expect(frameOf(page).locator('.darts-target-mark')).toBeVisible();
  await page.mouse.up();
  await expect.poll(ear.heard).toEqual(expect.arrayContaining(['throw', 'thunk']));
});

test('plays the sounds a maker picks in the editor', async ({ page, baseURL }) => {
  await maker(page, baseURL!);
  const ear = await listen(page);
  const code = source('Chimes')
    .replace('defineGame,', 'defineGame, useSound,')
    .replace('<Board>', '<Board material="glass">')
    .replace(
      '  return (',
      "  useSound(state.count, () => ['place', { sound: 'chime', delay: 500 }]);\n  return (",
    );
  const d = await draft(page, { 'game.tsx': code });
  await page.goto(`/make/${d.id}`);
  const tap = frameOf(page).getByRole('button', { name: 'Tap' });
  await expect(tap).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => ear.fetched).toContain('glass');
  await tap.click();
  await expect.poll(ear.heard).toEqual(['place.glass', 'chime']);
  await mute(page).click();
  await ear.forget();
  await tap.click();
  await expect(frameOf(page).getByText('Taps: 2')).toBeVisible();
  await page.waitForTimeout(800);
  expect(await ear.heard()).toEqual([]);
  await page.getByRole('button', { name: 'Add file' }).click();
  await page.getByLabel('Upload files').setInputFiles({
    name: 'own.mp3',
    mimeType: 'audio/mpeg',
    buffer: Buffer.from('x'),
  });
  await expect(page.getByText("own.mp3: games use the kit's sounds")).toBeVisible();
});
