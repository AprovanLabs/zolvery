import { defineMini, miniCourse } from 'zolvery';
import {
  colorOf,
  FLIGHT,
  flew,
  LANDING,
  layoutOf,
  quarters,
  race,
  type State,
  TRACK,
} from './race';

export default defineMini<State>({
  scored: true,
  accent: 'sky',
  things: {
    flight: {
      about: ['flies straight across the board'],
      aliases: ['fly', 'flight', 'shortcut', 'fly across'],
      icon: 'move',
    },
    leap: { about: ['leaps four squares ahead'], aliases: ['leap', 'jump', 'hop'], icon: 'move' },
    capture: {
      about: ['sends it back to its hangar'],
      aliases: ['capture', 'hit', 'shoot down', 'bump'],
      icon: 'attack',
    },
    launch: { aliases: ['launch', 'take off', 'enter'], icon: 'up' },
  },
  view(s, ctx) {
    const c = race.course(s);
    const seats = quarters(s.seats);
    return miniCourse(race, s, ctx, {
      layout: layoutOf(s.seats),
      turn: 'face',
      links: c.routes.map((r) => [r[FLIGHT], r[LANDING]] as const),
      dice: { most: 1, total: false },
      words: { one: 'plane', base: 'hangar', enter: 'Launch' },
      piece: (seat) => ({ seat, art: 'plane' }),
      spot(sq) {
        const seat = seats.indexOf(colorOf(sq));
        if (seat < 0) return undefined;
        if (sq >= TRACK) return { tint: seat, says: 'home lane' };
        if (c.routes[seat][FLIGHT] === sq) return { tint: seat, mark: 'star', says: 'flight' };
        return { tint: seat, says: seat === ctx.me ? 'your color' : undefined };
      },
      tell: (m) =>
        m.hit.length
          ? { thing: 'capture' }
          : flew(m.land, m.to)
            ? { thing: 'flight' }
            : m.to !== m.land
              ? { thing: 'leap' }
              : m.from < 0
                ? { thing: 'launch' }
                : undefined,
      about: (m) => [
        m.hit.length > 0 && flew(m.land, m.to) && 'flies across the board',
        m.by === 6 && 'you roll again',
      ],
      news: (m) => (flew(m.land, m.to) && !m.hit.length ? `{${m.seat}} flew across.` : undefined),
      goal: [`first to bring ${s.planes} planes home wins`, 'a 5 or 6 launches a plane'],
    });
  },
});
