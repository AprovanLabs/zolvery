// Capture harness: mounts a real game frame with the kit's own host and bridges.
// It lets capture scripts choose names, seeds, daily content, and drive moves.
import { manifestFor, mountFrame } from '@aprovan/patchwork/host';
import * as R from 'zolvery/runtime';

import { config as setup, executor } from './setup';

const W = window as any;

W.open = async (o: any) => {
  const g = o.game;
  const m = g.manifest;
  const program = await (await fetch(g.rules)).text();
  const exec = executor();
  const load = g.data ? async (k: string) => { const r = await fetch(`/g/${g.version}/data/${k}.json`); return r.ok ? r.json() : null; } : null;
  const base = R.sandboxRules(exec as any, program, load ?? undefined);
  const bots = [o.autopilot, ...Array((o.count ?? 2) - 1).fill(o.level ?? 'medium')];
  const adv = (match: any, k: number) => base.call('advance', { match, inputs: Array.from({ length: k }, () => []), bots } as any) as Promise<any>;
  let found: any = null;
  // `script` is the whole move log. Opponents follow it after the replayed part.
  // `hold` makes opponents wait for the capture script to release each move with `cap.bot(move)`.
  let played = 0;
  const scripted = (seat: number) => { const l = o.script?.[played]; return l && l.seat === seat ? l.move : null; };
  const held: any[] = []; let release: any = null;
  const rules: any = {
    ...base,
    replay: o.script || o.after ? undefined : base.replay,
    async call(op: string, a: any) {
      if (op === 'bot' && scripted(a.seat)) return scripted(a.seat);
      if (op === 'bot' && o.hold && a.seat !== 0) {
        if (!held.length) await new Promise((r) => (release = r));
        return held.shift();
      }
      let r: any = await (base.call as any)(op, a);
      if (op === 'move' && r.ok) played++;
      if (op === 'move' && r.ok && o.after?.[a.move[0]]) r = { ...r, match: { ...r.match, state: { ...r.match.state, ...o.after[a.move[0]] } } };
      if (op !== 'start') return r;
      // `people` starts the match as a table of people would, though the host plays the other seats.
      if (o.people) { r = await (base.call as any)(op, { ...a, seats: a.seats.map((x: any) => ({ ...x, bot: null })) }); r = { ...r, seats: r.seats.map((x: any, i: number) => ({ ...x, bot: a.seats[i].bot })) }; }
      if (o.seek) {
        // Play ahead in the simulation until seat 0 scores, then start `lead` seconds before.
        const rate = m.realtime.rate, hist: any[] = [r];
        let hits = 0;
        for (let i = 0; i < 800 && !r.result; i++) {
          const nx = await adv(r, 15);
          if (!nx.state.scores) throw new Error('seek needs state.scores');
          if (nx.state.scores[0] > r.state.scores[0]) {
            const gain = nx.state.scores[0] - r.state.scores[0];
            const back = Math.round(((o.seek.lead ?? 3) * rate) / 15);
            // `within: [min, max]` keeps only scores where the ball stayed in that x range.
            const inside = !o.seek.within || hist.slice(-back).every((h) => h.state.ball.x >= o.seek.within[0] && h.state.ball.x <= o.seek.within[1]);
            // `close` keeps only scores that leave the two sides within that many points.
            const [us, them] = nx.state.scores, close = o.seek.close === undefined || Math.abs(us - them) <= o.seek.close;
            if (inside && close && nx.step >= (o.seek.min ?? 0) * rate && (!o.seek.call || nx.state.call === o.seek.call) && gain >= (o.seek.gain ?? 1) && ++hits > (o.seek.skip ?? 0)) {
              found = { at: nx.step, call: nx.state.call, gain };
              r = hist[Math.max(0, hist.length - back)];
              found.lead = (found.at - r.step) / rate;
              break;
            }
          }
          r = nx; hist.push(r);
        }
        if (!found) throw new Error('no score found');
      }
      if (o.patch) r = { ...r, state: { ...r.state, ...o.patch } };
      return r;
    },
  };
  const cfg = await setup(o.slug, m, o);
  let delay = o.hold ? 1 : (o.botDelay ?? 700);
  const host = await R.createLocalHost(rules, m, cfg, {
    botDelayMs: () => delay,
    replay: o.replay,
    onError: (e) => console.error('rules', e.message),
  });
  // Show opponents as people.
  let raw: any = null, shown: any = null;
  const view = () => {
    const r = host.get();
    if (r !== raw) {
      raw = r;
      shown = { ...r, seats: r.seats.map((s: any) => ({ ...s, bot: false })) };
      if (r.run && o.autopilot && r.run.bots) shown.run = { ...r.run, bots: r.run.bots.map((b: any, i: number) => (i === 0 ? o.autopilot : b)) };
    }
    return shown;
  };
  const wrapped: any = {
    id: 'cap',
    get: view,
    subscribe: (l: any) => host.subscribe(l),
    move: (mv: any) => host.move(mv),
    close: () => host.close(),
    run: host.run,
  };
  const store = new Map<string, any>();
  if (o.drafts) store.set('cap.0', o.drafts);
  const unsent = R.draftsFor(wrapped, { read: (k) => store.get(k) ?? [], write: (k, d) => store.set(k, d) });
  const inputs = () => unsent.inputs(R.withLandscape(R.withPreferences(view(), { speed: o.speed ?? 'fast', sound: true, ...(o.auto !== undefined ? { auto: o.auto } : {}) }), !!o.landscape));
  const sounds: any[] = [];
  W.sounds = sounds;
  const bridge = R.roomBridge(
    R.tiltBridge(
      R.soundBridge(R.preferBridge(unsent.bridge(R.dataBridge(R.bridgeFor(wrapped), load)), () => {}), (b) => {
        if (b.play.length || b.loops) sounds.push({ f: W.frameNo ?? -1, ...b });
      }),
      () => o.tilt ?? 'none',
    ),
    () => o.room ?? innerHeight,
    () => o.portrait ?? innerHeight > innerWidth,
  );
  const target = document.getElementById('stage')!;
  const frame = mountFrame({
    target, src: g.frame, title: m.name,
    manifest: manifestFor(m.name, [R.BRIDGE_NAMESPACE]),
    inputs: inputs(), call: bridge as any,
    onResize: (h) => { frame.iframe.style.height = `${h}px`; },
    onError: (e) => console.error('frame', e),
    onStop: (e) => console.error('stop', e),
  });
  host.subscribe(() => { unsent.follow(); frame.update(inputs()); });
  W.cap = {
    host, rules, manifest: m, game: g, found,
    get moved() { return played; },
    bot(mv: any) { held.push(mv); release?.(); release = null; },
    setDelay: (d: number) => (delay = d),
    tilt: (w: any) => frame.reveal(R.tiltNotice(w)),
    async suggest(strength = 'hard', seat = 0) { if (scripted(seat)) return scripted(seat); return rules.call('bot', { match: host.match, seat, strength } as any); },
    async auto(strength = 'hard') {
      const mv = await W.cap.suggest(strength, host.get().me ?? 0);
      if (!mv) return null;
      const r = await host.move(mv);
      return { mv, r };
    },
  };
  await frame.ready;
  frame.iframe.focus();
  return m;
};
