// Mini views of games of attack and defense.
import type { Move, Seat } from '../api';
import {
  type Bout,
  boutTargets,
  isOpenBout,
  seatsInPlay,
  shedOrdinal,
  shedPlace,
} from '../play/bouts';
import { cardName, type PlayingCard } from '../play/cards';
import type {
  MiniA11y,
  MiniCard,
  MiniContext,
  MiniMove,
  MiniPart,
  MiniPile,
  MiniPlayer,
} from './types';

/** The most cards a mini hand shows. */
const HAND = 40;

/**
 * The attacks on a table, the hand, and the moves that answer them. A card
 * that beats one attack plays with one tap. A card that beats several asks
 * which attack next.
 */
export function miniBouts<T extends string = PlayingCard>(
  ctx: Pick<MiniContext, 'myTurn' | 'result'> & { watching?: boolean },
  o: {
    hand: readonly T[];
    bouts: readonly Bout<T>[];
    /** Whether `card` beats `attack`. Without it or `defend`, the hand only shows. */
    can?: (card: T, attack: T, index: number) => boolean;
    defend?: (card: T, index: number) => Move;
    /** The move that attacks with `card`, or null when it can't. */
    attack?: (card: T) => Move | null;
    /** Words before the card in an attack's label. Defaults to `Attack with`. */
    verb?: string;
    /** Draws a card of your own deck. */
    face?: (card: T) => MiniCard;
    /** Names a card of your own deck mid-sentence. */
    name?: (card: T) => string;
    /** More facts about playing `card`. */
    about?: (card: T) => MiniA11y['about'];
    /** The most attacks shown at once. */
    most?: number;
    /** The most cards the hand holds. */
    holds?: number;
    /** Draws each attack alone, with no room for a defense. */
    single?: boolean;
    /** Draws the hand as square tiles. */
    tiles?: boolean;
    /** Shows whose attack each is. */
    tags?: boolean;
    /** Fades attacks that are over. */
    past?: boolean;
    /** Piles shown before the attacks, such as the stock. */
    before?: MiniPile[];
    label?: string;
  },
): { parts: MiniPart[]; moves: MiniMove[] } {
  const face = o.face ?? ((c: T) => c as MiniCard);
  const name = o.name ?? ((c: T) => `the ${cardName(c as PlayingCard).toLowerCase()}`);
  const before = o.before ?? [];
  const piles: MiniPile[] = o.bouts.map((b, i) => {
    const open = isOpenBout(b);
    const cards: MiniCard[] = b.attack == null ? [] : [face(b.attack)];
    if (!open) cards.push(b.hidden ? { back: true } : face(b.defense!));
    const attack = b.attack == null ? '' : name(b.attack);
    const defense = open ? '' : b.hidden ? 'a face-down card' : name(b.defense!);
    const said = o.single
      ? attack || defense
      : open
        ? `${attack}, not beaten yet`
        : attack
          ? `${attack}, beaten by ${defense}`
          : defense;
    const seat = b.by ?? b.foe;
    return {
      id: `b${i}`,
      ...(o.single ? { card: cards[0] } : { cards, fan: true }),
      ...(o.tags && seat !== undefined ? { seat } : {}),
      ...(o.past ? { dim: true } : {}),
      a11y: {
        label: said[0].toUpperCase() + said.slice(1),
        about: [b.by !== undefined && `played by {${b.by}}`],
      },
    };
  });
  if (!piles.length) piles.push({ id: 'none', card: null, a11y: 'No attacks yet' });

  const live = ctx.myTurn && !ctx.result && !ctx.watching;
  const offers = (c: T) => {
    const hit = live && o.can && o.defend && !o.past ? boutTargets(o.bouts, c, o.can) : [];
    const hitMove = live && o.attack ? o.attack(c) : null;
    return { hit, hitMove };
  };
  // A hand too long to show keeps the cards that can be played.
  let hand = o.hand.slice();
  if (hand.length > HAND) {
    const kept = new Set<number>();
    hand.forEach((c, k) => {
      const { hit, hitMove } = offers(c);
      if (kept.size < HAND && (hit.length || hitMove)) kept.add(k);
    });
    hand.forEach((_, k) => {
      if (kept.size < HAND) kept.add(k);
    });
    hand = hand.filter((_, k) => kept.has(k));
  }

  const moves: MiniMove[] = [];
  const offered = new Set<T>();
  hand.forEach((c, k) => {
    const at = `hand:${k}`;
    // Copies of one card are the same move.
    if (offered.has(c)) return;
    offered.add(c);
    const { hit, hitMove } = offers(c);
    if (!hit.length && !hitMove) return;
    const about = (o.about?.(c) ?? []).filter(Boolean).slice(0, 5);
    for (const i of hit) {
      const a11y: MiniA11y = {
        label: `Beat ${name(o.bouts[i].attack!)} with ${name(c)}`,
        icon: 'defend',
        about,
      };
      const move = o.defend!(c, i);
      moves.push(
        hit.length === 1
          ? { to: at, move, a11y }
          : { from: at, to: `table:b${i}`, ask: 'Choose the card to beat', move, a11y },
      );
    }
    if (hitMove && !hit.length)
      moves.push({
        to: at,
        move: hitMove,
        a11y: {
          label: `${o.verb ?? 'Attack with'} ${name(c)}`,
          icon: o.single ? 'card' : 'attack',
          about,
        },
      });
  });

  const parts: MiniPart[] = [
    {
      a11y: o.label ?? (o.past ? 'Last attacks' : 'Attacks'),
      table: {
        look: o.single ? 'spread' : 'row',
        piles: [...before, ...piles],
        most: Math.min(24, before.length + Math.max(1, o.most ?? piles.length)),
        ...(o.single ? {} : { deep: 2 }),
      },
    },
  ];
  if (!ctx.watching)
    parts.push({
      a11y: 'Your hand',
      hand: {
        cards: hand.map(face),
        most: Math.min(HAND, o.holds ?? hand.length),
        ...(o.tiles ? { look: 'tiles' as const } : {}),
      },
    });
  return { parts, moves };
}

/**
 * A slim row of opponents with the cards each holds, for games where players
 * go out. `tag` replaces the count of a seat still in play, and `about` adds
 * a fact about it.
 */
export function miniShed(
  ctx: Pick<MiniContext, 'me'> & { watching?: boolean },
  left: readonly number[],
  out: readonly Seat[],
  o: {
    unit?: string;
    tag?: (seat: Seat) => string | undefined;
    about?: (seat: Seat) => string | false | undefined;
    turn?: Seat | null;
  } = {},
): MiniPart {
  const unit = o.unit ?? 'card';
  const order = ctx.watching
    ? seatsInPlay(left.length, [], ctx.me)
    : seatsInPlay(left.length, [ctx.me], ctx.me + 1);
  const players = order.map((seat): MiniPlayer => {
    const n = left[seat];
    const place = shedPlace(out, seat);
    if (place)
      return {
        seat,
        tag: shedOrdinal(place),
        out: true,
        a11y: `{${seat}} got out ${shedOrdinal(place)}`,
      };
    return {
      seat,
      tag: o.tag?.(seat) ?? `${n} ${unit}${n === 1 ? '' : 's'}`,
      ...(o.turn === seat ? { on: true } : {}),
      a11y: {
        label: `{${seat}} {${seat}:have|has} ${n} ${unit}${n === 1 ? '' : 's'}`,
        about: [o.about?.(seat)],
      },
    };
  });
  return {
    optional: true,
    a11y: ctx.watching ? 'Players' : 'Opponents',
    roster: { players, look: 'strip', most: players.length },
  };
}
