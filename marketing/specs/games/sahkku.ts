import { video } from 'kit';
import { race, LAYOUT, KING, COURSE, recruits } from 'repo/games/sahkku/race';
import { tell, racing, stories, last, ours, steer } from './shared/jan1-board';
import type { M } from './shared/paced';

// The first seat goes after the king and uses him.
const choose = steer(race, (s, m) => (recruits(s, m) ? 20 : m.piece === KING && m.hit.length ? 15 : m.piece === KING && s.royal === 1 && s.spent.length ? 5 : 0));
const { match, shot } = racing(race, LAYOUT, { choose });
const real = (m: M) => m.mv[0] === 'move';
const hit = (m: M) => (real(m) ? last(m).hit.length : 0);
const wakes = (m: M) => real(m) && last(m).piece !== KING && !m.a.awake[last(m).piece];
const king = (m: M) => real(m) && m.b.royal === 1;
const royal = (m: M) => real(m) && last(m).piece === KING;
const tag = (m: M) => (real(m) ? `${last(m).by}:${COURSE.squareAt(m.seat, last(m).from)}>${COURSE.squareAt(m.seat, last(m).to)}${hit(m) ? 'X' + hit(m) : ''}${wakes(m) ? 'W' : ''}${king(m) ? 'K' : ''}${royal(m) ? 'R' : ''}` : m.mv[0]);
const fresh = (m: M) => !m.a.spent.length;
const whole = (ms: M[]) => ms.every(real) && fresh(ms[0]) && !ms[0].seat && ms.every((m) => !(m.seat && (hit(m) || king(m))));

export default video({
  hook: 'Land on the king and he joins your army',
  caption: 'In this Sámi chase game, an X on the dice wakes your soldiers and the king in the middle can change sides.',
  takes: { a: shot(998, 18, 2, { len: 4.4 }), b: shot(998, 34, 2, { len: 4.6 }), c: shot(998, -2, 2, { len: 5, tail: 1.3 }) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Throw an X to wake a soldier' },
    { take: 'b', from: 0, to: 'end', cap: 'Your new king captures a soldier' },
    { take: 'c', from: 0, to: 'end', cap: 'Take their last two soldiers to win' },
  ],
  find: {
    log: (s, seed) => tell(match, s, +seed, tag),
    story: (s, n = '1000') => stories(match, s, +n, tag, [
      [[2, 3], (ms) => {
        const [x, y] = ms;
        if (!whole(ms) || x.i < 8 || x.i > 30 || x.a.lord >= 0 || last(y).by === 1 || last(y).piece !== last(x).piece || king(x) || king(y) || !wakes(x) || y.seat || fresh(y) || wakes(y)) return 0;
        return (last(y).piece === last(x).piece ? 8 : 0) + hit(y) * 3 + last(y).by + x.a.awake.filter(Boolean).length * 0.4;
      }],
      [[2, 3], (ms) => {
        if (!whole(ms) || !ours(ms.slice(0, 2)) || fresh(ms[1])) return 0;
        const [x, y, z] = ms;
        if (king(x) && x.a.lord < 0 && !hit(x) && royal(y) && hit(y) && last(x).by > 1 && last(x).by < 4) return 6 + hit(y) * 5 + (z && royal(z) && !z.seat ? 1 + hit(z) * 5 : 0) + (z ? 0 : 1);
        return 0;
      }],
      [[2, 3], (ms) => {
        if (!whole(ms) || !hit(ms.at(-1)!)) return 0;
        const z = ms.at(-1)!;
        return ms.reduce((a, m) => a + hit(m), 0) * 6 + (ours(ms) ? 2 : 0) + (royal(z) ? 2 : 0) + (z.a.awake[last(z).hit[0]] ? 2 : 0) + race.scores(z.b)[0] * 0.3;
      }],
    ]),
  },
});
