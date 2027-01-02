import { useState } from 'react';
import {
  type AnimalMood,
  Board,
  Button,
  Choice,
  Controls,
  DIFFICULTY,
  defineGame,
  playSound,
  puzzleBank,
  Row,
  refuse,
  type Strength,
  Tile,
  ToolButton,
  turnOfDay,
  useDraft,
  useEdits,
  useKeys,
  type ViewProps,
} from 'zolvery';
import { Face, Land } from './art';
import {
  ANIMALS,
  balance,
  give,
  type Island,
  LANDS,
  LOVE,
  left,
  NOBODY,
  reaches,
  read,
  score,
  start,
  totals,
  value,
  worth,
} from './island';
import { seatsFor } from './look';
import { IslandMap, type Spot } from './map';
import bank from './puzzles.txt';
import './style.css';

// `pnpm puzzles least-pleased` makes these islands.
export const islands = puzzleBank(bank);

interface Play extends Island {
  /** How the island is mirrored on screen. */
  way: number;
  own: number[];
  past: number[][];
}
interface State extends Play {
  best: number[];
  done: boolean;
}
type Seen = Play & { best: number[] | null };

/** [animal, parcel], or a step back. */
type Edit = [number, number] | 'undo' | 'clear';
const MEMORY = 40;

function edit(s: Play, e: Edit): Pick<Play, 'own' | 'past'> | string {
  if (e === 'undo') {
    if (!s.past.length) return 'Nothing to undo';
    return { own: s.past[s.past.length - 1], past: s.past.slice(0, -1) };
  }
  const past = [...s.past, s.own].slice(-MEMORY);
  if (e === 'clear') {
    if (left(s.own) === s.own.length - 3) return 'Nothing to clear';
    return { own: start(s), past };
  }
  if (!Array.isArray(e) || e.length !== 2) return 'Pick a parcel';
  const own = give(s, s.own, e[0], e[1]);
  return typeof own === 'string' ? own : { own, past };
}

const apply = (s: Seen, e: Edit): Seen => {
  const next = edit(s, e);
  return typeof next === 'string' ? s : { ...s, ...next };
};

export const game = defineGame({
  name: 'Least Pleased',
  description:
    'Share an island among three animals. Your score is how happy the least happy one is.',
  settings: { level: DIFFICULTY },
  daily: { optional: true, attempts: 1, distinct: 400 },
  setup({ settings, random, daily, day }): State {
    const on = daily ? day : null;
    const text = islands.pick(daily ? 'medium' : (settings.level as Strength), random, on);
    const s = read(text);
    return { ...s, way: turnOfDay(random, on) % 4, own: start(s), past: [], done: false };
  },
  moves: {
    give(s, edits: Edit[]) {
      if (!Array.isArray(edits) || !edits.length || edits.length > 50) refuse('Pick a parcel');
      for (const e of edits) {
        const next = edit(s, e);
        if (typeof next === 'string') refuse(next);
        Object.assign(s, next);
      }
    },
    finish(s) {
      if (left(s.own)) refuse('Share out every parcel first');
      s.done = true;
      s.past = [];
    },
  },
  view: ({ done, best, ...s }): Seen => ({ ...s, best: done ? best : null }),
  end(s) {
    if (!s.done) return null;
    const mine = score(s, s.own);
    const top = score(s, s.best);
    return {
      winners: mine >= top - 1 ? [0] : [],
      label:
        mine === top ? `A perfect split with ${mine} each` : `Scored ${mine} of ${top} possible`,
    };
  },
  bot(v) {
    const plan = balance(v, v.own);
    const own = v.own.slice();
    const edits: Edit[] = [];
    while (left(own)) {
      const i = own.findIndex((o, k) => o === NOBODY && reaches(v, own, plan[k], k));
      own[i] = plan[i];
      edits.push([plan[i], i]);
    }
    return edits.length ? ['give', edits] : ['finish'];
  },
  boards: {
    today: {
      title: "Today's island",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s) => score(s, s.own),
    },
  },
});

const nameOf = (s: Island, who: number) => ANIMALS[s.cast[who]].name;

export default function View({ move, myTurn, result }: ViewProps<typeof game>) {
  const edits = useEdits<Seen, Edit>(apply, (list) => move('give', list));
  const s = edits.state;
  const live = myTurn && !result && !s.best;
  // Shared with mini.ts, so choosing an animal by voice shows here.
  const [kept, setWho] = useDraft(0, 'island', 'who');
  const who = kept === 1 || kept === 2 ? kept : 0;
  const [look, setLook] = useState<'mine' | 'best'>('mine');
  const [note, setNote] = useState('');

  const seats = seatsFor(s.cast);
  const own = s.best && look === 'best' ? s.best : s.own;
  const sums = totals(s, own);
  const low = Math.min(...sums);
  const high = Math.max(...sums);
  const open = left(own);
  const fresh = open === own.length - 3;

  const mood = (k: number): AnimalMood => {
    if (fresh) return 'calm';
    if (sums[k] === low && low < high) return 'sad';
    return sums[k] > low || !open ? 'happy' : 'calm';
  };
  const choose = (k: number) => {
    setWho(k);
    setNote('');
  };
  const act = (e: Edit) => {
    setNote('');
    edits.add(e);
  };
  const pick = (i: number) => {
    const home = s.homes.indexOf(i);
    if (home >= 0) return choose(home);
    const next = give(s, s.own, who, i);
    if (typeof next === 'string') {
      // Land out of reach picks the animal that holds it.
      if (s.own[i] !== NOBODY) return choose(s.own[i]);
      setNote(`The ${nameOf(s, who).toLowerCase()}'s land has to stay in one piece.`);
      return;
    }
    if (s.own[i] === who) playSound('take', { force: 0.6 });
    else playSound('place', { pitch: value(s, who, i) === LOVE ? 5 : value(s, who, i) ? 0 : -4 });
    act([who, i]);
  };
  useKeys(
    live
      ? (k) => {
          if (k === '1' || k === '2' || k === '3') choose(Number(k) - 1);
          else if ((k === 'u' || k === 'z' || k === 'Backspace') && s.past.length) act('undo');
          else return;
          return true;
        }
      : undefined,
  );

  const spot = (i: number): Spot => {
    const home = s.homes.indexOf(i);
    const holder = own[i];
    // After the end each parcel shows what its holder gets.
    const judge = s.best ? holder : who;
    const v = value(s, judge, i);
    const can = live && holder !== who && reaches(s, own, who, i);
    const land = LANDS[s.land[i]];
    const held =
      home >= 0
        ? `, ${nameOf(s, home)}'s home`
        : holder !== NOBODY
          ? `, ${nameOf(s, holder)}'s`
          : '';
    return {
      label: `${land}${held}, worth ${v}${can ? ', in reach' : ''}`,
      open: can,
      home: home >= 0,
      content: (
        <>
          <span className="lp-art">
            {home >= 0 ? (
              <Face animal={s.cast[home]} mood={mood(home)} />
            ) : (
              <Land land={s.land[i]} />
            )}
          </span>
          <span
            className={holder === NOBODY || home >= 0 ? 'lp-chip' : 'lp-chip z-appear'}
            key={holder}
          >
            {home >= 0 && <Land land={s.land[i]} />}
            <b data-v={v}>{v}</b>
          </span>
        </>
      ),
    };
  };

  const name = nameOf(s, who).toLowerCase();
  let status = '';
  if (live) {
    if (!open) status = 'All shared. Trade land or finish.';
    else if (fresh) status = `Tap land next to the ${name} to share it.`;
    else status = `${open} left. Giving land to the ${name}.`;
  }

  const me = ANIMALS[s.cast[who]];
  const tastes = [me.loves, me.likes];
  const shown = s.best && look === 'best' ? 'Best score' : 'Score';

  return (
    <Board accent="stone" width={460} className="lp">
      <Row columns={3} className="lp-cast">
        {s.cast.map((a, k) => (
          <Tile
            key={a}
            seat={seats[k]}
            selected={live && k === who}
            onClick={live ? () => choose(k) : undefined}
            label={`${ANIMALS[a].name}, ${sums[k]}${sums[k] === low && low < high ? ', least pleased' : ''}`}
            caption={
              <>
                <i className="lp-mark" data-own={k} />
                {ANIMALS[a].name}
              </>
            }
          >
            <Face animal={a} mood={mood(k)} />
            <span className="z-bump" key={sums[k]}>
              {sums[k]}
            </span>
          </Tile>
        ))}
      </Row>
      <div className="lp-under">
        {s.best ? (
          <Choice
            label="Show"
            value={look}
            onChange={setLook}
            options={[
              { value: 'mine', label: 'Your split' },
              { value: 'best', label: 'Best split' },
            ]}
          />
        ) : (
          <ul className="lp-tastes" aria-label={`What the ${name} likes`}>
            {tastes.map((land) => (
              <li key={land} data-v={worth(s.cast[who], land)}>
                <Land land={land} />
                {LANDS[land]} <b>{worth(s.cast[who], land)}</b>
              </li>
            ))}
          </ul>
        )}
        <div className="lp-score">
          <span>{shown}</span>
          <b className="z-bump" key={low}>
            {low}
          </b>
        </div>
      </div>
      <IslandMap
        points={s.points}
        way={s.way}
        own={own}
        spot={spot}
        first={s.homes[0]}
        who={who}
        seats={seats}
        onPick={live ? pick : undefined}
      />
      <Controls status={status} error={live && note ? note : null}>
        {live && (
          <>
            <ToolButton tool="undo" disabled={!s.past.length} onClick={() => act('undo')} />
            <ToolButton tool="clear" disabled={fresh} onClick={() => act('clear')} />
            <Button primary disabled={open > 0} onClick={() => edits.after(() => move('finish'))}>
              {open ? 'Finish' : `Finish with ${low}`}
            </Button>
          </>
        )}
      </Controls>
    </Board>
  );
}
