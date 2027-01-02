import { BINARY, defineMini, miniCourse } from 'zolvery';
import { earnsThrow, isInner, LAYOUT, race, SHELLS, STARTS, type State, sides } from './race';

export default defineMini<State>({
  scored: true,
  accent: 'sand',
  things: {
    safe: {
      about: ['nobody can be captured here'],
      aliases: ['safe square', 'crossed square', 'start'],
    },
    inner: { label: 'inner ring', aliases: ['inside', 'middle', 'center'] },
    capture: {
      about: ['sends it back to its start', 'gives another throw'],
      aliases: ['capture', 'hit', 'cut', 'kill'],
      icon: 'attack',
    },
  },
  view(s, ctx) {
    const c = race.course(s);
    const owners = sides(s.seats).map((k) => STARTS[k]);
    const shut = s.shut[ctx.me];
    return miniCourse(race, s, ctx, {
      layout: LAYOUT,
      turn: 'face',
      faces: BINARY,
      dice: { most: SHELLS },
      diceName: 'Cowrie shells',
      verb: 'throw',
      spot(sq) {
        const o = owners.indexOf(sq);
        if (o >= 0) return { tint: o, says: 'safe', thing: 'safe' };
        if (STARTS.includes(sq)) return { tint: 'accent', says: 'safe', thing: 'safe' };
        if (isInner(sq)) return { says: shut ? 'inner ring, shut' : 'inner ring', thing: 'inner' };
        return undefined;
      },
      tell: (m) => (m.hit.length ? { thing: 'capture' } : undefined),
      about: (m) => [
        m.hit.length > 0 && s.shut[m.owner] && 'opens your inner ring',
        !m.hit.length && earnsThrow(m.by) && 'you throw again',
        m.to < c.end(m.owner) && c.isSafe(c.squareAt(m.owner, m.to)) && 'safe there',
      ],
      news: (m) => (s.opened ? `{${m.seat}} opened the inner ring.` : undefined),
      goal: [
        shut ? 'your inner ring stays shut until you capture' : 'your inner ring is open',
        `first to bring ${s.pieces} pieces home wins`,
      ],
    });
  },
});
