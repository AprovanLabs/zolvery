import { useState } from 'react';
import {
  Badge,
  Board,
  Button,
  CardTable,
  Controls,
  defineGame,
  Figure,
  type FigureName,
  Hand,
  Heading,
  Panel,
  Row,
  refuse,
  Seats,
  Spread,
  TableBar,
  Tile,
  useSend,
  useTable,
  type Seat,
  type ViewProps,
} from 'zolvery';
import './style.css';

const RANK = ['', 'Squire', 'Page', 'Archer', 'Footman', 'Sergeant', 'Knight', 'Baron', 'Duke', 'Prince', 'King'];
const ART: FigureName[] = ['flag', 'sprout', 'leaf', 'arrow', 'shield', 'sword', 'flag', 'tower', 'gem', 'star', 'crown'];
const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const SEATS: Seat[] = [0, 1];

type Phase = 'muster' | 'pick' | 'clash' | 'strike' | 'over';
type Pair<T> = T[];

const beats = (a: number, b: number, upset: boolean) => {
  if (upset && a === 1 && b === 10) return true;
  if (upset && a === 10 && b === 1) return false;
  return a > b;
};

interface State {
  upset: boolean;
  phase: Phase;
  round: number;
  clash: number;
  sets: Pair<number[][] | null>;
  done: Pair<boolean[]>;
  active: Pair<number | null>;
  hand: Pair<number[]>;
  reserve: Pair<number | null>;
  card: Pair<number | null>;
  table: { base: number[]; extra: (number | null)[] } | null;
  asking: Seat[];
  choice: Pair<boolean | null>;
  spent: number[][];
  score: number[];
  glory: number[];
  pot: number;
  potGlory: number;
  last: { base: number[]; extra: (number | null)[]; winner: Seat | null; count: number } | null;
}

const top = (t: NonNullable<State['table']>, p: Seat) => t.extra[p] ?? t.base[p];

function leader(s: State): Seat | null {
  const a = top(s.table!, 0);
  const b = top(s.table!, 1);
  return beats(a, b, s.upset) ? 0 : beats(b, a, s.upset) ? 1 : null;
}

function ride(s: State, p: Seat, i: number) {
  s.active[p] = i;
  s.hand[p] = s.sets[p]![i].slice();
}

function resolve(s: State) {
  const t = s.table!;
  const winner = leader(s);
  const played = [...t.base, ...t.extra.filter((c): c is number => c !== null)];
  const count = s.pot + played.length;
  const glory = s.potGlory + played.reduce((a, b) => a + b, 0);
  if (winner === null) {
    s.pot = count;
    s.potGlory = glory;
  } else {
    s.score[winner] += count;
    s.glory[winner] += glory;
    s.pot = 0;
    s.potGlory = 0;
  }
  s.last = { base: t.base, extra: t.extra, winner, count };
  s.table = null;
  s.card = [null, null];
  s.phase = 'clash';
  s.clash++;
  if (s.clash < 3) return;
  for (const p of SEATS) {
    s.done[p][s.active[p]!] = true;
    s.active[p] = null;
  }
  s.clash = 0;
  s.round++;
  if (s.round === 3) s.phase = 'over';
  else if (s.round === 2) for (const p of SEATS) ride(s, p, s.done[p].indexOf(false));
  else s.phase = 'pick';
}

/** Offers the reserve to whoever isn't winning and still holds one. */
function offer(s: State) {
  const lead = leader(s);
  s.asking = SEATS.filter((p) => p !== lead && s.reserve[p] !== null);
  s.choice = [null, null];
  if (s.asking.length) s.phase = 'strike';
  else resolve(s);
}

export const game = defineGame({
  name: 'Joust',
  description: 'Split your army into three lances, then duel card by card with one champion held in reserve.',
  seats: 2,
  settings: { upset: { type: 'toggle', label: 'Squire unhorses King', default: true } },
  setup: ({ settings }): State => ({
    upset: settings.upset !== false,
    phase: 'muster',
    round: 0,
    clash: 0,
    sets: [null, null],
    done: [[false, false, false], [false, false, false]],
    active: [null, null],
    hand: [[], []],
    reserve: [null, null],
    card: [null, null],
    table: null,
    asking: [],
    choice: [null, null],
    spent: [[], []],
    score: [0, 0],
    glory: [0, 0],
    pot: 0,
    potGlory: 0,
    last: null,
  }),
  turn: (s) => {
    if (s.phase === 'muster') return SEATS.filter((p) => !s.sets[p]);
    if (s.phase === 'pick') return SEATS.filter((p) => s.active[p] === null);
    if (s.phase === 'clash') return SEATS.filter((p) => s.card[p] === null);
    return s.asking.filter((p) => s.choice[p] === null);
  },
  moves: {
    muster(s, sets: number[][], { seat }) {
      if (s.phase !== 'muster' || s.sets[seat]) refuse('Your lances are set');
      if (!Array.isArray(sets) || sets.length !== 3 || !sets.every((l) => Array.isArray(l) && l.length === 3))
        refuse('Make three lances of three');
      const flat = sets.flat();
      if (new Set(flat).size !== 9 || !flat.every((c) => ALL.includes(c))) refuse('Use nine different cards');
      s.sets[seat] = sets.map((l) => l.slice().sort((a, b) => b - a));
      s.reserve[seat] = ALL.find((c) => !flat.includes(c))!;
      if (s.sets[0] && s.sets[1]) s.phase = 'pick';
    },
    pick(s, i: number, { seat }) {
      if (s.phase !== 'pick' || s.active[seat] !== null) refuse('Not time to choose a lance');
      if (![0, 1, 2].includes(i) || s.done[seat][i]) refuse('That lance is spent');
      ride(s, seat, i);
      if (s.active[0] !== null && s.active[1] !== null) s.phase = 'clash';
    },
    clash(s, c: number, { seat }) {
      if (s.phase !== 'clash' || s.card[seat] !== null) refuse('Not time to play a card');
      if (!s.hand[seat].includes(c)) refuse('That card is not in your lance');
      s.card[seat] = c;
      if (s.card[0] === null || s.card[1] === null) return;
      const base = [s.card[0], s.card[1]];
      for (const p of SEATS) {
        s.hand[p] = s.hand[p].filter((x) => x !== base[p]);
        s.spent[p].push(base[p]);
      }
      s.table = { base, extra: [null, null] };
      offer(s);
    },
    strike(s, yes: boolean, { seat }) {
      if (s.phase !== 'strike' || !s.asking.includes(seat) || s.choice[seat] !== null)
        refuse('You can’t use your reserve now');
      if (typeof yes !== 'boolean') refuse('Choose to strike or hold');
      const other = (1 - seat) as Seat;
      if (yes && !beats(s.reserve[seat]!, top(s.table!, other), s.upset)) refuse('Your reserve can’t beat that');
      s.choice[seat] = yes;
      if (s.asking.some((p) => s.choice[p] === null)) return;
      const strikers = s.asking.filter((p) => s.choice[p]);
      for (const p of strikers) {
        s.table!.extra[p] = s.reserve[p];
        s.spent[p].push(s.reserve[p]!);
        s.reserve[p] = null;
      }
      if (strikers.length) offer(s);
      else resolve(s);
    },
  },
  view: (s, seat) => ({
    upset: s.upset,
    phase: s.phase,
    round: s.round,
    clash: s.clash,
    score: s.score,
    pot: s.pot,
    spent: s.spent,
    table: s.table,
    last: s.last,
    asking: s.asking,
    holds: s.reserve.map((r) => r !== null),
    down: s.card.map((c) => c !== null),
    mine:
      seat === null
        ? null
        : {
            sets: s.sets[seat],
            done: s.done[seat],
            active: s.active[seat],
            hand: s.hand[seat],
            card: s.card[seat],
            reserve: s.reserve[seat],
            choice: s.choice[seat],
          },
  }),
  end: (s) => {
    if (s.phase !== 'over') return null;
    const [a, b] = s.score;
    const diff = a - b || s.glory[0] - s.glory[1];
    return {
      winners: diff > 0 ? [0] : diff < 0 ? [1] : [],
      label: a === b ? `${a}–${b} cards, settled by total strength` : `${Math.max(a, b)}–${Math.min(a, b)} cards`,
    };
  },
  bot: (v, { seat, random }) => {
    const mine = v.mine!;
    if (v.phase === 'muster') {
      const reserve = random.int(7, 10);
      const rest = ALL.filter((c) => c !== reserve).reverse();
      const tiers = [0, 3, 6].map((i) => random.shuffle(rest.slice(i, i + 3)));
      return ['muster', [0, 1, 2].map((i) => tiers.map((t) => t[i]))];
    }
    if (v.phase === 'pick') return ['pick', random.pick([0, 1, 2].filter((i) => !mine.done[i]))];
    if (v.phase === 'clash') {
      const hand = [...mine.hand].sort((a, b) => a - b);
      return ['clash', v.pot > 0 && random.next() < 0.7 ? hand[hand.length - 1] : random.pick(hand)];
    }
    const can = beats(mine.reserve!, top(v.table!, (1 - seat) as Seat), v.upset);
    const stake = v.pot + 2 + v.table!.extra.filter((c) => c !== null).length;
    const late = v.round === 2;
    return ['strike', can && (stake >= 3 || late || random.next() < 0.2)];
  },
});

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const FACES = {
  draw: (c: string) => (
    <span className="jf">
      <b>{ROMAN[+c]}</b>
      <Figure name={ART[+c]} size={22} />
    </span>
  ),
  name: (c: string) => `${RANK[+c]}, strength ${c}`,
};
const SUGGESTED = [10, 5, 2, 9, 6, 1, 8, 7, 3];

export default function View({ state: v, move, me, myTurn, result }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const [draft, setDraft] = useState<(number | null)[]>(() => Array(9).fill(null));
  const seat: Seat = me ?? 0;
  const foe = (1 - seat) as Seat;
  const mine = v.mine;
  const mustering = v.phase === 'muster' && !!mine && !mine.sets;
  const placed = draft.filter((c) => c !== null).length;
  const left = ALL.filter((c) => !draft.includes(c));
  const striking = v.phase === 'strike' && myTurn;

  const place = (c: string) => {
    const slot = draft.indexOf(null);
    if (slot >= 0) setDraft(draft.map((x, i) => (i === slot ? +c : x)));
  };

  // The table shows the clash in progress, or else the one just fought.
  const choosing = !v.table && (v.down[0] || v.down[1]);
  const shown = (p: Seat): (string | null)[] => {
    if (choosing) {
      if (p === seat && mine?.card != null) return [String(mine.card)];
      return v.down[p] ? [null] : [];
    }
    const t = v.table ?? v.last;
    if (!t) return [];
    return [t.base[p], t.extra[p]].filter((c): c is number => c !== null).map(String);
  };

  const news =
    !v.table && v.last
      ? v.last.winner === null
        ? `Tie! ${v.last.count} cards ride on the next clash. `
        : `${table.say(v.last.winner, 'You take', `${table.name(v.last.winner)} takes`)} ${v.last.count} cards. `
      : '';
  let status = table.waiting;
  if (result) status = result.label ?? '';
  else if (mustering) status = placed < 9 ? 'Tap cards to fill your lances. The last one is your reserve.' : `Reserve: ${RANK[left[0]]} (${ROMAN[left[0]]}).`;
  else if (striking) status = 'Unleash your reserve, or let the cards stand?';
  else if (myTurn && v.phase === 'pick') status = news + 'Choose your next lance.';
  else if (myTurn && v.phase === 'clash') status = news + 'Play a card face down.';
  else if (news) status = news + table.waiting;

  const canStrike = striking && beats(mine!.reserve!, top(v.table!, foe), v.upset);

  return (
    <Board accent="stone" width={440}>
      <Seats
        scores={v.score}
        notes={SEATS.map((p) => (v.holds[p] || v.phase === 'muster' ? 'Reserve ready' : 'Reserve used'))}
        compact
      />
      {mustering ? (
        <>
          {[0, 1, 2].map((l) => (
            <Panel key={l} title={`Lance ${l + 1}`}>
              <Row columns={3}>
                {[0, 1, 2].map((k) => {
                  const i = l * 3 + k;
                  const c = draft[i];
                  return c === null ? (
                    <Tile key={k} empty label="Empty place">
                      –
                    </Tile>
                  ) : (
                    <Tile
                      key={k}
                      label={`Remove ${RANK[c]}, strength ${c}`}
                      onClick={() => setDraft(draft.map((x, j) => (j === i ? null : x)))}
                    >
                      <span className="lance-face">
                        <b>{ROMAN[c]}</b>
                        <Figure name={ART[c]} size={22} />
                      </span>
                    </Tile>
                  );
                })}
              </Row>
            </Panel>
          ))}
          <Hand<string> cards={left.map(String)} faces={FACES} onPlay={placed < 9 ? place : undefined} layout="row" small label="Your unplaced cards" />
        </>
      ) : (
        <>
          <Heading kicker={v.pot ? `${v.pot} cards at stake from ties` : undefined}>
            {v.phase === 'muster' ? 'Mustering' : v.phase === 'over' ? 'The tourney is over' : `Round ${v.round + 1} of 3`}
          </Heading>
          <CardTable label="Clash">
            <TableBar>
              <span>{table.name(foe)}</span>
            </TableBar>
            <Spread<string> cards={shown(foe)} faces={FACES} label="Rival's card" />
            <Spread<string> cards={shown(seat)} faces={FACES} label="Your card" />
            <TableBar>
              <span>{table.name(seat)}</span>
            </TableBar>
          </CardTable>
        </>
      )}
      <Controls status={status}>
        {mustering && (
          <>
            <Button onClick={() => setDraft(SUGGESTED)}>Suggest</Button>
            <Button onClick={() => setDraft(Array(9).fill(null))}>Clear</Button>
            <Button
              primary
              disabled={placed < 9}
              onClick={() => send(() => move('muster', [0, 3, 6].map((i) => draft.slice(i, i + 3))))}
            >
              Ride out
            </Button>
          </>
        )}
        {striking && (
          <>
            <Button primary disabled={!canStrike} onClick={() => send(() => move('strike', true))}>
              {canStrike ? `Play reserve ${ROMAN[mine!.reserve!]}` : `Reserve ${ROMAN[mine!.reserve!]} is too weak`}
            </Button>
            <Button onClick={() => send(() => move('strike', false))}>Let it stand</Button>
          </>
        )}
      </Controls>
      {mine?.sets && v.phase === 'pick' && (
        <Row columns={3}>
          {mine.sets.map((l, i) => (
            <Tile
              key={i}
              caption={mine.done[i] ? 'Spent' : `Lance ${i + 1}`}
              disabled={mine.done[i] || !myTurn}
              selected={mine.active === i}
              onClick={() => send(() => move('pick', i))}
            >
              {l.map((c) => ROMAN[c]).join(' · ')}
            </Tile>
          ))}
        </Row>
      )}
      {mine && (v.phase === 'clash' || v.phase === 'strike') && (
        <Hand<string>
          cards={mine.hand.map(String)}
          faces={FACES}
          onPlay={myTurn && v.phase === 'clash' ? (c) => send(() => move('clash', +c)) : undefined}
          layout="row"
          label="Your lance"
        />
      )}
      {mine?.sets && v.phase !== 'over' && (
        <Row>
          <Badge figure="shield">
            {mine.reserve === null ? 'Reserve used' : `Your reserve: ${ROMAN[mine.reserve]} ${RANK[mine.reserve]}`}
          </Badge>
        </Row>
      )}
      {v.phase !== 'muster' && v.phase !== 'over' && (
        <Panel title={`${table.name(foe)}: cards not yet seen`}>
          <div className="opponent-cards">
            {ALL.map((c) => (
              <Badge key={c} struck={v.spent[foe].includes(c)}>
                {ROMAN[c]}
              </Badge>
            ))}
          </div>
        </Panel>
      )}
    </Board>
  );
}
