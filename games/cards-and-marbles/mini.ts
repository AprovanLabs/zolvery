// Cards and Marbles in words, for voice control alone. The game is played only
// at online tables. Turns with many ways to go are built in steps through the
// same draft the board keeps.
import {
  cardName,
  defineMini,
  type MiniA11y,
  type MiniChoice,
  type MiniIcon,
  type MiniPart,
  type MiniTap,
  type Move,
  type PlayingCard,
  rankLabel,
} from 'zolvery';
import {
  ARM,
  BASE,
  type Board,
  CENTER,
  copyTable,
  entryOf,
  gateOf,
  homeCount,
  isHome,
  ownerOf,
  placeOf,
  SEVEN,
  stepsOf,
  stretches,
  type Table,
  tableOf,
  type Use,
  walk,
} from './board';
import { type Choice, choice, type Draft, NONE, type Option, rival } from './pick';
import { type Done, HAND, lucky, playableCards, rescue, stranded, toll, type View } from './rules';

/** Most moves of one card offered before the card is chosen. */
const DIRECT = 8;
/** Most moves listed at once before a marble is chosen first. */
const LISTED = 16;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
const rankWord = (c: PlayingCard) => cardName(c).split(' ')[0].toLowerCase();
const full = (c: PlayingCard) => cardName(c).toLowerCase();
const ORDER = ['lead', 'second', 'third', 'fourth'];

/** The first card of each rank. Suits make no difference here. */
const byRank = (cards: readonly PlayingCard[]) =>
  cards.filter((c, i) => cards.findIndex((x) => x[0] === c[0]) === i);

const playOf = (card: PlayingCard, u: Use): Move => [
  'play',
  u.swap === undefined ? { card, path: u.path } : { card, path: u.path, swap: u.swap },
];

/** What one of `seat`'s marbles is called, by where it stands among the others. */
function marble(b: Board, i: number): string {
  const seat = ownerOf(b, i);
  const p = b.at[i];
  if (p === BASE) return 'marble in the base';
  if (p === CENTER) return 'center marble';
  const home = isHome(b, p);
  const peers: number[] = [];
  for (let k = seat * b.each; k < (seat + 1) * b.each; k++)
    if (b.at[k] >= 0 && isHome(b, b.at[k]) === home) peers.push(k);
  peers.sort((x, y) => b.at[y] - b.at[x]);
  const kind = home ? 'home marble' : 'marble';
  if (peers.length === 1) return kind;
  const n = peers.indexOf(i);
  return `${n === peers.length - 1 ? 'last' : ORDER[n]} ${kind}`;
}

/** Other ways to say which marble. */
function marbleAliases(name: string): string[] {
  if (name === 'lead marble') return ['front marble', 'first marble', 'leading marble'];
  if (name === 'last marble') return ['back marble', 'rear marble'];
  if (name === 'center marble') return ['marble in the center', 'middle marble'];
  return [];
}

/** Words for the places of `me`'s marbles. */
function places(b: Board, me: number) {
  const entry = entryOf(b);
  const left = (p: number) => plural(entry + 1 - p, 'step');
  const where = (p: number) => {
    if (p === BASE) return 'in your base';
    if (p === CENTER) return 'in the center';
    if (p > entry) return `on home spot ${p - entry}`;
    if (p === 0) return 'on your start';
    return `${left(p)} from home`;
  };
  /** Where a marble lands. */
  const lands = (p: number) => {
    if (p === CENTER || p > entry || p === 0) return where(p);
    const k = placeOf(b, me, p);
    return k % ARM === 0 ? `on {${k / ARM}'s} start` : where(p);
  };
  /** Whose side of the board a way out of the center takes. */
  const side = (gate: number) => `{${(me + Math.floor(gate / ARM)) % b.seats}'s} corner`;
  return { where, lands, side };
}

/** The draft the board or this view left, when it makes sense here. */
function draftIn(given: any, t: Table, me: number, hand: readonly PlayingCard[]): Draft {
  if (!given || typeof given !== 'object' || !hand.includes(given.card)) return NONE;
  const path: number[] = [];
  if (given.card[0] === '7' && Array.isArray(given.path)) {
    const now = copyTable(t);
    let left = SEVEN;
    for (let k = 0; k + 1 < given.path.length && k < 8; k += 2) {
      const [i, to] = [given.path[k], given.path[k + 1]];
      if (!Number.isInteger(i) || i < 0 || i >= t.at.length || ownerOf(t, i) !== me) break;
      if (path.some((x, j) => j % 2 === 0 && x === i)) break;
      const s = stretches(now, i, left).find((x) => x.to === to);
      if (!s || s.n === left) break;
      walk(now, s);
      left -= s.n;
      path.push(i, to);
    }
  }
  return {
    card: given.card,
    from: Number.isInteger(given.from) ? given.from : -1,
    path,
    aim: Number.isInteger(given.aim) ? given.aim : -1,
  };
}

/** Rivals a move sends back. */
function hitsOf(c: Choice, o: Option): number[] {
  if (o.swap !== undefined) return [];
  if (c.seven) return walk(copyTable(c.t), { i: o.i, to: o.path[1], n: o.n });
  const j = rival(c, o);
  return j >= 0 ? [j] : [];
}

function tell(seat: number, d: Done, v: View): string {
  const hit = d.hit.length
    ? ` and hit ${d.hit.length > 1 ? `${d.hit.length} marbles` : `{${d.hit[0]}}`}`
    : '';
  switch (d.kind) {
    case 'roll':
      return lucky(d.die)
        ? `{${seat}} rolled ${d.die} and got out${hit}.`
        : `{${seat}} rolled ${d.die}.`;
    case 'discard':
      return `{${seat}} discarded.`;
    case 'swap':
      return `{${seat}} swapped with {${d.other}}.`;
    case 'out':
      return `{${seat}} came out${hit}.`;
    case 'fold':
      return '';
    default:
      if (d.moved.some((i) => v.at[i] === CENTER)) return `{${seat}} entered the center${hit}.`;
      if (hit)
        return `{${seat}} hit ${d.hit.length > 1 ? `${d.hit.length} marbles` : `{${d.hit[0]}}`}.`;
      return d.card ? `{${seat}} played the ${full(d.card)}.` : '';
  }
}

/** What happened since this player's last turn, as the board tells it. */
function headline(v: View, me: number, watching: boolean): string {
  const recent = v.done
    .flatMap((d, seat) => (d && d.kind !== 'fold' ? [{ seat, d }] : []))
    .sort((a, b) => b.d.n - a.d.n);
  if (!recent.length) return '';
  if (watching) return tell(recent[0].seat, recent[0].d, v);
  const own = v.done[me];
  const since = Math.max(own ? own.n : -1, v.turns - v.seats - 1);
  const about = recent.find(
    (r) => r.d.n > since && r.seat !== me && (r.d.hit.includes(me) || r.d.other === me),
  );
  if (about) return tell(about.seat, about.d, v);
  if (own?.kind === 'roll' && v.turns - own.n <= v.seats) return tell(me, own, v);
  return tell(recent[0].seat, recent[0].d, v);
}

export default defineMini<View>({
  voiceOnly: true,
  scored: true,
  players: 4,
  view(v, { me, myTurn, result, watching, draft }) {
    const t = tableOf(v);
    const { where, lands, side } = places(v, me);
    const live = myTurn && !result && !watching;
    const cards = live ? playableCards(t, me, v.hand) : [];
    const stuck = live && !cards.length;
    const out = stuck && v.dice ? rescue(t, me) : null;
    const held = live ? draftIn(draft, t, me, v.hand) : NONE;
    const card =
      !stuck && held.card && cards.includes(held.card as PlayingCard)
        ? (held.card as PlayingCard)
        : null;
    const c = card ? choice(t, me, card[0], held) : null;
    const board = c ? c.t : t;
    const moves: MiniTap[] = [];
    const news = result ? '' : headline(v, me, watching);

    // Names hold for the whole turn, so a marble keeps its name through a split seven.
    const mine = (i: number) => `your ${marble(v, i)}`;
    const target = (i: number) => `marbles:m${i % v.each}`;
    const inHand = (x: PlayingCard) => `hand:${v.hand.indexOf(x)}`;
    const own = Array.from({ length: v.each }, (_, k) => me * v.each + k);
    const several = own.filter((i) => v.at[i] !== BASE).length > 1;

    /** One option in words. `named` says which marble when several could move. */
    const say = (
      x: PlayingCard,
      c: Choice,
      o: Option,
      named: boolean,
    ): MiniA11y & { label: string } => {
      const from = c.t.at[o.i];
      const to = o.path[1];
      const who = named ? mine(o.i) : 'your marble';
      const hits = hitsOf(c, o).map((j) => ownerOf(c.t, j));
      const n = c.seven ? o.n : stepsOf(x[0]);
      const about: (string | false)[] = [];
      let label: string;
      let icon: MiniIcon = 'move';
      const aliases: string[] = [];
      if (o.swap !== undefined) {
        const them = ownerOf(c.t, o.swap);
        label = `Swap ${who} with {${them}'s} ${marble(c.t, o.swap)}`;
        icon = 'swap';
        about.push(`lands ${lands(to)}`, `now ${where(from)}`);
        aliases.push(`swap with {${them}}`, `trade with {${them}}`);
      } else {
        const strike =
          hits.length === 1
            ? ` and hit {${hits[0]}}`
            : hits.length
              ? ` and hit ${hits.length} marbles`
              : '';
        if (from === BASE) {
          label = `Bring out a marble${strike}`;
          icon = 'place';
          aliases.push('come out', 'bring out a marble');
        } else if (from === CENTER) {
          label = c.seven
            ? `Move ${plural(n, 'step')} out by ${side(gateOf(to, n))}${strike}`
            : `Leave the center by ${side(gateOf(to, n))}${strike}`;
          aliases.push(`leave by ${side(gateOf(to, n))}`);
        } else if (c.seven) {
          const end =
            to === CENTER
              ? ' into the center'
              : isHome(c.t, to) && !isHome(c.t, from)
                ? ' home'
                : '';
          label = `Move ${who} ${plural(n, 'step')}${end}${strike}`;
        } else if (to === CENTER) {
          label = `Move ${who} into the center${strike}`;
          aliases.push('enter the center', 'go to the center');
        } else if (isHome(c.t, to) && !isHome(c.t, from)) {
          label = `Move ${who} home`;
          aliases.push('go home', 'move home');
        } else if (n < 0) {
          label = `Move ${who} back ${-n}${strike}`;
          if (to > from) about.push('a shortcut past your start');
        } else label = `Move ${who} ${n}${strike}`;
        if (hits.length) {
          icon = 'attack';
          about.push(
            hits.length > 2
              ? 'sends them back to base'
              : `sends ${hits.map((h) => `{${h}}`).join(' and ')} back to base`,
          );
          if (hits.length === 1) aliases.push(`hit {${hits[0]}}`, `capture {${hits[0]}}`);
        }
        if (from !== BASE && to !== CENTER) about.push(`lands ${lands(to)}`);
        if (from !== BASE && from !== CENTER) about.push(`now ${where(from)}`);
        if (
          isHome(c.t, to) &&
          !isHome(c.t, from) &&
          homeCount(c.t, me) === v.each - 1 &&
          (!c.seven || o.n === c.left)
        )
          about.unshift('wins the game');
      }
      return { label, icon, about, aliases };
    };

    /** Short words for a menu entry. */
    const brief = (x: PlayingCard, c: Choice, o: Option, chosen: boolean) => {
      const from = c.t.at[o.i];
      const to = o.path[1];
      const n = c.seven ? o.n : stepsOf(x[0]);
      if (from === BASE) return 'Come out';
      if (o.swap !== undefined)
        return `Swap with {${ownerOf(c.t, o.swap)}}, ${to === CENTER ? 'center' : entryOf(v) + 1 - to}`;
      if (from === CENTER) return `${c.seven ? `${n} out` : 'Out'} by ${side(gateOf(to, n))}`;
      if (chosen && c.seven) return to === CENTER ? `${n} to center` : `Move ${n}`;
      const name = cap(marble(v, o.i));
      return to === CENTER ? `${name} to center` : name;
    };

    const fit = (
      a: MiniA11y & { label: string },
      more: (string | false)[] = [],
      also: string[] = [],
    ): MiniA11y => ({
      ...a,
      // What a shortened label leaves out stays among the facts.
      label: a.label.length <= 80 ? a.label : a.label.replace(/ and hit .*$/, ''),
      about: [...(a.about ?? []), ...more].filter(Boolean).slice(0, 5),
      aliases: [...new Set([...also, ...(a.aliases ?? [])])]
        .filter((s) => s.length <= 40)
        .slice(0, 6),
      caution: false,
    });

    let prompt = news;
    const controls: MiniChoice[] = [];
    const control = (id: string, label: string, m: MiniTap) => {
      controls.push({ id, label });
      moves.push({ ...m, to: `controls:${id}`, ...(m.draft ? { quick: true } : {}) });
    };

    if (stuck) {
      const ranks = byRank(v.hand);
      const alone = stranded(t, me);
      if (out) {
        const cost = (held.card as PlayingCard | null) ?? toll(v.hand);
        const frees =
          v.at[out[0]] === BASE ? 'brings a marble out' : 'frees your marble from the center';
        const why = `a 1 or 6 ${frees}`;
        control('roll', 'Roll', {
          move: ['roll', cost],
          a11y: {
            label: `Roll the die with the ${rankWord(cost)}`,
            icon: 'roll',
            about: [why, `spends the ${full(cost)}`],
            aliases: ['roll', 'roll the die', 'roll a die', 'roll dice'],
          },
        });
        for (const x of ranks)
          if (x[0] !== cost[0])
            moves.push({
              to: inHand(x),
              label: 'Roll',
              ask: 'What will you do with it?',
              move: ['roll', x],
              a11y: {
                label: `Roll the die with the ${rankWord(x)}`,
                icon: 'roll',
                about: [why, `spends the ${full(x)}`],
                aliases: [`roll with the ${rankWord(x)}`, `spend the ${rankWord(x)}`],
              },
            });
      }
      if (alone && out)
        control('out', 'Sit out', {
          move: ['discard', (held.card as PlayingCard | null) ?? toll(v.hand)],
          a11y: {
            label: 'Sit out the rest of this deal',
            icon: 'pass',
            aliases: ['sit out', 'fold', 'pass', 'discard'],
          },
        });
      else
        for (const x of ranks)
          moves.push({
            to: inHand(x),
            ...(out ? { label: 'Discard', ask: 'What will you do with it?' } : {}),
            move: ['discard', x],
            a11y: {
              label: `Discard the ${rankWord(x)}`,
              icon: 'discard',
              aliases: [
                `discard ${rankWord(x)}`,
                `discard the ${full(x)}`,
                `throw away the ${rankWord(x)}`,
              ],
            },
          });
      prompt = out
        ? 'Stuck. Spend a card and roll for a 1 or 6'
        : 'Nothing can move. Discard a card';
    } else if (c && card) {
      const word = rankWord(card);
      const many = c.sources.length > 1;
      const staged = many && c.all.length > LISTED && !c.sources.includes(held.from);
      if (staged) {
        for (const i of c.sources) {
          const name = marble(v, i);
          const ways = c.all.filter((o) => o.i === i);
          if (ways.length === 1 && !c.seven) {
            moves.push({
              to: target(i),
              move: playOf(card, ways[0]),
              a11y: fit(say(card, c, ways[0], true)),
            });
            continue;
          }
          moves.push({
            to: target(i),
            draft: { ...held, from: i, aim: -1 },
            quick: true,
            news: `Chose your ${name}. Say where it goes`,
            a11y: {
              label: `Choose your ${name}`,
              icon: 'choose',
              about: [where(c.t.at[i])],
              aliases: [name, `the ${name}`, ...marbleAliases(name)],
            },
          });
        }
        prompt = c.seven ? `${plural(c.left, 'step')} left. Choose a marble` : 'Choose a marble';
      } else {
        const list = many && c.all.length > LISTED ? c.shown : c.all;
        const named = several;
        for (const o of list) {
          const a = say(card, c, o, named);
          const also = [
            ...(c.seven ? [`${o.n}`, `move ${o.n}`, plural(o.n, 'step')] : []),
            ...(named && !c.seven && c.all.filter((y) => y.i === o.i).length === 1
              ? [marble(v, o.i), ...marbleAliases(marble(v, o.i))]
              : []),
          ];
          const at = { to: target(o.i), label: brief(card, c, o, true), ask: 'Where does it go?' };
          if (c.seven && o.n < c.left)
            moves.push({
              ...at,
              draft: { ...held, from: -1, path: held.path.concat(o.path), aim: -1 },
              quick: true,
              news: `${plural(c.left - o.n, 'step')} left. Choose the next marble`,
              a11y: fit(a, [`leaves ${plural(c.left - o.n, 'step')} for another marble`], also),
            });
          else
            moves.push({
              ...at,
              move: playOf(card, c.seven ? { path: held.path.concat(o.path) } : o),
              a11y: fit(a, [], also),
            });
        }
        prompt = c.seven ? `${plural(c.left, 'step')} left` : `Where does the ${word} go?`;
      }
      if (held.path.length)
        control('undo', 'Undo', {
          draft: { ...held, path: held.path.slice(0, -2), from: -1, aim: -1 },
          a11y: { label: 'Undo the last step', icon: 'undo', caution: false },
        });
      else if (many && c.all.length > LISTED && !staged)
        control('other', 'Other marble', {
          draft: { ...held, from: -1, aim: -1 },
          a11y: {
            label: 'Undo choosing that marble',
            icon: 'undo',
            aliases: ['another marble', 'different marble', 'other marble'],
            caution: false,
          },
        });
      control('back', 'Other card', {
        draft: NONE,
        a11y: {
          label: held.path.length ? `Put the ${word} back` : `Undo choosing the ${word}`,
          icon: held.path.length ? 'card' : 'undo',
          aliases: [
            'another card',
            'different card',
            'other card',
            'change card',
            `put the ${word} back`,
          ],
          caution: false,
        },
      });
    } else if (live) {
      const ranks = byRank(cards);
      for (const x of ranks) {
        const word = rankWord(x);
        const digits = rankLabel(x);
        const pick = [
          `${word}`,
          `play the ${word}`,
          `play ${word}`,
          `the ${word}`,
          `play the ${full(x)}`,
        ];
        if (/^\d+$/.test(digits)) pick.push(`play ${digits}`);
        const k = choice(t, me, x[0], { ...NONE, card: x });
        const named = several;
        const choose = (label: string, short: string, also: string[], about: string) =>
          moves.push({
            to: inHand(x),
            label: short,
            ask: 'What will you do with it?',
            draft: { ...NONE, card: x },
            quick: true,
            news: k.seven
              ? 'Split 7 steps. Say a marble and how far'
              : `Chose the ${word}. Say where to go`,
            a11y: { label, icon: 'card', about: [about], aliases: also.slice(0, 6) },
          });
        let direct = k.all;
        let later: (() => void) | null = null;
        if (k.seven) {
          direct = k.all.filter((o) => o.n === SEVEN);
          if (direct.length > DIRECT) direct = [];
          if (k.all.length > direct.length)
            later = () =>
              choose(
                direct.length ? 'Split the seven' : 'Play the seven',
                'Split 7',
                direct.length
                  ? ['split the seven', 'split 7', 'split seven', 'split']
                  : ['split the seven', 'split 7', ...pick],
                'shares 7 steps among your marbles, one marble at a time',
              );
        } else if (k.all.length > DIRECT) {
          direct = k.all.filter((o) => o.swap === undefined && k.t.at[o.i] !== CENTER);
          const swaps = k.all.some((o) => o.swap !== undefined);
          later = () =>
            choose(
              swaps && direct.length ? 'Choose a swap with the jack' : `Play the ${word}`,
              swaps && direct.length ? 'Swap' : 'Choose',
              swaps && direct.length
                ? ['swap', 'swap marbles', 'trade', 'swap with the jack']
                : pick,
              swaps ? 'then choose whose marble to swap with' : 'then choose where to go',
            );
        }
        for (const o of direct) {
          const a = say(x, k, o, named);
          const from = k.t.at[o.i];
          // An ace and a king can both bring a marble out, so the card is named.
          // Several cards can lead to the same place, so those name the card.
          const label =
            from === BASE
              ? a.label.replace('Bring out a marble', `Bring out a marble with the ${word}`)
              : !k.seven &&
                  (from === CENTER || / (home|into the center)( and hit .*)?$/.test(a.label))
                ? `${a.label} with the ${word}`
                : a.label;
          const said = label.length <= 80 ? label : a.label;
          moves.push({
            to: inHand(x),
            label: brief(x, k, o, false),
            ask: 'What will you do with it?',
            move: playOf(x, o),
            a11y: fit(
              { ...a, label: said },
              [`plays the ${full(x)}`],
              [...pick.slice(0, 3), ...(named ? marbleAliases(marble(v, o.i)).slice(0, 1) : [])],
            ),
          });
        }
        later?.();
      }
      const opening = own.every((i) => v.at[i] === BASE);
      prompt = opening ? 'Play an ace or king to come out' : 'Play a card';
    } else if (!result && !watching && v.folded.length)
      prompt = `${news} You sit out this deal.`.trim();

    // The player's marbles, each once. Those waiting in the base count as one.
    const items: MiniChoice[] = [];
    if (!watching) {
      const waiting = own.filter((i) => board.at[i] === BASE);
      for (const i of own) {
        const p = board.at[i];
        if (p === BASE && i !== waiting[0]) continue;
        items.push({
          id: `m${i % v.each}`,
          label: p === BASE ? 'Base' : cap(marble(v, i).replace(/ marble$/, '')),
          value:
            p === BASE
              ? waiting.length
              : p === CENTER
                ? 'C'
                : isHome(v, p)
                  ? `H${p - entryOf(v)}`
                  : entryOf(v) + 1 - p,
          seat: me,
          on: c?.from === i || undefined,
          a11y:
            p === BASE
              ? `${plural(waiting.length, 'marble')} in your base`
              : { label: `Your ${marble(v, i)} ${where(p)}`, aliases: marbleAliases(marble(v, i)) },
        });
      }
    }
    const others = Array.from({ length: v.seats }, (_, k) => (me + k) % v.seats).filter(
      (s) => watching || s !== me,
    );
    const parts: MiniPart[] = [
      {
        id: 'rivals',
        a11y: watching ? 'Players' : 'Rivals',
        optional: !watching,
        roster: {
          look: 'strip',
          players: others.map((s) => {
            const at = v.at.slice(s * v.each, (s + 1) * v.each);
            const track = at.filter((p) => p >= 0 && !isHome(v, p)).sort((a, b) => b - a);
            return {
              seat: s,
              tag: `${homeCount(v, s)}/${v.each} home`,
              on: v.turn === s,
              a11y: {
                label: `{${s}}, ${homeCount(v, s)} of ${v.each} home`,
                about: [
                  `${at.filter((p) => p === BASE).length} in base`,
                  at.includes(CENTER) && 'one in the center',
                  track.length > 0 &&
                    `${track.map((p) => entryOf(v) + 1 - p).join(', ')} steps from home`,
                  `${plural(v.counts[s], 'card')} in hand`,
                ],
              },
            };
          }),
        },
      },
    ];
    if (items.length)
      parts.push({
        id: 'marbles',
        a11y: 'Your marbles',
        directions: false,
        choices: { items, cols: 2, most: v.each },
      });
    if (controls.length)
      parts.push({
        id: 'controls',
        a11y: 'Actions',
        directions: false,
        choices: { items: controls },
      });
    if (!watching && !result) {
      const folded = !v.hand.length && v.folded.length > 0;
      parts.push({
        id: 'hand',
        // Places in the hand would be mistaken for places on the board.
        directions: false,
        a11y: folded ? 'Your folded hand' : 'Your hand',
        hand: {
          most: HAND,
          cards: folded
            ? v.folded.map((x) => ({ card: x, dim: true }))
            : v.hand.map((x) => (x === card ? { card: x, on: true } : x)),
        },
      });
    }

    const rolled =
      !watching && v.done[me]?.kind === 'roll' && v.done[me]!.n === v.turns - 1
        ? v.done[me]!
        : null;
    return {
      prompt: result ? '' : prompt,
      a11y: {
        label: [news, `Deal ${v.deals}. First to ${v.each} marbles home wins.`]
          .filter(Boolean)
          .join(' '),
        about: [
          'marbles on the track are named from the one nearest home, the lead, to the last',
          'suits make no difference',
        ],
      },
      parts,
      moves,
      private: !watching,
      ...(live ? { draft: { name: 'turn' } } : {}),
      ...(v.dice && !watching
        ? {
            news: rolled
              ? [{ move: ['roll', rolled.card!] as Move, says: tell(me, rolled, v) }]
              : [],
          }
        : {}),
    };
  },
});
