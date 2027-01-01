import { defineMini, miniCourse } from 'zolvery';
import { isLane, LAP, layoutOf, quarterOf, quarters, race, type State } from './race';

export default defineMini<State>({
  scored: true,
  accent: 'sea',
  things: {
    barrier: {
      about: ["opponents can't pass it"],
      aliases: ['barrier', 'block', 'blob', 'stack', 'pair up'],
      icon: 'defend',
    },
    capture: {
      about: ['sends it back to harbor'],
      aliases: ['capture', 'sink', 'knock off', 'hit'],
      icon: 'attack',
    },
    launch: { aliases: ['launch', 'bring out', 'enter', 'leave harbor'], icon: 'move' },
  },
  view(s, ctx) {
    const seats = quarters(s.seats);
    return miniCourse(race, s, ctx, {
      layout: layoutOf(s.seats),
      turn: 'face',
      words: { base: 'harbor', enter: 'Launch' },
      spot(sq) {
        const seat = seats.indexOf(quarterOf(sq));
        if (seat < 0) return undefined;
        return { tint: seat, says: isLane(sq) ? 'home lane' : 'doorstep' };
      },
      tell: (m) =>
        m.hit.length
          ? { thing: 'capture' }
          : m.joins && m.to < LAP
            ? { thing: 'barrier' }
            : m.from < 0
              ? { thing: 'launch' }
              : undefined,
      about: (m) => [
        m.owner !== ctx.me && "moves your partner's piece",
        s.dice.includes(6) && 'the six earns another roll',
      ],
      goal: [
        s.seats === 4
          ? `first team to bring ${s.pieces * 2} pieces home wins`
          : `first to bring ${s.pieces} pieces home wins`,
        s.seats === 4 && `{${(ctx.me + 2) % 4}} is your partner`,
        'a six launches a piece',
      ],
    });
  },
});
