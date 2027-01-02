import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  Board,
  Button,
  Card,
  cardName,
  Die,
  defineGame,
  Hand,
  type PlayingCard,
  rankLabel,
  Seats,
  Status,
  useDraft,
  useKeys,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import {
  ARM,
  BASE,
  CENTER,
  entryOf,
  gateOf,
  homeCount,
  isCorner,
  isHome,
  lengthOf,
  ownerOf,
  placeOf,
  stepsOf,
  type Table,
  tableOf,
  type Use,
} from './board';
import { choose } from './bot';
import {
  aimed,
  type Choice,
  choice,
  type Draft,
  lane,
  NONE,
  type Option,
  rival,
  type Tap,
  take,
  tap,
} from './pick';
import {
  type Done,
  discard,
  lucky,
  MAX_DEALS,
  type PlayArgs,
  playableCards,
  playCard,
  rescue,
  roll,
  see,
  setup,
  stranded,
  toll,
} from './rules';
import { Mark, type Spot, Tabletop } from './table';
import './style.css';

export const game = defineGame({
  name: 'Cards and Marbles',
  description: 'Race your marbles home with a hand of cards.',
  seats: [4, 6],
  onlineOnly: true,
  settings: {
    marbles: {
      type: 'choice',
      label: 'Marbles',
      options: [
        { value: '2', label: '2 marbles' },
        { value: '3', label: '3 marbles' },
        { value: '4', label: '4 marbles' },
      ],
      default: '4',
    },
    dice: {
      type: 'toggle',
      label: 'Roll a 1 or 6 when stuck',
      description:
        'Spend a card to roll. A 1 or 6 brings a marble out or frees one from the center.',
      default: false,
    },
  },
  setup: ({ seats, settings, random }) => setup(seats, settings, random),
  turn: (s) => s.turn,
  moves: {
    play(s, args: PlayArgs, { seat, random }) {
      playCard(s, seat, args, random);
    },
    discard(s, card: PlayingCard, { seat, random }) {
      discard(s, seat, card, random);
    },
    roll(s, card: PlayingCard, { seat, random }) {
      roll(s, seat, card, random);
    },
  },
  view: see,
  end: (s) => {
    if (!s.winners) return null;
    if (homeCount(s, s.winners[0]) === s.each) return { winners: s.winners };
    return { winners: s.winners, label: `Furthest along after ${MAX_DEALS} deals` };
  },
  bot: (v, { seat, strength, random }) => choose(v, seat, strength, random),
  boards: {
    wins: {
      title: 'Most wins',
      period: 'week',
      keep: 'sum',
      when: (_, f) => f.humans >= 2 && f.won,
      score: () => 1,
    },
  },
});

const POWERS: Record<string, string> = {
  A: 'Come out or move 1.',
  K: 'Come out or move 13.',
  J: 'Move 11 or swap with a rival.',
  '4': 'Move back 4.',
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export default function View({ state, me, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const [failed, setFailed] = useState({ at: -1, why: '' });
  const error = failed.at === state.turns ? failed.why : '';
  const send = useSend((o) => setFailed({ at: state.turns, why: o.ok ? '' : o.reason }));
  const [d, setDraft] = useDraft<Draft>(NONE, undefined, 'turn');
  const active = table.active && me !== null;
  const seat = me ?? 0;

  const t = useMemo(() => tableOf(state), [state]);
  const cards = useMemo(
    () => (active ? playableCards(t, seat, state.hand) : []),
    [active, t, seat, state.hand],
  );
  const stuck = active && !cards.length;
  const out = stuck && state.dice ? rescue(t, seat) : null;
  const alone = stuck && stranded(t, seat);
  const card =
    active && d.card && state.hand.includes(d.card as PlayingCard)
      ? (d.card as PlayingCard)
      : out
        ? toll(state.hand)
        : null;
  const c = useMemo(
    () => (card && !stuck ? choice(t, seat, card[0], d) : null),
    [card, stuck, t, seat, d],
  );
  const aim = c ? aimed(c, d) : undefined;
  const shown: Table = c ? c.t : t;

  const them = (s: number) => (s === me ? 'you' : table.name(s));
  const theirs = (s: number) => (s === me ? 'your' : table.whose(s));

  // Keyboard players move on to the board and back to the hand.
  const keyed = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const key = () => {
      keyed.current = true;
    };
    const point = () => {
      keyed.current = false;
    };
    document.addEventListener('keydown', key, true);
    document.addEventListener('pointerdown', point, true);
    return () => {
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('pointerdown', point, true);
    };
  }, []);
  const stage = active ? `${state.turns}:${card}:${d.from}:${d.path.length}` : '';
  useEffect(() => {
    if (!stage || !keyed.current || !root.current) return;
    const find = (q: string) => root.current!.querySelector<HTMLButtonElement>(q);
    const target =
      find('.c-hit[data-kind="go"], .c-hit[data-kind="hit"], .c-hit[data-kind="swap"]') ??
      find('.c-hit[data-kind="source"]') ??
      find('.c-bar .z-button[data-primary]') ??
      find('.c-hand button:not(:disabled)');
    target?.focus({ preventScroll: true });
  }, [stage]);

  const play = (u: Use) => {
    if (!card) return;
    const args: PlayArgs =
      u.swap === undefined ? { card, path: u.path } : { card, path: u.path, swap: u.swap };
    send(() => move('play', args));
  };
  const follow = (r: Tap) => {
    if (r.kind === 'play') play(r.use);
    else if (r.kind === 'draft') setDraft(r.draft);
  };
  const undo = () => setDraft({ ...d, path: d.path.slice(0, -2), from: -1, aim: -1 });
  const throwDie = () => card && send(() => move('roll', card));

  useKeys(
    active
      ? (k, e) => {
          if (k === 'Escape' && card) {
            setDraft(NONE);
            return true;
          }
          if (k === 'Backspace' && d.path.length) {
            undo();
            return true;
          }
          if (k.toLowerCase() === 'r' && out && !e.repeat) {
            throwDie();
            return true;
          }
        }
      : undefined,
  );

  const entry = entryOf(t);
  const len = lengthOf(t);
  const whereIs = (p: number) => {
    if (p === BASE) return 'in your base';
    if (p === CENTER) return 'in the center';
    if (p > entry) return `home, ${p - entry} in`;
    if (p === 0) return 'on your start';
    return `${plural(entry + 1 - p, 'step')} from home`;
  };
  const spotName = (p: number) => {
    if (p === CENTER) return 'the center';
    if (p > entry) return `home spot ${p - entry}`;
    if (p === 0) return 'your start';
    const k = placeOf(t, seat, p);
    if (k % ARM === 0) return `${theirs(k / ARM)} start`;
    return isCorner(k)
      ? `the corner ${plural(entry + 1 - p, 'step')} from home`
      : `${plural(entry + 1 - p, 'step')} from home`;
  };

  /** What an option does, for a button. */
  const verb = (c: Choice, o: Option) => {
    const to = o.path[1];
    const j = rival(c, o);
    const who = j >= 0 ? them(ownerOf(t, j)) : '';
    if (o.swap !== undefined) return `Swap with ${who}`;
    const from = c.t.at[o.i];
    if (from === BASE) return who ? `Come out and hit ${who}` : 'Bring out a marble';
    if (from === CENTER && !isHome(t, to)) return who ? `Leave and hit ${who}` : 'Leave the center';
    if (who) return `Hit ${who}`;
    if (to === CENTER) return 'Enter the center';
    if (isHome(t, to) && !isHome(t, from)) return 'Go home';
    const n = stepsOf(card![0]);
    return n < 0 ? `Move back ${-n}` : `Move ${n}`;
  };

  const spots: Spot[] = [];
  let trail: number[] = [];
  const pathOf = (c: Choice, o: Option) => {
    const from = c.t.at[o.i];
    const to = o.path[1];
    if (o.swap !== undefined || from === BASE) return [o.from, o.to];
    const list: number[] = [];
    if (from === CENTER) {
      list.push(o.from);
      for (let q = gateOf(to, o.n || stepsOf(card![0])); q <= to; q++)
        list.push(placeOf(t, seat, q));
      return list;
    }
    if (to === CENTER) {
      const n = o.n || stepsOf(card![0]);
      for (let k = 0; k < n; k++) list.push(placeOf(t, seat, from + k));
      list.push(o.to);
    } else if (card![0] === '4') {
      for (let k = 0; k <= 4; k++) list.push(placeOf(t, seat, (from - k + len) % len));
    } else for (let q = from; q <= to; q++) list.push(placeOf(t, seat, q));
    return list;
  };
  if (c) {
    for (const i of c.sources) {
      // A lone marble in the base needs no mark of its own.
      if (c.sources.length === 1 && c.t.at[i] === BASE) continue;
      spots.push({
        place: placeOf(t, seat, c.t.at[i]),
        kind: c.from === i ? 'chosen' : 'source',
        label: `Your marble ${whereIs(c.t.at[i])}`,
      });
    }
    for (const o of c.shown) {
      const j = rival(c, o);
      const to = o.path[1];
      const kind = o.swap !== undefined ? 'swap' : j >= 0 ? 'hit' : 'go';
      let label: string;
      if (o.swap !== undefined)
        label = `Swap with ${theirs(ownerOf(t, j))} marble, ${spotName(to)}`;
      else if (c.seven) label = `Move ${plural(o.n, 'step')} to ${spotName(to)}`;
      else if (c.t.at[o.i] === BASE) label = 'Bring out a marble';
      else label = `Move to ${spotName(to)}`;
      if (kind === 'hit') label += `, hitting ${them(ownerOf(t, j))}`;
      spots.push({ place: o.to, kind, label, n: o.n || undefined, aim: o === aim });
    }
    const one = aim ?? (c.shown.length === 1 ? c.shown[0] : undefined);
    if (one) trail = pathOf(c, one);
  }

  // What happened since this player's last turn.
  const recent: { seat: number; d: Done }[] = [];
  state.done.forEach((x, s) => {
    if (x && x.kind !== 'fold') recent.push({ seat: s, d: x });
  });
  recent.sort((a, b) => b.d.n - a.d.n);
  const own = me === null ? null : state.done[me];
  const since = Math.max(own ? own.n : -1, state.turns - state.seats - 1);
  const news = recent.filter((r) => r.d.n > since || r === recent[0]);
  const fresh = c ? [] : news.flatMap((r) => r.d.moved);

  const tell = ({ seat: s, d: x }: { seat: number; d: Done }) => {
    const who = table.name(s);
    const hit = x.hit.length
      ? ` and hit ${x.hit.length > 1 ? `${x.hit.length} marbles` : them(x.hit[0])}`
      : '';
    switch (x.kind) {
      case 'roll':
        return lucky(x.die)
          ? `${who} rolled ${x.die} and got out${hit}.`
          : `${who} rolled ${x.die}.`;
      case 'discard':
        return `${who} discarded.`;
      case 'swap':
        return `${who} swapped with ${them(x.other)}.`;
      case 'out':
        return `${who} came out${hit}.`;
      default:
        if (x.moved.some((i) => state.at[i] === CENTER)) return `${who} entered the center${hit}.`;
        if (x.hit.length > 1 && me !== null && x.hit.includes(me))
          return `${who} hit you and ${x.hit.length - 1} more.`;
        if (hit)
          return `${who} hit ${x.hit.length > 1 ? `${x.hit.length} marbles` : them(x.hit[0])}.`;
        return `${who} played ${article(x.card!)}.`;
    }
  };
  // News about this player comes first, then their own roll.
  const about =
    me === null
      ? undefined
      : news.find((r) => r.seat !== me && (r.d.hit.includes(me) || r.d.other === me));
  const rolled =
    me !== null && own?.kind === 'roll' && state.turns - own.n <= state.seats
      ? { seat: me, d: own }
      : undefined;
  const headline = about ?? rolled ?? recent[0];

  let hint: string;
  let lead: ReactNode = null;
  let actions: ReactNode = null;
  const showNews = (r: { seat: number; d: Done } | undefined) =>
    r ? (
      r.d.kind === 'roll' ? (
        <Die key={r.d.n} value={r.d.die} roll={r.d.n} className="c-news" />
      ) : (
        <Card
          key={r.d.n}
          card={r.d.card}
          small
          className="c-news"
          label={`${table.name(r.seat)}: ${cardName(r.d.card!)}`}
        />
      )
    ) : null;

  if (result) {
    hint = result.forfeit !== undefined ? 'The match ended early.' : '';
  } else if (!active) {
    lead = showNews(headline);
    const said = headline ? `${tell(headline)} ` : '';
    hint = state.folded.length
      ? `${said || 'Nothing could move. '}You sit out this deal.`
      : `${said}${table.waiting}`;
  } else if (stuck) {
    if (card && !out) {
      hint = 'Nothing can move.';
      actions = (
        <Button primary onClick={() => send(() => move('discard', card))}>
          Discard {rankLabel(card)}
        </Button>
      );
    } else if (out && card) {
      const cost = rankLabel(card);
      const said = about || rolled ? tell(headline) : '';
      if (said) lead = showNews(headline);
      const pickOne = state.hand.length > 1 ? 'Pick a card to spend' : `Spend your ${cost}`;
      hint = `${said || 'Stuck.'} ${pickOne} and roll for a 1 or 6.`;
      actions = (
        <>
          <Button onClick={() => send(() => move('discard', card))}>
            {alone ? 'Sit out' : `Discard ${cost}`}
          </Button>
          <Button primary onClick={throwDie} aria-keyshortcuts="R">
            Roll
          </Button>
        </>
      );
    } else {
      lead = showNews(headline);
      hint = `${about || rolled ? tell(headline) : table.turnOf(seat)} Nothing can move, so pick a card to discard.`;
    }
  } else if (!c || !card) {
    lead = showNews(headline);
    const opening = state.at.slice(seat * t.each, (seat + 1) * t.each).every((p) => p === BASE);
    hint =
      about || rolled
        ? `${tell(headline)} Your turn.`
        : opening
          ? `${table.turnOf(seat)} Play an ace or king to come out.`
          : !headline
            ? `${table.turnOf(seat)} Pick a card.`
            : `${tell(headline)} Your turn.`;
  } else if (c.seven) {
    const steps = aim ? lane(c, aim) : [];
    const k = aim ? steps.indexOf(aim) : -1;
    const aimAt = (j: number) => setDraft({ ...d, aim: c.shown.indexOf(steps[j]) });
    hint = aim
      ? `${plural(c.left, 'step')} left.`
      : d.path.length
        ? `${plural(c.left, 'step')} left. Pick another marble.`
        : 'Split 7 steps. Pick a marble.';
    actions = (
      <>
        {d.path.length > 0 && <Button onClick={undo}>Undo</Button>}
        {aim && (
          <>
            {steps.length > 1 && (
              <span className="c-step">
                <Button aria-label="Fewer steps" disabled={k <= 0} onClick={() => aimAt(k - 1)}>
                  −
                </Button>
                <Button
                  aria-label="More steps"
                  disabled={k >= steps.length - 1}
                  onClick={() => aimAt(k + 1)}
                >
                  +
                </Button>
              </span>
            )}
            <Button primary onClick={() => follow(take(c, d, aim))}>
              {aim.path[1] === CENTER ? `${aim.n} to center` : `Move ${aim.n}`}
            </Button>
          </>
        )}
      </>
    );
  } else {
    const power = POWERS[card[0]] ?? `Move ${stepsOf(card[0])}.`;
    if (c.shown.length === 1) {
      const o = c.shown[0];
      hint = power;
      actions = (
        <Button primary onClick={() => follow(take(c, d, o))}>
          {verb(c, o)}
        </Button>
      );
    } else if (!c.shown.length) hint = `${power} Pick a marble.`;
    else if (c.from >= 0 && c.t.at[c.from] === CENTER)
      hint = c.shown.some((o) => o.swap !== undefined)
        ? `${power} Pick where to go.`
        : `Move ${stepsOf(card[0])} out of the center. Pick where to go.`;
    else hint = `${power} Pick where to go.`;
  }

  const summary = Array.from({ length: t.seats }, (_, s) => {
    let base = 0;
    let mid = false;
    const track: number[] = [];
    for (let i = s * t.each; i < (s + 1) * t.each; i++) {
      const p = shown.at[i];
      if (p === BASE) base++;
      else if (p === CENTER) mid = true;
      else if (p <= entry) track.push(entry + 1 - p);
    }
    const parts = [`${homeCount(shown, s)} home`, `${base} in base`];
    if (mid) parts.push('1 in the center');
    if (track.length) parts.push(`${track.sort((a, b) => a - b).join(', ')} steps from home`);
    return `${table.name(s)}: ${parts.join(', ')}`;
  }).join('. ');

  const folded = !state.hand.length && state.folded.length > 0;
  const pickable = active && !(stuck && alone && !out);

  return (
    <Board fill className="cards-and-marbles" width={520}>
      <div className="c-all" ref={root} data-seats={t.seats}>
        <Seats
          scores={state.counts.map((_, s) => (
            <>
              <Mark seat={s} />
              <span aria-label={`${homeCount(t, s)} of ${t.each} home`} role="img">
                {homeCount(t, s)}
                <small>/{t.each}</small>
              </span>
            </>
          ))}
        />
        <Tabletop
          board={shown}
          bottom={table.bottom}
          spots={spots}
          trail={trail}
          fresh={fresh}
          label={`Board. ${summary}`}
          onSpot={(p) => c && follow(tap(c, d, p))}
        />
        {(!result || hint) && (
          <div className="c-bar">
            {lead}
            <Status error={!!error}>{error || hint}</Status>
            {actions && <div className="c-actions">{actions}</div>}
          </div>
        )}
        {me !== null && !result && (
          <div className="c-hand" data-folded={folded || undefined}>
            <Hand
              cards={folded ? state.folded : state.hand}
              label={folded ? 'Your folded hand' : 'Your hand'}
              empty="Waiting for the next deal"
              onPlay={
                pickable
                  ? (x) => {
                      setFailed({ at: -1, why: '' });
                      setDraft(x === card && !out ? NONE : { ...NONE, card: x });
                    }
                  : undefined
              }
              playable={pickable && !stuck ? (x) => cards.includes(x) : undefined}
              selected={pickable ? (x) => x === card : undefined}
            />
          </div>
        )}
      </div>
    </Board>
  );
}

function article(c: PlayingCard) {
  const name = cardName(c).split(' ')[0].toLowerCase();
  return `${name === 'ace' || name === 'eight' ? 'an' : 'a'} ${name}`;
}
