import type { CSSProperties } from 'react';
import {
  BattleControls,
  type BattleFace,
  Board,
  Button,
  battleFaces,
  CardNote,
  DeckBuilder,
  defineGame,
  Hand,
  type LaneNote,
  type LanePlace,
  LaneSide,
  Lanes,
  Purse,
  readLaneDrop,
  type Seat,
  Status,
  seatColor,
  useBeat,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { Art } from './art';
import { pickDeck, think } from './bot';
import { aimOf, CARDS, DECKS, GUILDS, type Guild, READY } from './cards';
import {
  type Ally,
  apply,
  choose,
  choosing,
  copy,
  endTurn,
  GATE,
  income,
  known,
  LANES,
  MOST_HELD,
  type News,
  outcome,
  over,
  type Play,
  play,
  pushes,
  ROUNDS,
  roundOf,
  type View as Seen,
  type State,
  see,
  start,
  tagOf,
  targets,
  textOf,
  turnOf,
  waiting,
  whyNot,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Gate and Gorge',
  description: 'Build a deck of odd allies and send them across three bridges to break a gate.',
  seats: 2,
  setup: ({ random }) => start(random),
  turn: waiting,
  moves: {
    choose(s, deck: string[], { seat, random }) {
      choose(s, seat, deck, random);
    },
    play(s, p: Play, { seat, random }) {
      play(s, seat, p, random);
    },
    advance(s, _, { seat, random }) {
      endTurn(s, seat, random);
    },
  },
  view: see,
  end: outcome,
  bot: (v, { seat, strength, random }) => {
    if (choosing(v)) return ['choose', pickDeck(random)];
    const m = think(v, seat, strength, random);
    if (!m) return ['advance'];
    return ['play', m[1] < 0 ? { card: m[0] } : { card: m[0], lane: m[1] }];
  },
  boards: {
    wins: {
      title: 'Most wins',
      period: 'week',
      keep: 'sum',
      forfeits: true,
      when: (_, f) => f.humans >= 2 && f.won,
      score: () => 1,
    },
  },
});

const WORDS = { cost: 'favors', one: 'favor', power: 'grit' };
const favors = (n: number) => `${n} ${n === 1 ? 'favor' : 'favors'}`;
const BRIDGES = ['left', 'middle', 'right'];

const faceOf = (id: string): BattleFace => {
  const c = CARDS[id];
  return {
    name: c.name,
    cost: c.cost,
    power: c.grit,
    tag: tagOf(id) || (c.grit === undefined ? 'Trick' : undefined),
    text: textOf(id),
    art: <Art id={id} />,
  };
};

const fieldFace = (a: Ally): BattleFace => {
  const base = CARDS[a.id].grit!;
  return {
    ...faceOf(a.id),
    cost: undefined,
    power: a.grit,
    change: a.grit > base ? 'up' : a.grit < base ? 'down' : undefined,
    state: a.lull ? 'Dozing' : a.fresh ? 'Arriving' : undefined,
    dim: !!a.lull,
  };
};

type Table = ReturnType<typeof useTable>;

const total = (e: News) => (e.push ?? []).reduce((n, p) => n + p.hit, 0);

function tell(e: News, t: Table, me: Seat | null): string {
  if (e.card) return `${t.say(e.by, 'play', 'plays')} ${CARDS[e.card].name}.`;
  const hit = total(e);
  const gate = 1 - e.by === me ? 'your gate' : 'the gate';
  if (hit)
    return `${t.say(e.by, 'advance', 'advances')} and ${e.by === me ? 'hit' : 'hits'} ${gate} for ${hit}.`;
  if (e.push?.some((p) => p.clash)) return `${t.say(e.by, 'clash', 'clashes')} on the bridges.`;
  return `${t.say(e.by, 'end', 'ends')} the turn.`;
}

export default function View(props: ViewProps<typeof game>) {
  return choosing(props.state) ? <Setup {...props} /> : <Battle {...props} />;
}

function Setup({ me, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const [error, setError] = useDraft('', 'setup');
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  return (
    <Board accent="stone" width={520} fill={false} className="gorge gorge-setup">
      <DeckBuilder
        rules={DECKS}
        decks={READY}
        face={faceOf}
        words={WORDS}
        art={(d) => <Art id={GUILDS[d.id as Guild].face} />}
        detail="Break the rival gate on the far side of Orrisfell Gorge."
        error={error}
        keep="deck"
        waiting={
          result
            ? 'The match ended early.'
            : me === null
              ? 'Players are choosing decks…'
              : table.active
                ? undefined
                : 'Waiting for your rival to choose…'
        }
        onPlay={(deck) => send(() => move('choose', deck))}
      />
    </Board>
  );
}

type Look = { hand: number } | { seat: Seat; lane: number } | null;

function Battle({ state: v, me, result, move, seq }: ViewProps<typeof game>) {
  const table = useTable();
  const near = table.bottom;
  const far = 1 - near;
  const last = v.last;

  const beat = useBeat<Seen>(v, (was, now) => {
    const e = now.last;
    if (!e || e.n === was.last?.n || e.by === me) return null;
    const hit = total(e);
    return {
      by: e.by,
      at: hit ? 1 - e.by : null,
      text: tell(e, table, me),
      detail: e.card && CARDS[e.card].grit === undefined ? textOf(e.card) : undefined,
      tone: hit && me !== null ? 'bad' : undefined,
    };
  });

  const live = table.active && me !== null && !beat.busy;
  const [look, setLook] = useDraft<Look>(null);
  const [held, setHeld] = useDraft<number | null>(null);
  const [aim, setAim] = useDraft<number | null>(null);
  const [error, setError] = useDraft('');
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  useKeepFocus(live && seq);

  const here: State = known(v, me ?? near);
  const open = (id: string) => (live ? targets(here, me!, id) : []);
  const at = held ?? (look && 'hand' in look ? look.hand : null);
  const chosen = at !== null ? (v.hand[at] ?? null) : null;
  const options = chosen ? open(chosen) : [];
  const anywhere = options[0] === -1;
  const seen = look && 'seat' in look ? v.sides[look.seat].lanes[look.lane] : null;

  const select = (l: Look) => {
    setLook(l);
    setAim(null);
    setError('');
  };
  const go = (card: string, lane: number) => {
    if (live) send(() => move('play', lane < 0 ? { card } : { card, lane }));
  };
  const advance = () => {
    if (live) send(() => move('advance'));
  };

  useKeys((key, e) => {
    if (e.repeat) return;
    if (key === 'Escape' && look) {
      select(null);
      return true;
    }
    const i = key.length === 1 ? Number(key) - 1 : -1;
    if (chosen && options.length && !anywhere && i >= 0 && i < LANES) {
      if (options.includes(i)) go(chosen, i);
      return true;
    }
    if (i >= 0 && i < v.hand.length) {
      select(i === at ? null : { hand: i });
      return true;
    }
    if (key === 'Enter' && chosen && anywhere) {
      go(chosen, -1);
      return true;
    }
    if ((key === 'a' || key === 'A') && live) {
      advance();
      return true;
    }
  });

  const turn = result || over(v) ? null : turnOf(v);
  const sideOf = (id: string, seat: Seat) => (aimOf(id) === 'across' ? 1 - seat : seat);

  // What the board would look like with the chosen card played where aimed.
  let shown: State = here;
  const tryAt = anywhere ? -1 : aim !== null && options.includes(aim) ? aim : null;
  if (chosen && tryAt !== null && me !== null) {
    shown = copy(here);
    apply(shown, me, chosen, tryAt);
  }
  const mover = turn ?? near;
  const next = pushes(shown.sides[mover].lanes, shown.sides[1 - mover].lanes);
  const now = pushes(v.sides[near].lanes, v.sides[far].lanes);
  const damage = now.reduce((n, p) => n + p.hit, 0);

  const place = (seat: Seat, lane: number): LanePlace => {
    const a = v.sides[seat].lanes[lane];
    const target = !!chosen && !anywhere && options.includes(lane) && sideOf(chosen, me!) === seat;
    const where = `${BRIDGES[lane]} bridge`;
    const face = a ? fieldFace(a) : undefined;
    const what = a
      ? `${table.whose(seat)} ${CARDS[a.id].name}, grit ${a.grit}${face!.state ? `, ${face!.state}` : ''}. ${face!.text}`
      : `${table.whose(seat)} end of the ${where}, empty`;
    if (target)
      return {
        card: a?.id ?? null,
        face,
        target,
        label: `Play ${CARDS[chosen!].name} on the ${where}${a ? `. ${what}` : ''}`,
        onClick: () => go(chosen!, lane),
        onAim: (on) => setAim(on ? lane : null),
      };
    if (!a) return { card: null, label: what };
    const on = !!look && 'seat' in look && look.seat === seat && look.lane === lane;
    return {
      card: a.id,
      face,
      label: what,
      selected: on,
      onClick: () => select(on ? null : { seat, lane }),
    };
  };

  const note = (lane: number): LaneNote | null => {
    if (turn === null) return null;
    const p = next[lane];
    const a = shown.sides[mover].lanes[lane];
    if (!a) return null;
    const way = mover === near ? 'up' : 'down';
    if (p.hit)
      return {
        text: `−${p.hit}`,
        way,
        tone: me === null ? 'soft' : mover === me ? 'good' : 'bad',
        label: `${BRIDGES[lane]} bridge: hits the gate for ${p.hit}`,
      };
    if (p.clash)
      return { text: 'Clash', way, tone: 'soft', label: `${BRIDGES[lane]} bridge: clash` };
    return null;
  };

  const side = (seat: Seat) => {
    const s = v.sides[seat];
    return (
      <LaneSide
        seat={seat}
        name={table.name(seat)}
        value={s.gate}
        max={GATE}
        label="Gate"
        art={<Art id="gate" />}
        active={(beat.busy ? beat.by : turn) === seat}
      >
        {seat !== near ? (
          <span>{s.held === 1 ? '1 card' : `${s.held} cards`}</span>
        ) : (
          <span>
            {result ? `Round ${roundOf(v)}` : `Round ${roundOf(v)}/${ROUNDS}`}
            {!result && <span className="gorge-income"> · +{favors(income(roundOf(v)))}</span>}
          </span>
        )}
        {!result && (
          <Purse
            value={s.favors}
            label="favors"
            one="favor"
            spend={seat === me && chosen && options.length ? CARDS[chosen].cost : 0}
          />
        )}
      </LaneSide>
    );
  };

  const faces = battleFaces((id) => ({ ...faceOf(id), dim: live && !open(id).length }), WORDS);
  const canPlay = live && v.hand.some((c) => open(c).length > 0);

  let hint: string;
  const moving = now.some((p) => p.hit || p.clash);
  if (result) hint = '';
  else if (!live) hint = last && last.by !== me ? tell(last, table, me) : table.waiting;
  else {
    const news =
      last && last.by !== me && last.push?.some((p) => p.hit || p.clash)
        ? `${tell(last, table, me)} `
        : '';
    const ask = !canPlay
      ? moving
        ? 'Nothing left to play. Advance.'
        : 'Nothing left to play. End your turn.'
      : roundOf(v) === ROUNDS
        ? 'Last round. Play your cards.'
        : v.turns < 2
          ? 'Your turn. Pick a card, then a bridge.'
          : news
            ? 'Your turn.'
            : moving
              ? 'Play a card or advance.'
              : 'Play a card or end your turn.';
    hint = news + ask;
  }

  const dropLane = (card: string, target: string) => {
    const o = open(card);
    if (target === 'board') return o[0] === -1 ? -1 : null;
    const d = readLaneDrop(target);
    if (!d || me === null || d.seat !== sideOf(card, me)) return null;
    return o.includes(d.lane) ? d.lane : null;
  };

  const aside = !chosen
    ? undefined
    : !live
      ? undefined
      : !options.length
        ? whyNot(here, me!, chosen)
        : anywhere
          ? undefined
          : aimOf(chosen) === 'across'
            ? 'Pick a rival'
            : CARDS[chosen].grit === undefined
              ? 'Pick an ally'
              : 'Pick a bridge';

  return (
    <Board
      accent="stone"
      width={740}
      className="gorge"
      style={{ '--gorge-seat': seatColor(near) } as CSSProperties}
    >
      <Lanes
        count={LANES}
        label="Bridges"
        bottom={near}
        words={WORDS}
        place={place}
        note={note}
        drop="board"
        push={
          last?.push
            ? {
                id: last.n,
                seat: last.by,
                lanes: last.push.map((p) => (p.clash ? 'clash' : p.hit ? 'hit' : null)),
              }
            : null
        }
        top={side(far)}
        foot={side(near)}
      />
      {!(result && !seen) && (
        <BattleControls
          note={
            <CardNote
              face={error ? null : chosen ? faceOf(chosen) : seen ? fieldFace(seen) : null}
              words={WORDS}
              aside={
                aside ?? (seen?.lull ? 'Dozing' : seen?.fresh ? 'Advances next turn' : undefined)
              }
            >
              {(!result || error) && (
                <Status
                  error={!!error}
                  turn={live ? me : null}
                  beat={beat}
                  tone={
                    !result && live && last && last.by !== me && total(last) ? 'bad' : undefined
                  }
                >
                  {error || hint}
                </Status>
              )}
            </CardNote>
          }
          action={
            me !== null && !result ? (
              anywhere && chosen ? (
                <Button primary onClick={() => go(chosen, -1)}>
                  Play {CARDS[chosen].name}
                </Button>
              ) : (
                <Button primary={!options.length} disabled={!live} onClick={advance}>
                  {!live
                    ? 'Waiting…'
                    : damage
                      ? `Advance and hit for ${damage}`
                      : now.some((p) => p.clash)
                        ? 'Advance and clash'
                        : 'End turn'}
                </Button>
              )
            ) : null
          }
        >
          {me !== null && !result && (
            <Hand
              className="gorge-hand"
              cards={v.hand}
              faces={faces}
              layout="rack"
              size={92}
              holds={MOST_HELD}
              empty="No cards in hand"
              onPlay={(_, i) => {
                if (i === at && chosen && anywhere) return go(chosen, -1);
                select(i === at ? null : { hand: i });
                // Keyboard players move on to where the card can go.
                if (i !== at && document.activeElement?.matches('.gorge-hand :focus-visible'))
                  requestAnimationFrame(() =>
                    document
                      .querySelector<HTMLElement>('.z-lane-place[data-target]')
                      ?.focus({ preventScroll: true }),
                  );
              }}
              selected={(_, i) => i === at}
              drop={
                live
                  ? {
                      onDrag: (c, i) => {
                        setHeld(c ? i : null);
                        if (c) select(null);
                      },
                      accepts: (c, t) => dropLane(c, t) !== null,
                      onDrop: (c, t) => {
                        const l = dropLane(c, t);
                        if (l !== null) go(c, l);
                      },
                    }
                  : undefined
              }
            />
          )}
        </BattleControls>
      )}
    </Board>
  );
}
