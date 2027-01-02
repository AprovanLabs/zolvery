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
import { cardName, type PlayingCard, rankLabel, suitOf, suitSymbol } from '../play/cards';
import type {
  MiniA11y,
  MiniCard,
  MiniContext,
  MiniMove,
  MiniPart,
  MiniPile,
  MiniPlayer,
  MiniView,
} from './types';

/** The most cards a mini hand shows: two rows, with no room needed to page. */
const HAND = 20;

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
    /**
     * The move that attacks with `card`, or null when it can't. A card that
     * can also defend asks which of the two in a menu.
     */
    attack?: (card: T) => Move | null;
    /**
     * With `reply`, the move that answers with `card` and then attacks with
     * `next`, another card of the hand, or null when that pair can't be played.
     */
    follow?: (card: T, next: T) => Move | null;
    /** Words before the first card of such a pair. Defaults to `Answer with`. */
    lead?: string;
    /** Words before the card in an attack's label. Defaults to `Attack with`. */
    verb?: string;
    /** The attack's entry in that menu. Defaults to `Attack`. */
    choice?: string;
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
    /** Draws each as one player's turn: the defense, then the attack after it. */
    reply?: boolean;
    /** Points out one attack, such as the latest. */
    mark?: (index: number) => boolean;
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
    if (o.reply && !open && cards.length === 2) cards.reverse();
    const attack = b.attack == null ? '' : name(b.attack);
    const defense = open ? '' : b.hidden ? 'a face-down card' : name(b.defense!);
    const said = o.single
      ? attack || defense
      : o.reply
        ? [defense, attack].filter(Boolean).join(', then ')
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
      ...(o.mark?.(i) ? { won: true } : {}),
      a11y: {
        label: said[0].toUpperCase() + said.slice(1),
        about: [b.by !== undefined && `played by {${b.by}}`],
      },
    };
  });
  if (!piles.length) piles.push({ id: 'none', card: null, a11y: 'No attacks yet' });

  const live = ctx.myTurn && !ctx.result && !ctx.watching;
  const offers = (c: T) => {
    const hit =
      live && o.can && o.defend && !o.past && !o.reply ? boutTargets(o.bouts, c, o.can) : [];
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
    if (live && o.follow) {
      const after = new Set<T>();
      hand.forEach((n, j) => {
        if (j === k || after.has(n)) return;
        after.add(n);
        const move = o.follow!(c, n);
        if (!move) return;
        moves.push({
          from: at,
          to: `hand:${j}`,
          ask: 'Choose a card to attack with',
          move,
          a11y: {
            label: `${o.lead ?? 'Answer with'} ${name(c)}, then attack with ${name(n)}`,
            icon: 'attack',
            about: (o.about?.(n) ?? []).filter(Boolean).slice(0, 5),
          },
        });
      });
    }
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
      if (hitMove) {
        const a = o.bouts[i].attack!;
        const short = o.name
          ? o.name(a)
          : `${rankLabel(a as PlayingCard)}${suitSymbol(suitOf(a as PlayingCard))}`;
        moves.push({
          to: at,
          move,
          a11y,
          label: hit.length === 1 ? 'Beat it' : `Beat ${short}`,
          ask: 'What will you do?',
        });
        continue;
      }
      moves.push(
        hit.length === 1
          ? { to: at, move, a11y }
          : { from: at, to: `table:b${i}`, ask: 'Choose the card to beat', move, a11y },
      );
    }
    if (hitMove)
      moves.push({
        to: at,
        ...(hit.length ? { label: o.choice ?? 'Attack', ask: 'What will you do?' } : {}),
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

/**
 * The end of a game where players go out, settled by `shedResult` or
 * `fewestWins`: who got out first and the cards still held.
 */
export function miniShedRecap<T extends string = PlayingCard>(
  ctx: Pick<MiniContext, 'me' | 'result'> & { watching?: boolean },
  hands: readonly (readonly T[])[],
  out: readonly Seat[],
  o: { face?: (card: T) => MiniCard; unit?: string } = {},
): MiniView & { parts: MiniPart[]; moves: MiniMove[] } {
  const unit = o.unit ?? 'card';
  const left = hands.map((h) => h.length);
  const rest = seatsInPlay(hands.length, out);
  const won = ctx.result?.winners ?? [];
  const prompt = !won.length
    ? rest.length
      ? 'Nobody came out ahead'
      : 'Everyone got out'
    : out[0] === won[0]
      ? `{${won[0]}} got out first`
      : `{${won[0]}} held the fewest ${unit}s`;
  const shown = rest.filter((s) => left[s] > 0).slice(0, 4);
  const each = shown.length > 2 ? 6 : shown.length > 1 ? 10 : 20;
  const parts: MiniPart[] = [miniShed(ctx, left, out, { unit })];
  if (shown.length)
    parts.push({
      a11y: `${unit[0].toUpperCase()}${unit.slice(1)}s left over`,
      table: {
        look: 'rows',
        piles: shown.map((seat) => ({
          seat,
          value: left[seat],
          cards: hands[seat].slice(0, each).map((c) => (o.face ? o.face(c) : (c as MiniCard))),
          a11y: `{${seat}'s} ${left[seat]} ${unit}${left[seat] === 1 ? '' : 's'} left`,
        })),
      },
    });
  return {
    prompt,
    brief: prompt.length > 40 ? 'Game over' : prompt,
    a11y: {
      label: prompt,
      about: [
        rest.length === 1 && `{${rest[0]}} {${rest[0]}:were|was} left holding ${unit}s`,
        ...out.slice(1, 5).map((s, i) => `{${s}} got out ${shedOrdinal(i + 2)}`),
      ],
    },
    parts,
    moves: [],
  };
}
