import { defineMini, miniCourse } from 'zolvery';
import { LAYOUT, race, type State } from './race';

export default defineMini<State>({
  scored: true,
  accent: 'clay',
  things: {
    stack: {
      about: ['stacks never split', 'gives another roll'],
      aliases: ['stack', 'join', 'pile up', 'build'],
      icon: 'build',
    },
    capture: {
      about: ['sends them back to the start', 'gives another roll'],
      aliases: ['capture', 'flatten', 'knock out', 'kill'],
      icon: 'attack',
    },
  },
  view(s, ctx) {
    return miniCourse(race, s, ctx, {
      layout: LAYOUT,
      look: 'dots',
      words: { one: 'coin', square: 'space' },
      spot: (sq) => (sq === 0 ? { mark: 'left', says: 'start' } : undefined),
      tell: (m) =>
        m.hit.length
          ? { thing: 'capture' }
          : m.joins
            ? { thing: 'stack', value: m.size + m.joins }
            : undefined,
      goal: [
        `first to bring ${s.coins} coins home wins`,
        `no stack may hold more than ${s.coins - 1} coins`,
        s.seats === 4 && `{${(ctx.me + 2) % 4}} is your partner`,
      ],
    });
  },
});
