// Runs in the browser: plays a first-party game in its real frame and records,
// at a few turns, what mini mode offers and what the frame shows.
import { manifestFor, mountFrame } from '@aprovan/patchwork/host';
import { locateBridge, type Sighting } from 'zolvery/locate/bridge';
import * as R from 'zolvery/runtime';

export interface Sample {
  frame: R.MiniFrame;
  names: string[];
  seen: Sighting;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs rules in the script that drives this page. */
function executor(): R.Executor {
  const ids = new Map<string, number>();
  const run = (window as any).runRules as (id: number, p: string, args: string) => Promise<string>;
  return {
    async run(p, args) {
      const known = ids.get(p);
      const id = known ?? ids.size;
      ids.set(p, id);
      return JSON.parse(await run(id, known === undefined ? p : '', JSON.stringify(args)));
    },
  };
}

async function next(rules: R.Rules, m: R.Manifest, host: R.LocalHost, f: R.MiniFrame, i: number) {
  const offered = R.miniMoves(f.shown);
  if (offered.length && !(m.hasBot && i % 3 === 2)) return offered[(i * 7 + 3) % offered.length];
  if (m.hasBot) {
    const move = await rules.call('bot', { match: host.match, seat: f.me, strength: 'medium' });
    if (move) return move;
  }
  if (offered.length) return offered[(i * 7 + 3) % offered.length];
  const names = host.match.seats.map((s) => s.name);
  for (const a of R.describeMini(f, { names }).actions) {
    if (a.kind === 'range') return R.miniInputMove(f.shown, a, a.min);
    if (a.kind !== 'enter' && a.kind !== 'pick') continue;
    const n = a.targets.length;
    const count = a.kind === 'enter' ? a.max! : Math.max(1, a.min!);
    const input = Array.from({ length: count }, (_, k) => a.targets[(i * 5 + k * 3) % n]);
    const move = R.miniInputMove(f.shown, a, input);
    if (move) return move;
  }
  return null;
}

async function survey(
  g: { slug: string; version: string; manifest: R.Manifest; data?: boolean },
  most: number,
) {
  const m = g.manifest;
  const program = await (await fetch(`/g/${g.version}/rules.js`)).text();
  const load = g.data
    ? async (k: string) => {
        const r = await fetch(`/g/${g.version}/data/${k}.json`);
        return r.ok ? r.json() : null;
      }
    : null;
  const rules = R.sandboxRules(executor(), program, load ?? undefined);
  const count = R.seatsFor(m, 2);
  const names = ['Maya', 'Theo', 'Priya', 'Sam', 'June', 'Omar', 'Lena', 'Kai'];
  const host = await R.createLocalHost(
    rules,
    m,
    {
      seed: await R.deriveSeed('zolvery-voice-survey', g.slug, '1'),
      day: '2027-01-01',
      seats: Array.from({ length: count }, (_, i) => ({
        name: names[i % names.length],
        bot: i ? 'medium' : null,
      })),
      settings: R.resolveSettings(m.settings, {}),
      daily: false,
    },
    { botDelayMs: 0 },
  );
  const unsent = R.draftsFor(host, { read: () => [], write: () => {} });
  const inputs = () =>
    unsent.inputs(
      R.withLandscape(
        R.withPreferences(host.get() as unknown as Record<string, unknown>, {
          speed: 'fast',
          sound: false,
          hurry: true,
        }),
        false,
      ),
    );
  let failed = '';
  let frame: ReturnType<typeof mountFrame> | undefined;
  const where = locateBridge(
    R.roomBridge(
      R.tiltBridge(
        R.soundBridge(
          R.preferBridge(unsent.bridge(R.dataBridge(R.bridgeFor(host), load)), () => {}),
          () => {},
        ),
        () => 'none',
      ),
      () => innerHeight,
      () => true,
    ),
    (t) => frame?.reveal(t),
  );
  frame = mountFrame({
    target: document.body,
    src: `/f/${g.version}`,
    title: m.name,
    manifest: manifestFor(m.name, [R.BRIDGE_NAMESPACE]),
    inputs: inputs(),
    call: where.call,
    onResize: (h) => {
      frame!.iframe.style.height = `${h}px`;
    },
    onError: (e) => {
      failed = String(e);
    },
    onStop: (e) => {
      failed = String(e);
    },
  });
  host.subscribe(() => {
    unsent.follow();
    frame!.update(inputs());
  });
  await frame.ready;
  const out: Sample[] = [];
  for (let i = 0; i < most * 3 && out.length < most; i++) {
    for (let k = 0; k < 100 && !host.get().result && !host.get().turn.includes(0); k++)
      await wait(50);
    const o = host.get();
    if (o.result || !o.turn.includes(0)) break;
    const { frame: f } = await R.observedMini(rules, m, o, { voice: true });
    if (i % 3 === 0 || i === 1) {
      await wait(i ? 250 : 400);
      const look = async () => {
        const got = await where.side.look(3000);
        if (!got) throw new Error(failed || 'The frame did not answer');
        return got;
      };
      // Waits for animations to settle, so both sides show the same moment.
      let seen = await look();
      for (let k = 0; k < 8; k++) {
        await wait(200);
        const again = await look();
        const same = JSON.stringify(again) === JSON.stringify(seen);
        seen = again;
        if (same) break;
      }
      if (host.get().seq === o.seq) out.push({ frame: f, names: o.seats.map((s) => s.name), seen });
    }
    const move = await next(rules, m, host, f, i);
    if (!move || !(await host.move(move)).ok) break;
  }
  return out;
}

Object.assign(window, { survey });
