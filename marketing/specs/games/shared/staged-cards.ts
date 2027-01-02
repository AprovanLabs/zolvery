// Stages one moment of a card game: a set position and the moves that follow, filmed with `film()`.
import { type Shot, film } from './cards';

/** Splits "AS KH 2D" into cards. */
export const cards = (s: string): any[] => s.split(' ').filter(Boolean);

/** The cards of a deck left over once `used` are dealt, in a fixed shuffle. */
export function rest(used: string[], ranks = 'A23456789TJQK'): any[] {
  const deck = [...'SHCD'].flatMap((s) => [...ranks].map((r) => r + s));
  const twice = used.filter((c, i) => used.indexOf(c) !== i), odd = used.filter((c) => !deck.includes(c));
  if (twice.length || odd.length) throw new Error('misdealt: ' + [...twice, ...odd]);
  return deck.filter((c) => !used.includes(c)).map((c, i) => [((i + 7) * 2654435761) % 4294967296, c] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
}

/** The whole table, without the line of help under it. */
export const table = { crop: ['.z-seats', '.z-table', '.z-hand'], css: '.z-status{display:none!important}', lead: 0.35, tail: 0.2 };

let made = 0;

/**
 * A shot of `moves` played from the state `deal` returns. The first `skip` moves happen before filming.
 * With `seek`, `patch` keeps the seat a seed opens with, so a seed is sought that opens on the scene's turn.
 */
export function scene(deal: (s: any) => any, moves: any[], o: Partial<Shot> & { skip?: number; seek?: boolean } = {}): Shot {
  const { skip = 0, seek, ...more } = o;
  return {
    from: seek ? undefined : ++made,
    seeds: 1, max: moves.length,
    patch: (s: any) => structuredClone(deal(s)),
    choose: (_: any, __: number, i: number) => moves[i],
    rate: (e) => (e.i === skip ? [1, skip, moves.length - skip] : 0),
    ...more,
  };
}

async function seeded(s: any, cfg: any, o: Shot, k: number): Promise<Shot> {
  if (o.from !== undefined) return o;
  for (let from = 200 * (k + 1); from < 200 * (k + 2); from++) {
    const m = await s.start({ level: 'easy', ...cfg.open, ...o.open, seed: from });
    if (m.turn.length === 1 && m.turn[0] === o.patch(m.state).turn) return { ...o, from };
  }
  throw new Error('no seed opens on that turn');
}

/** Takes for every scene. */
export const takes = (cfg: any, shots: Record<string, Shot>) => {
  const shot = film(cfg);
  return Object.fromEntries(Object.entries(shots).map(([name, o], k) => {
    let t = shot(o);
    if (o.from !== undefined) return [name, t];
    return [name, {
      open: t.open,
      prepare: async (s: any, open: any) => { t = shot(await seeded(s, cfg, o, k)); return t.prepare!(s, open); },
      setup: (c: any) => t.setup!(c),
      play: (c: any) => t.play!(c),
    }];
  }));
};

/** Prints how each scene plays out. */
export const look = (cfg: any, shots: Record<string, Shot>) => async (s: any) => {
  for (const [k, [name, o]] of Object.entries(shots).entries()) {
    const { from } = await seeded(s, cfg, o, k);
    const m = await s.start({ level: 'easy', ...cfg.open, ...o.open, seed: from });
    Object.assign(m.state, o.patch(m.state));
    const r = await s.play(m, undefined, o.max, (m: any, seat: number, i: number) => o.choose(m.state, seat, i));
    console.log(name, 'seed', from, r.log.map((l: any) => l.seat + ':' + JSON.stringify(l.move)).join(' '));
    console.log('  ', JSON.stringify(r.match.result), JSON.stringify(r.match.state).slice(0, 1200));
  }
};

/** Crops from the seats down to the lowest card in hand, leaving out room the hand keeps spare. */
export const snug = (extra = 0) => async (c: any) => c.around(['.z-seats', '.z-table', ...(await c.loc('.z-hand [data-card]').all())], 12, extra);
