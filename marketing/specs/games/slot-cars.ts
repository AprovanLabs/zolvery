import { video, type Take, type Cap } from 'kit';
import { toPad } from 'repo/packages/kit/src/play/pad';
import * as R from 'repo/games/slot-cars/race';

const reach = (c: Cap) => c.fev(() => {
  const el: any = [...document.querySelectorAll('*')].find((e) => Object.keys(e).some((k) => k.startsWith('__reactFiber')));
  for (let f = el[Object.keys(el).find((k) => k.startsWith('__reactFiber'))!]; f; f = f.return) {
    const v = f.memoizedProps?.value;
    if (v && typeof v.tick === 'function') { (window as any).run = v; return; }
  }
  throw new Error('no run');
});

type Driver = { d: number; v?: number; pace?: number; /** Stretches [from, to] in steps driven at another pace. */ push?: [number, number, number][]; crash?: number };
type Scene = { track: string; lap: number; cars: Driver[]; steps: number; tail?: number; thumb?: [number, number] };

/** Drives a stretch of race offline, one state per step. */
function drive(o: Scene) {
  const rnd: any = { next: () => 0.5 };
  const s = R.start(o.track, 8, o.cars.length, rnd), c = R.circuit(o.track), L = c.track.length;
  s.t = 1200;
  o.cars.forEach((k, i) => Object.assign(s.cars[i], { d: o.lap * L + k.d, v: k.v ?? 420 }));
  const gas = o.cars.map(() => true), since = o.cars.map(() => 0);
  const out = [structuredClone(s)];
  for (let t = 0; t < o.steps && !s.over; t++) {
    const inputs = o.cars.map((k, i) => {
      const car = s.cars[i], ahead = R.cellOf(c, car.d + car.v * 0.05);
      if (k.crash !== undefined && t >= k.crash && t < k.crash + 120) return toPad({ held: car.off === 0 });
      const pace = k.push?.find(([a, b]) => t >= a && t < b)?.[2] ?? k.pace ?? 1;
      const want = c.safe[ahead] * pace;
      since[i]++;
      const next = car.slip < (pace > 1.05 ? 0.6 : 0.5) && car.v < want;
      if (next !== gas[i] && since[i] > 3) { gas[i] = next; since[i] = 0; }
      return toPad({ held: gas[i] });
    });
    R.step(s, inputs, rnd);
    out.push(structuredClone(s));
  }
  return out;
}

/** Plays a stretch driven offline through the live view. The winning call sits lower, near the finish. */
function race(o: Scene): Take {
  const film = drive(o);
  return {
    open: { seed: 1, w: 480, h: 860, dpr: 3, count: o.cars.length, settings: { track: o.track }, css: o.tail ? '.z-arena-over{padding-top:40%}' : undefined },
    crop: '.z-arena-svg', pad: 6,
    async setup(c) {
      await reach(c);
      await c.click(c.btn(/^Start/).first(), { mark: false });
      await c.until(() => c.loc('.z-arena[data-live]').count());
      await c.fev((film: any[]) => {
        const w = window as any, r = w.run, tick = r.tick.bind(r);
        w.at = 0; w.go = false;
        r.many.delay(3000); r.many.delay = () => {};
        Object.assign(r.state, structuredClone(film[0]));
        r.tick();
        Object.assign(r.state, structuredClone(film[0]));
        r.tick = () => {
          if (!w.go) return false;
          if (w.at < film.length - 1) w.at++;
          const f = film[w.at];
          if (f.over) { r.state.cars[0].d = f.cars[0].d + 100; tick(); }
          Object.assign(r.state, structuredClone(f));
          return true;
        };
      }, film);
      await c.skip(200);
    },
    async play(c) {
      await c.fev(() => { (window as any).go = true; });
      let thumb: any = null, held = false;
      if (o.thumb) thumb = await c.fev(([x, y]: number[]) => {
        const t = (document.querySelector('.z-arena-svg > g') as any).getScreenCTM();
        return { x: t.a * x + t.c * y + t.e, y: t.b * x + t.d * y + t.f };
      }, o.thumb);
      await c.rec(film.length / 60, async () => {
        if (!thumb) return;
        // Show a held thumb while the car is mostly on the gas.
        const at = await c.fev(() => (window as any).at), near = film.slice(Math.max(0, at - 6), at + 7);
        const on = near.filter((f) => f.cars[0].gas).length > near.length / 2;
        if (on) c.finger(thumb.x, thumb.y, !held);
        held = on;
      });
      if (o.tail) { c.cue('good', 0.8); await c.rec(o.tail); }
    },
  };
}

const scenes: Record<string, Scene> = {
  a: { track: 'hook', lap: 1, steps: 246, thumb: [650, 415], cars: [{ d: -150, v: 480, pace: 1.02, push: [[35, 90, 1.15]] }, { d: -90, v: 480, pace: 0.98 }] },
  b: { track: 'kidney', lap: 3, steps: 246, cars: [{ d: 640, v: 400, pace: 1.03 }, { d: 720, v: 400, pace: 1, crash: 30 }] },
  c: { track: 'eight', lap: 7, steps: 400, tail: 1.3, cars: [{ d: 1200, pace: 1.03 }, { d: 1290, pace: 0.92 }, { d: 1150, pace: 0.97 }] },
};

/** A closer camera that follows Maya's car down the upright track. */
function follow(o: Scene, stop = 999) {
  const film = drive(o), c = R.circuit(o.track), total = film.length / 60 + (o.tail ?? 0) - 0.1;
  const y = (t: number) => {
    let sum = 0;
    for (let k = -20; k <= 20; k++) sum += 1 - c.track.at(film[Math.max(0, Math.min(film.length - 1, stop, t + k))].cars[0].d).x / R.W;
    return +(sum / 41).toFixed(3);
  };
  const cam: any[] = [{ at: 0, y: y(6), over: 0 }];
  for (let t = 6; t < film.length; t += 15) cam.push({ at: t / 60, y: y(t + 15), over: (0.25 * 4) / total });
  return { from: 0.1, to: 'end', aspect: 0.85, cam };
}

export default video({
  hook: 'Take a bend too fast and you fly off',
  caption: 'Slot car racing for up to four. Pick one of three tracks or race a new one every time.',
  takes: { a: race(scenes.a), b: race(scenes.b), c: race(scenes.c) },
  parts: [
    { take: 'a', ...follow(scenes.a, 110), cap: 'Hold down to speed up, let go to brake' },
    { take: 'b', ...follow(scenes.b, 130), cap: 'Pass the leader after they spin out' },
    { take: 'c', ...follow(scenes.c), cap: 'Catch up on the last lap and win' },
  ],
  find: {
    // How each staged stretch plays out.
    scenes() {
      for (const [k, o] of Object.entries(scenes)) {
        const f = drive(o);
        console.log(k, (f.length / 60).toFixed(1), 'winner', f.at(-1)!.winner);
        for (let t = 0; t < f.length; t += 30) console.log(' ', t, f[t].cars.map((c) => `${Math.round(c.d)} v${Math.round(c.v)} s${c.slip.toFixed(2)}${c.off ? ' OFF' : ''}${c.gas ? ' g' : ''}`).join(' | '));
        console.log('  max slip', Math.max(...f.map((s) => s.cars[0].slip)), 'offs', o.cars.map((_, i) => f.findIndex((s) => s.cars[i].off > 0)));
      }
    },
  },
});
