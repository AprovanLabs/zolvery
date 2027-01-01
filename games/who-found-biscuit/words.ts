// How witnesses put what they saw.
import { type Case, NAMES, type Statement } from './case';
import { ground, KINDS } from './parks';

export const nameOf = (c: Case, i: number) => NAMES[c.cast[i]];
export const placeName = (c: Case, x: number) => KINDS[ground(c.park).places[x].kind].name;
const at = (c: Case, x: number) => KINDS[ground(c.park).places[x].kind].at;
/** "the orchard" from "in the orchard". */
export const the = (c: Case, x: number) => at(c, x).replace(/^\w+ /, '');

const COUNT = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
export const paths = (n: number) => `${COUNT[n] ?? n} ${n === 1 ? 'path' : 'paths'}`;

/** A statement in pieces, with witnesses as numbers. */
export function phrase(c: Case, k: number): (string | number)[] {
  const s: Statement = c.said[k];
  const [a, b] = s.of;
  const alt = (c.cast[s.by] + k + (typeof c.park === 'number' ? c.park : c.park.length)) % 2 === 1;
  switch (s.says) {
    case 'at':
      return [`I was ${at(c, a)}.`];
    case 'notAt':
      return [alt ? `I can promise I wasn't ${at(c, a)}.` : `I wasn't ${at(c, a)}.`];
    case 'either':
      return [`I was either ${at(c, a)} or ${at(c, b)}.`];
    case 'alone':
      return [alt ? 'I had my spot all to myself.' : 'Nobody else was in my spot.'];
    case 'company':
      return [alt ? "I wasn't on my own." : 'I had company in my spot.'];
    case 'bench':
      return [alt ? 'I sat on a bench in my spot.' : 'There was a bench in my spot.'];
    case 'noBench':
      return [alt ? 'My spot had no bench to sit on.' : 'There was no bench in my spot.'];
    case 'deadEnd':
      return ['Only one path led into my spot.'];
    case 'crossroads':
      return ['Three or more paths met at my spot.'];
    case 'beside':
      return [`My spot was one path from ${the(c, a)}.`];
    case 'fromDog':
      return [
        a === 1 && alt ? 'I heard barking one path away.' : `Biscuit was ${paths(a)} from me.`,
      ];
    case 'with':
      return alt ? [a, ' and I were chatting in the same spot.'] : ['I was with ', a, '.'];
    case 'apart':
      return alt ? [a, " wasn't in my spot."] : ["I wasn't with ", a, '.'];
    case 'next':
      return alt ? ['I waved to ', a, ', one path away.'] : [a, ' was one path from me.'];
    case 'twoAway':
      return [a, ' was exactly two paths from me.'];
    case 'north':
      return ['I was farther north than ', a, '.'];
    case 'south':
      return ['I was farther south than ', a, '.'];
    case 'east':
      return ['I was farther east than ', a, '.'];
    case 'west':
      return ['I was farther west than ', a, '.'];
    case 'closer':
      return ['I was closer to Biscuit than ', a, ' was.'];
    case 'farther':
      return ['I was farther from Biscuit than ', a, ' was.'];
    case 'level':
      return [a, ' and I were in different spots, equally far from Biscuit.'];
    case 'nearer':
      return ['I was closer to ', a, ' than to ', b, '.'];
  }
}

export const sentence = (c: Case, k: number) =>
  phrase(c, k)
    .map((p) => (typeof p === 'number' ? nameOf(c, p) : p))
    .join('');

/** A whole statement with its speaker, for screen readers. */
export const spoken = (c: Case, k: number) => `${nameOf(c, c.said[k].by)}: ${sentence(c, k)}`;
