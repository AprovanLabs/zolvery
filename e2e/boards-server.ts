// A real server with fixture games and players signed in through the fake issuer.
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { type PackedGame, packGame } from 'zolvery/compile';
import { type Allowance, type GameDetail, isJudged, lastRound } from 'zolvery/platform';
import { type Json, type ManifestBoard, periodKey, platformDay } from 'zolvery/runtime';
import archive, { ARCHIVE } from '../apps/server/src/archive';
import { auth, rewrite, signIn } from '../apps/server/src/auth/testing';
import billingFeature from '../apps/server/src/billing';
import boards from '../apps/server/src/boards';
import { BOARDS } from '../apps/server/src/boards/service';
import { billing as billingOf, createApp } from '../apps/server/src/core/app';
import { builtCatalog } from '../apps/server/src/core/catalog';
import { loadConfig } from '../apps/server/src/core/config';
import { createRulesQueue } from '../apps/server/src/core/queue';
import { isJudgedRanking } from '../apps/server/src/core/ranking';
import routes from '../apps/server/src/core/routes';
import * as sequential from '../apps/server/src/core/seq';
import { openStore } from '../apps/server/src/core/store';
import { spawnWorker } from '../apps/server/src/core/worker';
import discovery from '../apps/server/src/discovery';
import favorites from '../apps/server/src/favorites';
import flags from '../apps/server/src/flags';
import generate from '../apps/server/src/generate';
import matches from '../apps/server/src/matches';
import { MATCHES } from '../apps/server/src/matches/service';
import moderation from '../apps/server/src/moderation';
import { notificationsFeature } from '../apps/server/src/notifications';
import type { Alert } from '../apps/server/src/notifications/service';
import { message } from '../apps/server/src/notifications/webpush';
import pictures from '../apps/server/src/pictures';
import previews from '../apps/server/src/previews';
import privacy from '../apps/server/src/privacy';
import publish from '../apps/server/src/publish';
import replay from '../apps/server/src/replay';
import screening from '../apps/server/src/screening';
import showcase from '../apps/server/src/showcase';
import stats from '../apps/server/src/stats';
import tables from '../apps/server/src/tables';
import usage from '../apps/server/src/usage';
import { splitOrigins } from './origins';
import { outage } from './outage';

const DICE = `
import { Board, Button, defineGame, Die, Grid, refuse, Seats } from 'zolvery';
const roll = (r) => [r.die(), r.die(), r.die(), r.die(), r.die()];
const sum = (d) => d.reduce((a, b) => a + b, 0);
export const game = defineGame({
  name: 'Lucky Five',
  description: 'Roll five dice and bank the total.',
  daily: { optional: true, content: ({ random }) => roll(random) },
  setup: ({ content, random }) => ({ dice: content ?? roll(random), bank: 0, round: 0 }),
  moves: {
    roll(s, _, { random }) { s.dice = roll(random); s.round++; },
    bank(s, _, { random }) { s.bank += sum(s.dice); s.dice = roll(random); s.round++; },
  },
  end: (s) => (s.round >= 3 ? { winners: [0], label: 'Banked ' + s.bank } : null),
  boards: {
    today: { title: 'Today', period: 'day', when: (_, f) => f.daily, score: (s) => s.bank },
    best: { title: 'All time', score: (s) => s.bank },
    total: { title: 'Total', period: 'week', keep: 'sum', when: (_, f) => !f.daily, score: (s) => s.bank },
  },
});
export default function View({ state, move, myTurn }) {
  return <Board width={440}>
    <Seats scores={[state.bank]} />
    <Grid columns={5} gap={10}>{state.dice.map((d, i) => <Die key={i} value={d} />)}</Grid>
    {myTurn && <p>Round {state.round + 1} of 3</p>}
    {myTurn && <Grid columns={2} gap={12}>
      <Button onClick={() => move('roll')}>Roll again</Button>
      <Button primary onClick={() => move('bank')}>Bank {sum(state.dice)}</Button>
    </Grid>}
  </Board>;
}`;

const POEM = `
import { useState } from 'react';
import { Board, Button, defineGame, Field, refuse } from 'zolvery';
export const game = defineGame({
  name: 'One Line',
  daily: { content: 'authored' },
  setup: ({ content }) => {
    if (typeof content !== 'string') throw new Error('The prompt must be text');
    return { prompt: content, line: '' };
  },
  moves: { enter(s, line) { if (typeof line !== 'string' || !line.trim()) refuse('Write a line'); s.line = line; } },
  end: (s) => (s.line ? { winners: [0], label: 'Entered' } : null),
  boards: { crowd: { title: 'Crowd favorite', period: 'day', entry: (s) => s.line,
    votes: { range: [1, 5], perPlayer: 5, tally: 'average' } } },
});
export default function View({ state, move, myTurn }) {
  const [line, set] = useState('');
  return <Board width={440}>
    <p>Prompt: {state.prompt}</p>
    {myTurn ? <>
      <Field label="Your line" value={line} onChange={set} />
      <Button primary onClick={() => move('enter', line)}>Enter</Button>
    </> : <p>{state.line}</p>}
  </Board>;
}`;

const GALLERY = `
import { Board, defineGame } from 'zolvery';
export const game = defineGame({
  name: 'Gallery',
  daily: {},
  setup: () => ({ done: false }),
  moves: { enter(s) { s.done = true; } },
  end: (s) => (s.done ? { winners: [0], label: 'Entered' } : null),
  boards: { art: { title: 'Gallery', period: 'day', entry: () => ({ title: 'Mine', text: 'Hello' }),
    votes: { range: [0, 100], perPlayer: 2, batch: 2, tally: 'average' } } },
});
export default function View() { return <Board><p>Gallery</p></Board>; }`;

const DASH = `
import { useState } from 'react';
import { Board, Button, defineGame, useRealtime } from 'zolvery';
export const game = defineGame({
  name: 'Dash',
  daily: { optional: true, attempts: 2 },
  setup: () => ({ n: 0, t: 0 }),
  moves: {},
  realtime: {
    rate: 30,
    maxSteps: 1500,
    tick(s, inputs) { s.t++; s.n += inputs.length; },
    sample: (s) => (s.t % 700 ? null : 1),
  },
  end: (s) => (s.n >= 2 ? { winners: [0], label: 'Dashed' } : null),
  boards: { best: { title: 'Best', score: (s) => s.n } },
});
export default function View() {
  const [go, setGo] = useState(false);
  const run = useRealtime({ running: go });
  return <Board>
    <p>Dashes: {run.state.n}</p>
    {!run.over && <Button primary onClick={() => (go ? run.input(1) : setGo(true))}>{go ? 'Dash' : 'Go'}</Button>}
  </Board>;
}`;

/** Settings that turn on FCM, with a key made for the occasion. */
const fcmSettings = () => ({
  FCM_SERVICE_ACCOUNT: Buffer.from(
    JSON.stringify({
      type: 'service_account',
      project_id: 'zolvery-test',
      client_email: 'push@zolvery-test.iam.gserviceaccount.com',
      private_key: generateKeyPairSync('rsa', { modulusLength: 2048 })
        .privateKey.export({ format: 'pem', type: 'pkcs8' })
        .toString(),
    }),
  ).toString('base64'),
  FCM_ANDROID_APP_ID: '1:1234567890:android:0123456789abcdef',
  FCM_ANDROID_API_KEY: `AIza${'x'.repeat(35)}`,
});

export async function boardsServer({
  split = false,
  billing = false,
  previewed = false,
  fcm = false,
  screened = false,
} = {}) {
  const origins = split ? await splitOrigins() : null;
  const frameOrigin = origins?.env.FRAME_ORIGIN ?? null;
  const dist = resolve('dist');
  const spawn = () =>
    spawnWorker(pathToFileURL(resolve(dist, 'worker.mjs')), resolve(dist, 'quickjs.wasm'));
  const kit = JSON.parse(readFileSync(resolve(dist, 'kit.json'), 'utf8'));
  const queue = createRulesQueue(spawn);
  const packed = {
    dice: await packGame({ 'game.tsx': DICE }, kit, queue),
    poem: await packGame({ 'game.tsx': POEM }, kit, queue),
    gallery: await packGame({ 'game.tsx': GALLERY }, kit, queue),
    dash: await packGame({ 'game.tsx': DASH }, kit, queue),
  };
  queue.close();
  const byVersion = new Map<string, PackedGame>(Object.values(packed).map((g) => [g.version, g]));
  const games = new Map<string, GameDetail>();
  let n = 0;
  /** A separate copy of a fixture, so tests don't share boards. */
  const put = (kind: string, { version, manifest }: PackedGame, name = manifest.name) => {
    const slug = `${kind}-${++n}`;
    games.set(slug, {
      slug,
      version,
      manifest: { ...manifest, name },
      author: 'Zolvery',
      ownerId: null,
      icon: null,
      frame: `${frameOrigin ?? ''}/f/${version}`,
      rules: `/g/${version}/rules.js`,
      guide: null,
      app: {},
    });
    return slug;
  };
  const add = (kind: keyof typeof packed, name?: string) => put(kind, packed[kind], name);

  const built = await builtCatalog(resolve(dist, 'games'), frameOrigin);
  const config = loadConfig(
    {
      ZOLVERY_DEV: '1',
      DATA_DIR: 'test-results/boards',
      ZOLVERY_FLAGS: [billing && 'zolvery-billing', screened && 'zolvery-screening']
        .filter(Boolean)
        .join(','),
      ...(screened ? { ZOLVERY_AI_FAKE: '1' } : {}),
      ...origins?.env,
      ...(fcm ? fcmSettings() : {}),
    },
    dist,
  );
  const alerts: (Alert & { to: string })[] = [];
  const google = (async () =>
    Response.json({ access_token: 't', expires_in: 3600 })) as typeof fetch;
  const notifications = notificationsFeature(
    {
      accept: (o) => ({ endpoint: String(o.endpoint), keys: '' }),
      send: async (d, a) => {
        alerts.push({ ...a, to: d.endpoint });
        return 'sent';
      },
    },
    google,
  );
  const made = await createApp(
    config,
    [
      routes,
      auth,
      matches,
      boards,
      tables,
      publish,
      replay,
      moderation,
      archive,
      generate,
      stats,
      usage,
      discovery,
      flags,
      billingFeature,
      favorites,
      pictures,
      notifications,
      showcase,
      screening,
      ...(previewed ? [previews] : []),
      ...(fcm || screened ? [privacy] : []),
    ],
    {
      store: openStore(':memory:'),
      spawn,
      catalog: {
        list: async () => [...games.values()],
        get: async (slug) => games.get(slug) ?? null,
        rules: async (v) => byVersion.get(v)?.rules ?? built.rules(v),
        frame: async (v) => byVersion.get(v)?.frame ?? built.frame(v),
        icon: (v) => built.icon(v),
        data: built.data,
      },
    },
  );
  const { app, server, close } = made;
  const network = outage(server);
  await new Promise<void>((r) => server.listen(origins?.port ?? 0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const ranking = app.services.get(BOARDS);
  const play = app.services.get(MATCHES);
  const call = async (path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(url + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  type Who = Awaited<ReturnType<typeof signIn>>;
  const people = new Map<string, Promise<Who>>();
  const who = (name: string) => {
    if (!people.has(name))
      people.set(
        name,
        signIn({ ...made, url, call }, name.replace(/[^a-z0-9-]/g, '-'), {
          name,
          moderator: name === 'mod',
        }),
      );
    return people.get(name)!;
  };
  /** Plays moves in the player's daily match. */
  const moves = async (slug: string, name: string, list: unknown[]) => {
    const { id: player } = await who(name);
    const m =
      (await play.current(slug, player, true)) ??
      (await play.create({
        game: games.get(slug)!,
        seats: [{ player, name }],
        daily: true,
        solo: true,
      }));
    for (const move of list) {
      const r = await play.move(m.id, player, move);
      if (!r.ok) throw new Error(r.reason);
    }
  };
  const boardOf = (slug: string, id: string) =>
    games.get(slug)!.manifest.boards.find((b) => b.id === id)!;
  /** A judged board's round, open or not. */
  const roundAt = (slug: string, board: ManifestBoard, day: string) => {
    const rk = app.rankings.get(board.ranking);
    if (!isJudgedRanking(rk)) throw new Error('Not a judged board');
    return { rk, ref: { game: slug, board, period: periodKey(board.period, day)! } };
  };
  return {
    url,
    /** The first day of the latest round whose results are out. */
    finished(slug: string, board: string) {
      const def = boardOf(slug, board);
      if (!isJudged(def)) throw new Error('Not a judged board');
      return lastRound(def, Date.now())!.day;
    },
    billing: billingOf(app),
    /** Notifications sent to a device, as a browser receives them. */
    alerts: (to: string) => alerts.filter((a) => a.to === to).map((a) => message(a, url)),
    ...network,
    moves,
    add,
    dash: DASH,
    /** Packs and adds a game of a test's own. */
    async custom(source: string) {
      const q = createRulesQueue(spawn);
      const g = await packGame({ 'game.tsx': source }, kit, q).finally(() => q.close());
      byVersion.set(g.version, g);
      return put('custom', g);
    },
    /** Lets waiting players of a game carry on sooner than games may ask. */
    hasten(slug: string, seconds = 2) {
      games.get(slug)!.manifest = { ...games.get(slug)!.manifest, carryOn: seconds };
    },
    /** A separate copy of a first-party game. */
    async real(from: string) {
      const slug = `${from}-${++n}`;
      games.set(slug, { ...(await built.get(from))!, slug });
      return slug;
    },

    /** Does what publishing with `reset` does to boards and matches. */
    async reset(slug: string) {
      await app.store.tx(async () => {
        for (const b of games.get(slug)!.manifest.boards) await ranking.reset(slug, b.id);
        await play.unrank(slug);
      });
    },
    /** Does what deleting a maker's game does. */
    async remove(slug: string) {
      await app.store.tx(async () => play.drop(slug));
      games.delete(slug);
    },

    close,
    async cookie(name: string) {
      const [key, value] = (await who(name)).cookie.split('=');
      return { name: key, value, url };
    },
    id: async (name: string) => (await who(name)).id,
    /** Uses up the player's allowance for today, or `used` of it. */
    async exhaust(name: string, kind: Allowance = 'serverMatches', used = 1000) {
      await app.store.run(
        'INSERT OR REPLACE INTO billing_usage VALUES (?, ?, ?, ?)',
        (await who(name)).id,
        kind,
        platformDay(),
        used,
      );
    },
    /** Makes it look as though the player accepted earlier terms. */
    async outdate(name: string) {
      await rewrite({ app }, 'UPDATE players SET terms = -1 WHERE id = ?', (await who(name)).id);
    },
    async score(
      slug: string,
      board: string,
      name: string,
      value: number,
      day = platformDay(),
      ms = 1000,
    ) {
      const { id: player } = await who(name);
      await ranking.record({
        game: slug,
        match: 'seed',
        manifest: games.get(slug)!.manifest,
        day,
        durationMs: ms,
        entries: [{ board, seat: 0, kind: 'score', value, tiebreak: 0, player, name }],
      });
    },
    /** Approves every entry of a game for its showcase, as a moderator would. */
    async approve(slug: string) {
      const rows = await app.store.all<{ id: string }>(
        'SELECT id FROM board_entries WHERE game = ?',
        slug,
      );
      await ranking.oversight.review(
        rows.map((r) => r.id),
        true,
      );
      ranking.sharing.refresh();
    },
    /** Reports `author`'s entry of today as each of `by`, whose accounts are made older. */
    async report(slug: string, board: string, author: string, by: string[]) {
      const def = boardOf(slug, board);
      if (!isJudged(def)) throw new Error('Not a judged board');
      const entry = await ranking.sharing.idOf(slug, def, (await who(author)).id, platformDay());
      for (const name of by) {
        const { id, cookie } = await who(name);
        await rewrite({ app }, 'UPDATE players SET created = 0 WHERE id = ?', id);
        const target = { kind: 'entry', game: slug, board, entry };
        const r = await call('/api/reports', { target, reason: 'spam' }, { cookie });
        if (r.status !== 200) throw new Error(JSON.stringify(r.body));
      }
    },
    /** Puts any entry on a vote board. */
    async put(
      slug: string,
      board: string,
      name: string,
      entry: Json,
      more: { secret?: Json; group?: string; prompt?: Json; day?: string } = {},
    ) {
      const { day = platformDay(), ...rest } = more;
      const { id: player } = await who(name);
      const def = boardOf(slug, board);
      if (isJudged(def)) {
        const { rk, ref } = roundAt(slug, def, day);
        await rk.apply({
          ...ref,
          match: 'seed',
          durationMs: 1000,
          entries: [{ board, seat: 0, kind: 'votes', entry, ...rest, player, name }],
        });
        return;
      }
      await ranking.record({
        game: slug,
        match: 'seed',
        manifest: games.get(slug)!.manifest,
        day,
        durationMs: 1000,
        entries: [{ board, seat: 0, kind: 'votes', entry, ...rest, player, name }],
      });
    },
    /** Holds an author's entry for review, as screening does, even in a finished round. */
    async hold(slug: string, name: string, reason = 'harassment') {
      const { id } = await who(name);
      await app.store.run(
        'UPDATE board_entries SET hidden = 2 WHERE game = ? AND player = ?',
        slug,
        id,
      );
      await app.store.run(
        `INSERT INTO board_screening (entry, player, state, reasons, urgent, scores, model, at, closes)
         SELECT id, player, 'held', ?, 0, '{}', 'stand-in', at, 1 FROM board_entries WHERE game = ? AND player = ?`,
        JSON.stringify([reason]),
        slug,
        id,
      );
    },
    /** The link the author of an entry on a judged board shares. */
    async link(slug: string, board: string, name: string, day = platformDay()) {
      const def = boardOf(slug, board);
      if (!isJudged(def)) throw new Error('Not a judged board');
      const id = await ranking.sharing.idOf(slug, def, (await who(name)).id, day);
      if (!id) throw new Error('No such entry');
      return ranking.sharing.linkOf(id);
    },
    /**
     * Rates every entry the voter can, or the first `count`. On a judged board
     * the voter need not have entered, picks take the entry `value(i)` points
     * at, and `day` reaches a finished round.
     */
    async rate(
      slug: string,
      board: string,
      name: string,
      value: (i: number) => number,
      count = 99,
      day = platformDay(),
    ) {
      const { id: voter } = await who(name);
      const def = boardOf(slug, board);
      if (isJudged(def)) {
        const { rk, ref } = roundAt(slug, def, day);
        if (def.deal) {
          const dealt = await rk.choose(ref, voter, new Set());
          await rk.apply({
            ...ref,
            match: `seed-${voter}`,
            durationMs: 1000,
            dealtFrom: ref.period,
            entries: [
              {
                board,
                seat: 0,
                kind: 'votes',
                entry: null,
                player: voter,
                dealing: dealt.slice(0, count).map((d) => d.id),
                judged: dealt.map((_, i) => value(i)),
              },
            ],
          });
          await rk.settle();
          return;
        }
        for (let i = 0; i < count; i++) {
          const got = await rk.deal(ref, voter, { anyone: true, skip: new Set() });
          if (!got?.entries.length) return;
          const v = value(i);
          if (def.votes.style === 'pick')
            await rk.vote(ref, voter, got.entries[Math.abs(v) % got.entries.length].id, 1);
          else await rk.vote(ref, voter, got.entries[0].id, v);
        }
        return;
      }
      await sequential.forEach(
        (await ranking.sheet(slug, def, voter)).entries.slice(0, count),
        async (e, i) => {
          await ranking.vote(slug, def, voter, e.id, value(i));
        },
      );
    },
    content: (slug: string, content: Json, day = platformDay()) =>
      play.content.set(games.get(slug)!, day, content),
    archive: app.services.get(ARCHIVE),
    enter: (slug: string, name: string, line: string) => moves(slug, name, [['enter', line]]),
  };
}
