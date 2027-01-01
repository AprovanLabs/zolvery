import {
  Beside,
  Board,
  Button,
  type Cell,
  Controls,
  CrosswordBoard,
  CrosswordTool,
  defineGame,
  Figure,
  type FigureLayers,
  type LaidTile,
  LetterRack,
  Seats,
  useBeat,
  useCrossword,
  useDraft,
  useKeepFocus,
  useRoom,
  useSend,
  useSpelling,
  useTable,
  type ViewProps,
} from 'zolvery';
import { choose } from './bot';
import {
  CLOVER,
  cloversIn,
  type Last,
  LONGEST,
  over,
  POINTS,
  patch,
  pointsFor,
  roundOf,
  type View as Seen,
  SHORTEST,
  turnOf,
} from './patch';
import { lay, outcome, start, swap, view, words } from './rules';
import './style.css';

export const game = defineGame({
  name: 'Cloverknot',
  description: 'Grow a shared crossword from letter tiles and pick the clovers in its path.',
  seats: [2, 4],
  setup: ({ seats, random }) => start(seats, random),
  turn: turnOf,
  view,
  moves: {
    play(s, tiles: LaidTile[], { seat, random }) {
      lay(s, seat, tiles, random);
    },
    swap(s, letters: string, { seat, random }) {
      swap(s, seat, letters, random);
    },
  },
  end: outcome,
  bot: (s, { strength, random }) => choose(s, strength, random),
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

const LEAVES: FigureLayers = [
  'bM24.8 23.2C25.6 16.1 22.4 8.2 28 4.2C33.5 0.2 39 5.8 36.7 11.3C42.2 9 47.8 14.5 43.8 20C39.8 25.6 31.9 22.4 24.8 23.2z',
  'bM24.8 24.8C31.9 25.6 39.8 22.4 43.8 28C47.8 33.5 42.2 39 36.7 36.7C39 42.2 33.5 47.8 28 43.8C22.4 39.8 25.6 31.9 24.8 24.8z',
  'bM23.2 24.8C22.4 31.9 25.6 39.8 20 43.8C14.5 47.8 9 42.2 11.3 36.7C5.8 39 0.2 33.5 4.2 28C8.2 22.4 16.1 25.6 23.2 24.8z',
  'bM23.2 23.2C16.1 22.4 8.2 25.6 4.2 20C0.2 14.5 5.8 9 11.3 11.3C9 5.8 14.5 0.2 20 4.2C25.6 8.2 22.4 16.1 23.2 23.2z',
];
const LENGTHS = Array.from({ length: LONGEST - SHORTEST + 1 }, (_, k) => SHORTEST + k);
/** Height taken by everything around the patch, stacked and side by side. */
const AROUND = 290;
const AROUND_WIDE = 100;
const up = (w: string) => w.toUpperCase();
const clovers = (n: number) => (n === 1 ? 'a clover' : `${n} clovers`);

function Clover({ size }: { size?: number }) {
  return <Figure layers={LEAVES} size={size} color="var(--z-leaf)" />;
}

export default function View({ state, me, result, move }: ViewProps<typeof game>) {
  const table = useTable();
  const { board, rack, scores, picked, each, turns, last } = state;
  const done = over(state);

  const told = (l: Last) => {
    if (!l.word) return `${table.say(l.seat, 'swapped', 'swapped')} letters.`;
    const more = l.made > 1 ? ` + ${l.made - 1} more` : '';
    return `${table.say(l.seat, 'played', 'played')} ${up(l.word)}${more} for ${l.points}.`;
  };
  const beat = useBeat<Seen>(
    state,
    (was, now) => {
      const l = now.last;
      if (!l || now.turns <= was.turns) return null;
      return {
        by: l.seat,
        text: told(l),
        mark: l.word ? `+${l.points}` : undefined,
        sound: !l.word ? 'sweep' : l.clovers ? 'collect' : false,
      };
    },
    turns,
  );
  const playing = table.active && !done && !beat.busy;

  const [miss, setMiss] = useDraft('');
  const [swapping, setSwapping] = useDraft(false);
  const send = useSend((o) => {
    if (!o.ok) setMiss(o.reason);
  });
  useKeepFocus(playing && turns + 1);

  const submit = () => {
    if (!playing || !draft.play) return;
    if (draft.problem) return setMiss(draft.problem);
    const tiles = draft.laid;
    send(() => move('play', tiles));
  };
  const draft = useCrossword(patch, board, rack, {
    words,
    key: turns,
    listen: playing && !swapping,
    onEnter: submit,
    onChange: () => setMiss(''),
    onMiss: setMiss,
  });
  const trade = (letters: string) => {
    if (playing && letters) send(() => move('swap', letters));
  };
  const trading = useSpelling(rack, {
    key: `${turns}:${swapping}`,
    listen: playing && swapping,
    onEnter: trade,
  });

  const play = draft.play;
  const good = !!play && !play.problem;
  const value = good ? pointsFor(play, state.clovers) : 0;
  const gained = good ? cloversIn(play, state.clovers) : 0;
  const fresh = new Set(last?.cells);
  const grown = new Set(state.clovers);

  const cell = (i: number, l: string, laid: boolean): Cell | undefined => {
    const clover = grown.has(i) && (!l || laid);
    const recent = !laid && fresh.has(i);
    if (!clover && !recent && !laid) return undefined;
    return {
      label: clover ? `clover, ${CLOVER} points` : recent ? 'just played' : undefined,
      content: clover ? <Clover /> : undefined,
      className: clover ? 'ck-clover' : undefined,
      ...(recent && { seat: last!.seat, last: true }),
      ...(laid && { seat: me! }),
    };
  };

  const round = roundOf(state);
  let hint: string;
  if (done) hint = last ? told(last) : 'Every turn is played.';
  else if (result) hint = 'The game ended early.';
  else if (!table.active) hint = last ? `${told(last)} ${table.waiting}` : table.waiting;
  else if (swapping)
    hint = trading.word
      ? `Swap ${trading.word.length} ${trading.word.length === 1 ? 'letter' : 'letters'} and end your turn?`
      : 'Pick the letters to swap. Swapping uses your turn.';
  else if (play) {
    if (play.problem) hint = `${play.problem}.`;
    else {
      const made = play.words.map((w) => up(w.word));
      const list = made.length > 2 ? `${made[0]} + ${made.length - 1} more` : made.join(' + ');
      hint = `${list}${gained ? ` with ${clovers(gained)}` : ''} scores ${value}.`;
    }
  } else if (draft.onBoard!.held >= 0)
    hint = `Now tap a square for ${up(rack[draft.onBoard!.held])}.`;
  else if (draft.next >= 0) hint = `Add letters going ${draft.way}. Tap the arrow to turn.`;
  else {
    const ask = round === each ? 'Your last turn.' : 'Tap a square to start a word.';
    hint = last ? `${told(last)} ${ask}` : `${table.turnOf(me!)} ${ask}`;
  }

  const lengths = new Set(good ? play.words.map((w) => w.word.length) : []);
  const controls = me !== null && !result;
  const room = useRoom();
  const size = Math.max(
    24,
    Math.min(60, Math.floor((room.height - (room.portrait ? AROUND : AROUND_WIDE)) / 12) - 2),
  );

  return (
    <Board accent="leaf" width={1100} fill={false} className="cloverknot">
      <Seats
        compact
        scores={scores.map((n, i) => (
          <span key={i} className="ck-score">
            <span className="ck-points">{n}</span>
            <small className="ck-picked">
              <Clover size={14} />
              {picked[i]}
              <span className="z-hidden"> clovers</span>
            </small>
          </span>
        ))}
        beat={beat}
        label="Scores"
      />
      <Beside
        width={420}
        side={
          <>
            <div className="ck-facts">
              <span className="ck-round">
                <span>Turn</span>
                <b>
                  {round}/{each}
                </b>
              </span>
              <dl className="ck-scale" aria-label="Points by word length">
                <div className="ck-key" aria-hidden="true">
                  <dt>Letters</dt>
                  <dd>Points</dd>
                </div>
                {LENGTHS.map((n) => (
                  <div key={n} data-on={lengths.has(n) || undefined}>
                    <dt>
                      {n}
                      <span className="z-hidden"> letters</span>
                    </dt>
                    <dd>{POINTS[n]}</dd>
                  </div>
                ))}
                <div data-on={gained > 0 || undefined}>
                  <dt>
                    <Clover size={16} />
                    <span className="z-hidden">Clover</span>
                  </dt>
                  <dd>+{CLOVER}</dd>
                </div>
              </dl>
            </div>
            {controls &&
              (swapping ? (
                <LetterRack spelling={trading} bare="pick" />
              ) : (
                <LetterRack spelling={draft} disabled={!playing} />
              ))}
            <Controls
              className="ck-controls"
              status={hint}
              error={playing && miss ? `${miss}.` : null}
              tone={playing && swapping ? 'hold' : undefined}
              beat={beat}
            >
              {controls &&
                (swapping ? (
                  <>
                    <Button onClick={() => setSwapping(false)}>Cancel</Button>
                    <Button
                      onClick={() => {
                        for (let i = 0; i < rack.length; i++) trading.add(i);
                      }}
                    >
                      All
                    </Button>
                    <Button
                      primary
                      className="ck-play"
                      disabled={!trading.word}
                      onClick={() => trade(trading.word)}
                    >
                      Swap {trading.word.length || ''}
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      disabled={!playing}
                      onClick={() => {
                        draft.clear();
                        setMiss('');
                        setSwapping(true);
                      }}
                    >
                      Swap
                    </Button>
                    <CrosswordTool draft={draft} tool="shuffle" />
                    <CrosswordTool draft={draft} tool="clear" />
                    <Button
                      primary
                      className="ck-play"
                      disabled={!playing || !good}
                      onClick={submit}
                    >
                      {good ? `Play +${value}` : 'Play'}
                    </Button>
                  </>
                ))}
            </Controls>
          </>
        }
      >
        <CrosswordBoard draft={draft} cell={cell} label="Clover patch" maxCell={size} />
      </Beside>
    </Board>
  );
}
