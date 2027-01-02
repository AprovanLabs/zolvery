import {
  Badge,
  Board,
  Button,
  Controls,
  defineGame,
  LetterRack,
  Panel,
  refuse,
  Row,
  Stat,
  Stats,
  Status,
  sharedWords,
  tilesFor,
  useDraft,
  useSend,
  useSound,
  useSpelling,
  type ViewProps,
} from 'zolvery';
import { useState } from 'react';

const words = sharedWords();
const points = (w: string) => w.length - 2 + (w.length === 7 ? 5 : 0);
const list = (rack: string) => words.spelled(rack, { shortest: 3 });

export const game = defineGame({
  name: 'Scramblewell',
  description: 'Unscramble seven letters into as many words as you can.',
  daily: {},
  setup: ({ random }) => {
    let rack = '';
    let targets: string[] = [];
    // A few tries to find letters that make plenty of words.
    for (let i = 0; i < 4 && targets.length < 20; i++) {
      const seed = words.pick(7, random);
      let mixed = random.shuffle(seed.split('')).join('');
      if (mixed === seed) mixed = seed.slice(3) + seed.slice(0, 3);
      const found = list(mixed);
      if (found.length > targets.length) {
        rack = mixed;
        targets = found;
      }
    }
    return { rack, targets, found: [] as string[], score: 0, done: false };
  },
  moves: {
    guess(s, w: string) {
      if (s.done) refuse('The game is over');
      if (typeof w !== 'string' || w.length < 3) refuse('Use at least 3 letters');
      if (w !== w.toLowerCase() || !tilesFor(s.rack, w)) refuse('Use only these letters');
      if (s.found.includes(w)) refuse('Already found');
      if (!words.has(w)) refuse('Not in the word list');
      s.found.push(w);
      s.score += points(w);
    },
    finish(s) {
      s.done = true;
    },
  },
  view: (s) => {
    const left = s.targets.filter((w) => !s.found.includes(w));
    const over = s.done || left.length === 0;
    return {
      rack: s.rack,
      found: s.found,
      score: s.score,
      total: s.targets.length,
      common: s.targets.length - left.length,
      over,
      missed: over ? left : [],
    };
  },
  end: (s) =>
    s.done || s.targets.every((w) => s.found.includes(w))
      ? { winners: [0], label: `Scored ${s.score} with ${s.found.length} words` }
      : null,
  bot: (v) => {
    const next = list(v.rack).find((w) => !v.found.includes(w));
    return next ? ['guess', next] : ['finish'];
  },
  boards: {
    today: { title: 'Today', score: (s) => s.score, period: 'day', keep: 'first' },
  },
});

export default function View({ state, move, myTurn }: ViewProps<typeof game>) {
  const [note, setNote] = useState<{ text: string; good: boolean } | null>(null);
  const [sure, setSure] = useDraft(false);
  const send = useSend();
  const live = myTurn && !state.over;
  const spelling = useSpelling(state.rack, {
    listen: live,
    onEdit: () => setSure(false),
    onEnter: (w) => {
      if (!live || !w) return;
      send(() =>
        move('guess', w).then((o) => {
          setNote(
            o.ok
              ? { text: `${w.toUpperCase()} scores ${points(w)}!`, good: true }
              : { text: o.reason, good: false },
          );
          return o;
        }),
      );
      spelling.clear();
    },
  });
  useSound(state.score, (was, now) => (now > was ? 'good' : null));
  const found = [...state.found].sort((a, b) => b.length - a.length || a.localeCompare(b));

  return (
    <Board width={420} accent="sand" material="wood">
      <Stats>
        <Stat label="Score" value={state.score} big />
        <Stat label="Words" value={`${state.common}/${state.total}`} />
      </Stats>
      <LetterRack spelling={spelling} placeholder="Spell a word" disabled={!live} />
      <Status done={state.over} tone={!state.over && note ? (note.good ? 'good' : 'bad') : undefined}>
        {state.over
          ? `You scored ${state.score} points.`
          : (note?.text ?? 'Make words of 3 or more letters.')}
      </Status>
      <Controls toolbar={false} height={56}>
        {!state.over && (
          <>
            <Button onClick={() => spelling.shuffle()}>Shuffle</Button>
            <Button onClick={() => spelling.clear()}>Clear</Button>
            <Button primary disabled={!live} onClick={() => spelling.enter()}>
              Enter
            </Button>
          </>
        )}
      </Controls>
      <Panel title="Found">
        <Row>
          {found.length === 0 && <Badge>None yet</Badge>}
          {found.map((w) => (
            <Badge key={w} tone={w.length === 7 ? 'hold' : undefined}>
              {w.toUpperCase()}
            </Badge>
          ))}
        </Row>
      </Panel>
      {state.over && state.missed.length > 0 && (
        <Panel title="Missed">
          <Row>
            {state.missed.map((w) => (
              <Badge key={w}>{w.toUpperCase()}</Badge>
            ))}
          </Row>
        </Panel>
      )}
      {!state.over && (
        <Row>
          <Button disabled={!live} onClick={() => (sure ? send(() => move('finish')) : setSure(true))}>
            {sure ? 'Tap again to finish' : 'Finish game'}
          </Button>
        </Row>
      )}
    </Board>
  );
}
