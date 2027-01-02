// The short, drawn form of a target or of the cards a label names.
import {
  isCard,
  isRed,
  type PlayingCard,
  RANKS,
  rankLabel,
  type SUITS,
  suitOf,
} from '../play/cards';
import { SUIT_SHAPES } from '../play/suits';
import type { MiniDescription } from '../runtime/mini/describe';
import type { MiniFrame } from '../runtime/mini/layout';
import { targetsOf } from './targets';
import { cardsIn } from './words';

/** A playing card as it is drawn small. */
export interface CardLook {
  rank: string;
  /** The suit's outline on a 24px grid. */
  suit: string;
  red: boolean;
}

const lookOf = (c: PlayingCard): CardLook => ({
  rank: rankLabel(c),
  suit: SUIT_SHAPES[suitOf(c)],
  red: isRed(c),
});

const NAMED = 'ace two three four five six seven eight nine ten jack queen king'.split(' ');
const ORDER = [RANKS[12], ...RANKS.slice(0, 12)];
const SUITED: Record<string, (typeof SUITS)[number]> = {
  clubs: 'C',
  diamonds: 'D',
  hearts: 'H',
  spades: 'S',
};
const codeIn = (name: string) => {
  const [r, , s] = name.split(' ');
  return `${ORDER[NAMED.indexOf(r)]}${SUITED[s]}` as PlayingCard;
};

/** Splits a label around the playing cards it names, dropping "the" before each. */
export function cardsOf(label: string): (string | CardLook)[] {
  const out: (string | CardLook)[] = [];
  const re =
    /(?:\bthe\s+)?\b(?:ace|two|three|four|five|six|seven|eight|nine|ten|jack|queen|king|\d{1,2}) of (?:spades|hearts|diamonds|clubs)\b/gi;
  let at = 0;
  for (const m of label.matchAll(re)) {
    const [name] = cardsIn(m[0]);
    if (!name || !NAMED.includes(name.split(' ')[0])) continue;
    if (m.index > at) out.push(label.slice(at, m.index));
    out.push(lookOf(codeIn(name)));
    at = m.index + m[0].length;
  }
  if (at < label.length) out.push(label.slice(at));
  return out;
}

/** What is drawn on a target. */
export interface Look {
  card?: CardLook;
  die?: number;
  text?: string;
}

/** What is drawn on each target of a mini view that has something to draw. */
export function looksOf(frame: MiniFrame, desc: MiniDescription): Map<number, Look> {
  const out = new Map<number, Look>();
  if (!frame.shown) return out;
  for (const p of targetsOf(frame.shown, desc))
    for (const t of p.targets) {
      const named = cardsIn(t.label);
      if (t.kind === 'die' && t.face !== undefined) out.set(t.t, { die: t.face });
      else if (isCard(t.code) && t.name) {
        const own = cardsIn(t.name)[0];
        // A pile or a card with more to say keeps its words.
        if ((named.length === 1 && named[0] === own) || (t.kind === 'card' && t.guessed))
          out.set(t.t, { card: lookOf(t.code) });
      } else if (named.length === 1 && t.kind !== 'cell' && t.kind !== 'choice')
        out.set(t.t, { card: lookOf(codeIn(named[0])) });
      else if (t.text && t.kind !== 'cell') out.set(t.t, { text: t.text });
    }
  return out;
}
