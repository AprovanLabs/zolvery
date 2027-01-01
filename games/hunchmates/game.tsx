import { useRef, useState } from 'react';
import {
  Board,
  Button,
  Controls,
  choiceSetting,
  countOf,
  defineGame,
  Heading,
  type Point,
  playSound,
  Row,
  Stat,
  Stats,
  Tile,
  useCover,
  useDraft,
  useKeepFocus,
  useKeys,
  useRecap,
  useReveal,
  useSend,
  useSound,
  useTable,
  type ViewProps,
} from 'zolvery';
import { hunch } from './bot';
import { HunchMap } from './map';
import {
  bank,
  carryOn,
  end,
  FULL,
  type Played,
  pin,
  pinned,
  ROUNDS,
  setup,
  totalOf,
  turn,
  view,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Hunchmates',
  description: 'Secretly pin the spot on the map you think everyone else will choose.',
  seats: [2, 8],
  shared: true,
  coop: true,
  settings: {
    rounds: choiceSetting('Rounds', [5, ROUNDS, 12], ROUNDS),
    target: choiceSetting(
      'Target',
      [
        { value: 'easy', label: 'Easy' },
        { value: 'usual', label: 'Normal' },
        { value: 'hard', label: 'Hard' },
      ],
      'usual',
      'How many points the team needs to win.',
    ),
  },
  setup: ({ seats, settings, random }) => setup(seats, settings, random),
  turn,
  moves: {
    pin: (s, at: Point, { seat, random }) => pin(s, seat, at, random),
  },
  view,
  end,
  carryOn: { play: (s, _, { random }) => carryOn(s, random) },
  bot: (v, { strength, random }) => (v.now ? ['pin', hunch(v.now, strength, random)] : null),
});

function verdict(r: Played) {
  if (pinned(r.pins).length < 2) return 'Too few pins to score.';
  const got = `+${countOf(r.points)}`;
  if (r.points >= 9) return `Same hunch! ${got}`;
  if (r.points >= 7) return `Nicely done. ${got}`;
  if (r.points >= 4) return `Not bad. ${got}`;
  return `Far apart. ${got}`;
}

export default function View({ state: v, me, myTurn, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const send = useSend();
  const done = v.played.length;
  const recap = useRecap(done);
  const over = !v.now || !!result;
  // Gives the last reveal a moment before the result.
  useReveal(1, done, 1600);
  const [back, setBack] = useState<number | null>(null);

  const at = result && done ? (back ?? done - 1) : (recap.at ?? done);
  const past: Played | null = v.played[at] ?? null;
  const round = past ?? v.now!;
  const score = totalOf(over ? v.played : v.played.slice(0, at + 1));

  const key = `${done}:${me}`;
  const [draft, setDraft] = useDraft<Point | null>(null, key, 'pin');
  // On a shared device each player takes the screen before pinning.
  const handoff = useCover(!table.shared, key);
  const live = myTurn && !past && !over;
  const passing = live && !handoff.open;
  const picking = live && handoff.open;
  const own = past
    ? table.shared || me === null
      ? null
      : past.pins[me]
    : table.shared
      ? draft
      : (v.mine ?? draft);

  const box = useRef<HTMLDivElement>(null);
  const lock = () => {
    if (!picking || !draft) return;
    playSound('place');
    send(() => move('pin', draft));
  };
  useKeepFocus(`${key}:${past ? at : 'now'}:${passing}`);
  useSound(done, (was, now) => (now > was ? 'reveal' : null));
  useKeys(
    over
      ? undefined
      : (k) => {
          if (past) {
            if (k !== 'Enter') return;
            recap.next();
            return true;
          }
          if (passing && k === 'Enter') {
            handoff.show();
            return true;
          }
          if (!picking) return;
          if (k === 'Enter' && draft) {
            lock();
            return true;
          }
          if (k.startsWith('Arrow')) {
            const map = box.current?.querySelector<SVGElement>('svg[tabindex]');
            if (!map) return;
            map.focus({ preventScroll: true });
            map.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
            return true;
          }
        },
  );

  const waiting = v.ready.filter((r) => !r).length;
  const who = me === null ? '' : table.name(me);
  let status: string;
  if (past) status = verdict(past);
  else if (passing) status = `Pass to ${who}. Everyone else, look away.`;
  else if (picking)
    status = draft
      ? 'Tap again to move your pin.'
      : table.shared
        ? `${who}, pin where you think the others will.`
        : 'Pin where you think everyone else will.';
  else if (over) status = 'The game ended early.';
  else if (me === null) status = `Waiting for ${countOf(waiting, 'player')}`;
  else status = `Pin locked in. Waiting for ${waiting} more.`;

  const question = bank.text(round.prompt);
  return (
    <Board accent="clay" width={560} className="hunch">
      <Stats>
        <Stat label="Round" value={`${at + 1}/${v.rounds}`} />
        <Stat label="Score" value={score} tone={score >= v.goal ? 'good' : undefined} />
        <Stat label="Target" value={v.goal} />
      </Stats>
      <Heading className="h-ask">{question}</Heading>
      <HunchMap
        scene={at}
        ref={box}
        map={round.map}
        pins={past ? pinned(past.pins) : undefined}
        own={own}
        onPick={
          picking
            ? (p) => {
                if (!draft) playSound('tok', { force: 0.5 });
                setDraft(p);
              }
            : undefined
        }
        label={
          past
            ? `Map with ${countOf(pinned(past.pins).length, 'pin')}, worth ${past.points} of ${FULL} points.`
            : picking
              ? 'Map. Use the arrow keys to move your pin and Enter to lock it in.'
              : 'Map.'
        }
      />
      <Controls status={status} tone={past && past.points >= 7 ? 'good' : undefined} height={84}>
        {past && !over && (
          <Button primary onClick={recap.next}>
            Next round
          </Button>
        )}
        {passing && (
          <Button primary onClick={handoff.show}>
            I'm ready
          </Button>
        )}
        {picking && (
          <Button primary disabled={!draft} onClick={lock}>
            Lock in
          </Button>
        )}
      </Controls>
      {result && done > 0 && (
        <Row columns={done > 8 ? 6 : done} className="h-back">
          {v.played.map((r, i) => (
            <Tile
              key={i}
              label={`Round ${i + 1}, ${countOf(r.points)}`}
              selected={i === at}
              tone={i === at ? 'accent' : undefined}
              onClick={() => setBack(i)}
            >
              {r.points}
            </Tile>
          ))}
        </Row>
      )}
    </Board>
  );
}
