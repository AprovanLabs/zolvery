import type { CSSProperties } from 'react';
import {
  Board,
  Button,
  type Cell,
  defineGame,
  Grid,
  Heading,
  Meter,
  Row,
  useDraft,
  useKeepFocus,
  useKeys,
  useRoom,
  useSend,
  type ViewProps,
} from 'zolvery';
import {
  BONUS,
  begin,
  bonusFor,
  FEWEST,
  guess,
  link,
  MOST,
  next,
  points,
  SIZE,
  type State,
  scoreOf,
  total,
  wordOf,
} from './links';
import './style.css';

const CELLS = Array.from({ length: SIZE }, (_, i) => i);
const NONE: number[] = [];

export const game = defineGame({
  name: 'Link a Few',
  description:
    'Secretly pick a few words and link them with one spoken clue. Everyone else tries to find them.',
  settings: { players: { type: 'number', label: 'Players', min: 2, max: 8, default: 4 } },
  setup: ({ random, settings }): State => begin(Number(settings.players), random),
  moves: {
    link(s, cells: number[]) {
      link(s, cells);
    },
    guess(s, cells: number[]) {
      guess(s, cells);
    },
    next(s, _, { random }) {
      next(s, random);
    },
  },
  end(s) {
    if (s.phase !== 'over') return null;
    const n = total(s);
    return n >= s.target
      ? { winners: [0], label: `Target reached with ${points(n)}` }
      : { winners: [], label: `${points(n)}, ${s.target - n} short of the target` };
  },
  bot(s, { random }) {
    if (s.phase === 'pick') return ['link', random.shuffle(CELLS).slice(0, random.int(2, 4))];
    if (s.phase === 'guess') {
      const others = random.shuffle(CELLS.filter((c) => !s.picks.includes(c)));
      return ['guess', s.picks.map((c, i) => (random.next() < 0.8 ? c : others[i]))];
    }
    return s.phase === 'reveal' ? ['next'] : null;
  },
});

const MARKS = {
  found: { sign: '✓', text: 'Found', tone: 'good' },
  wrong: { sign: '✕', text: 'Wrong', tone: 'bad' },
  missed: { sign: '', text: 'Missed', tone: 'accent' },
} as const;

export default function View({ state: s, move, myTurn, seq }: ViewProps<typeof game>) {
  const send = useSend();
  const room = useRoom();
  const [chosen, setChosen] = useDraft(NONE);
  useKeepFocus(myTurn && seq);

  const shown = s.phase === 'reveal' || s.phase === 'over';
  const turn = shown ? s.played.length - 1 : s.played.length;
  const who = `Player ${(turn % s.players) + 1}`;
  const after = `Player ${((turn + 1) % s.players) + 1}`;
  const last = s.played[s.played.length - 1];
  const n = s.picks.length;
  const most = s.phase === 'pick' ? MOST : n;
  const k = chosen.length;
  const ready = myTurn && (s.phase === 'pick' ? k >= FEWEST : s.phase === 'guess' && k === n);
  const score = total(s);

  const toggle = (i: number) => {
    if (chosen.includes(i)) setChosen(chosen.filter((c) => c !== i));
    else if (k < most) setChosen([...chosen, i]);
  };
  const go = () => {
    if (!myTurn) return;
    if (s.phase === 'reveal') send(() => move('next'));
    else if (ready) send(() => move(s.phase === 'pick' ? 'link' : 'guess', chosen));
  };
  useKeys((key, e) => {
    if (key === 'Enter' && (ready || s.phase === 'reveal')) {
      if (!e.repeat) go();
      return true;
    }
    if (key === 'Escape' && k) {
      setChosen(NONE);
      return true;
    }
  });

  const cell = (i: number): Cell => {
    const id = s.board[i];
    const word = wordOf(id);
    const picked = s.picks.includes(i);
    const guessed = s.guesses.includes(i);
    const mark = !shown
      ? null
      : picked
        ? MARKS[guessed ? 'found' : 'missed']
        : guessed
          ? MARKS.wrong
          : null;
    const content = (
      <span className="l-face" style={{ '--l-len': Math.max(7, word.length) } as CSSProperties}>
        <b>{word}</b>
        {mark && (
          <small>
            {mark.sign && <span aria-hidden="true">{mark.sign} </span>}
            {mark.text}
          </small>
        )}
      </span>
    );
    if (shown)
      return {
        content,
        piece: id,
        label: mark ? `${word}, ${mark.text.toLowerCase()}` : word,
        tone: mark?.tone,
        dim: !mark,
        disabled: true,
        won: mark === MARKS.found && !!bonusFor(last),
      };
    const on = chosen.includes(i);
    return {
      content,
      piece: id,
      label: word,
      selected: on,
      tone: on ? 'accent' : undefined,
      disabled: !myTurn || (!on && k >= most),
    };
  };

  let title: string;
  let detail: string;
  let action = '';
  if (s.phase === 'pick') {
    title = `${who}, pick 2 to 4 words`;
    detail =
      k < FEWEST
        ? 'Keep the screen to yourself. Choose words one clue can link.'
        : `Worth ${points(k + BONUS[k])} if all ${k} are found.`;
    action = k < FEWEST ? 'Hide picks' : `Hide ${k} picks`;
  } else if (s.phase === 'guess') {
    title = `Find ${n} words`;
    detail = `Listen for ${who}'s one-word clue, then choose together.`;
    action = k < n ? `Choose ${n - k} more` : 'Lock in';
  } else {
    const bonus = bonusFor(last);
    title = bonus
      ? `All ${n} found! +${scoreOf(last)}`
      : `${last.found} of ${n} found · +${last.found}`;
    detail = bonus
      ? `${points(last.found)} and a bonus of ${bonus}.`
      : score >= s.target
        ? 'The target is yours.'
        : s.phase === 'over'
          ? 'That was the last turn.'
          : `${points(s.target - score)} to go.`;
    action = `Pass to ${after}`;
  }

  const wide = !room.portrait;
  return (
    <Board accent="sky" width={wide ? 640 : 480} className="links">
      <div className="l-score">
        <Meter label="Score" value={score} max={s.target} bar tone="accent" />
      </div>
      <Heading kicker={`Turn ${turn + 1} of ${s.turns}`} detail={detail}>
        {title}
      </Heading>
      <Grid
        className="l-words"
        label="Words"
        columns={wide ? 4 : 3}
        rows={wide ? 3 : 4}
        look="raised"
        gap={8}
        aspect={wide ? 1.7 : room.height < 620 ? 1.7 : 1.4}
        maxCell={150}
        motion="place"
        cell={cell}
        onCell={toggle}
      />
      {s.phase !== 'over' && (
        <Row className="l-actions">
          <Button primary disabled={!myTurn || (!ready && s.phase !== 'reveal')} onClick={go}>
            {action}
          </Button>
        </Row>
      )}
    </Board>
  );
}
