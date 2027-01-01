import type { SourceFiles } from '../platform/editor';

export interface Template {
  id: string;
  title: string;
  description: string;
  files: SourceFiles;
}

const pig = `import { Board, Button, Die, defineGame, refuse, Seats, type ViewProps } from 'zolvery';

const GOAL = 50;

export const game = defineGame({
  name: 'Pig',
  description: 'Push your luck. First to 50 wins.',
  seats: [2, 4],
  setup: ({ seats }) => ({ scores: Array<number>(seats).fill(0), turn: 0, pot: 0, die: 1 }),
  turn: (s) => s.turn,
  moves: {
    roll(s, _, { random }) {
      s.die = random.die();
      if (s.die > 1) {
        s.pot += s.die;
        return;
      }
      s.pot = 0;
      s.turn = (s.turn + 1) % s.scores.length;
    },
    hold(s) {
      if (!s.pot) refuse('Roll first');
      s.scores[s.turn] += s.pot;
      s.pot = 0;
      s.turn = (s.turn + 1) % s.scores.length;
    },
  },
  end: (s) => {
    const seat = s.scores.findIndex((n) => n >= GOAL);
    return seat < 0 ? null : { winners: [seat] };
  },
  bot: (s, { seat }) => (s.pot >= 15 || s.scores[seat] + s.pot >= GOAL ? ['hold'] : ['roll']),
  boards: {
    wins: { title: 'Wins', period: 'week', keep: 'sum', score: (_, f) => (f.won ? 1 : 0) },
  },
});

export default function View({ state, move, myTurn, result }: ViewProps<typeof game>) {
  return (
    <Board width={400}>
      <Seats scores={state.scores} />
      <Die value={state.die} selected={state.pot > 0} />
      <p style={{ margin: 0 }}>
        {result
          ? 'Thanks for playing.'
          : myTurn
            ? \`Pot: \${state.pot}. Roll or hold.\`
            : \`Pot: \${state.pot}\`}
      </p>
      <div style={{ display: 'flex', gap: 12 }}>
        <Button disabled={!myTurn || !state.pot} onClick={() => move('hold')}>
          Hold {state.pot}
        </Button>
        <Button primary disabled={!myTurn} onClick={() => move('roll')}>
          Roll
        </Button>
      </div>
    </Board>
  );
}
`;

const pigTest = `import { expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';

it('refuses to hold an empty pot', async () => {
  const m = await play(game);
  expect(await m.refused(['hold'])).toBe('Roll first');
});

it('ends with one winner', async () => {
  const m = await play(game);
  await m.autoplay();
  expect(m.result?.winners).toHaveLength(1);
});
`;

const guess = `import { Board, Button, defineGame, refuse, type ViewProps } from 'zolvery';

const NUMBERS = Array.from({ length: 20 }, (_, i) => i + 1);
const TRIES = 5;

export const game = defineGame({
  name: 'Daily Number',
  description: 'Find today’s secret number in five guesses.',
  daily: { content: ({ random }) => random.pick(NUMBERS) },
  setup: ({ content }) => ({ secret: content as number, guesses: [] as number[] }),
  moves: {
    guess(s, n: number) {
      if (!NUMBERS.includes(n)) refuse('Pick a number from 1 to 20');
      if (s.guesses.includes(n)) refuse('You tried that one');
      s.guesses.push(n);
    },
  },
  view: (s) => {
    const last = s.guesses.at(-1);
    const solved = last === s.secret;
    const over = solved || s.guesses.length >= TRIES;
    return {
      guesses: s.guesses,
      left: TRIES - s.guesses.length,
      hint: last === undefined || solved ? null : last < s.secret ? 'higher' : 'lower',
      secret: over ? s.secret : null,
    };
  },
  end: (s) => {
    if (s.guesses.at(-1) === s.secret)
      return { winners: [0], label: \`Found it in \${s.guesses.length}\` };
    return s.guesses.length >= TRIES ? { winners: [], label: 'Out of guesses' } : null;
  },
  bot: (v) => {
    let low = 1;
    let high = 20;
    for (const g of v.guesses.slice(0, -1)) {
      if (g < v.guesses.at(-1)!) low = Math.max(low, g + 1);
      else high = Math.min(high, g - 1);
    }
    const last = v.guesses.at(-1);
    if (last !== undefined) {
      if (v.hint === 'higher') low = last + 1;
      else high = last - 1;
    }
    return ['guess', Math.floor((low + high) / 2)];
  },
  boards: {
    today: {
      title: 'Today',
      period: 'day',
      order: 'asc',
      keep: 'first',
      score: (s, f) => (f.won ? s.guesses.length : null),
    },
  },
});

export default function View({ state, move, myTurn }: ViewProps<typeof game>) {
  const open = NUMBERS.filter((n) => !state.guesses.includes(n));
  return (
    <Board width={440}>
      <h2 style={{ margin: 0, font: '800 28px var(--z-display)' }}>
        {state.secret ?? (state.hint ? \`Go \${state.hint}\` : 'Pick a number')}
      </h2>
      <p style={{ margin: 0, color: 'var(--z-muted)' }}>
        {state.guesses.length ? \`Tried \${state.guesses.join(', ')}. \` : ''}
        {state.left} left
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
        {open.map((n) => (
          <Button key={n} disabled={!myTurn} onClick={() => move('guess', n)}>
            {n}
          </Button>
        ))}
      </div>
    </Board>
  );
}
`;

const creative = `import {
  Board,
  dayNumber,
  defineGame,
  EntryField,
  Heading,
  readText,
  refuse,
  sameWord,
  Text,
  type ViewProps,
} from 'zolvery';

import { PROMPTS, type Prompt } from './prompts';

const LIMITS = { fewest: 2, words: 10, longest: 60 };

type State = Prompt & { answer: string | null };

export const game = defineGame({
  name: 'Daily Prompt',
  description: 'Write the funniest answer to today’s prompt.',
  daily: {
    attempts: 1,
    distinct: PROMPTS.length,
    content: ({ day }) => PROMPTS[dayNumber(day) % PROMPTS.length],
  },
  setup: ({ content, daily, random }): State => ({
    // Practice picks any prompt.
    ...(daily ? (content as Prompt) : random.pick(PROMPTS)),
    answer: null,
  }),
  moves: {
    submit(s, text: string) {
      const answer = readText(text, LIMITS);
      if (s.examples.some((e) => sameWord(e, answer))) refuse('Write an answer of your own');
      s.answer = answer;
    },
  },
  // Players shouldn't see the examples before they write.
  view: ({ ask, answer }) => ({ ask, answer }),
  end: (s) => (s.answer ? { winners: [0], label: 'Answer sent' } : null),
  bot: () => ['submit', 'Something nobody else would think of'],
  boards: {
    today: {
      title: 'Funniest answers',
      period: 'day',
      when: (_, f) => f.daily,
      prompt: ({ content }) => (content as Prompt).ask,
      entry: (s) => s.answer,
      examples: ({ content }) => (content as Prompt).examples,
      // The host draws the ballot. Try style: 'rate' with labels: ['Meh', 'Good', 'Great'].
      votes: { style: 'pick', ask: 'Which answer is funniest?' },
    },
  },
});

export default function View({ state, move, myTurn, daily }: ViewProps<typeof game>) {
  if (state.answer)
    return (
      <Board width={440} steady={false}>
        <Heading kicker={daily ? 'Today’s prompt' : 'Practice prompt'}>{state.ask}</Heading>
        <Text look="label">Your answer</Text>
        <Text look="title">{state.answer}</Text>
      </Board>
    );
  return (
    <Board width={440}>
      <Heading
        kicker={daily ? 'Today’s prompt' : 'Practice prompt'}
        detail="Write one answer. Other players pick their favorite."
      >
        {state.ask}
      </Heading>
      <EntryField
        id={state.ask}
        label="Your answer"
        limits={LIMITS}
        rows={2}
        meter
        enter="done"
        button="Submit"
        disabled={!myTurn}
        onSend={(t) => move('submit', t)}
      />
    </Board>
  );
}
`;

const prompts = `export type Prompt = { ask: string; examples: string[] };

// Each day takes the next prompt. Examples fill the ballot until players enter,
// and look like anyone else's. Give each prompt at least six different ones,
// enough for three votes.
export const PROMPTS: Prompt[] = [
  {
    ask: 'A terrible name for a boat',
    examples: [
      'Mostly Waterproof',
      'The Insurance Claim',
      'What Was That Noise',
      'See You at the Bottom',
      'Bring a Towel',
      'Sinking Feeling',
    ],
  },
  {
    ask: 'The worst thing to find in your soup',
    examples: [
      'A tiny ladder',
      'My car keys',
      'A note that says run',
      'Another, smaller soup',
      'The chef’s watch',
      'A very relaxed frog',
    ],
  },
  {
    ask: 'A useless superpower',
    examples: [
      'Hearing what pigeons think',
      'Warming soup by one degree',
      'Invisibility, but only alone',
      'Flying two inches high',
      'Predicting yesterday’s weather',
      'Talking to furniture',
    ],
  },
  {
    ask: 'A rejected ice cream flavor',
    examples: [
      'Garlic surprise',
      'Wet cardboard crunch',
      'Tuesday leftovers',
      'Pickle ripple',
      'Plain gravy',
      'Slightly warm vanilla',
    ],
  },
  {
    ask: 'Something a cat would put on its résumé',
    examples: [
      'Expert at ignoring instructions',
      'Cleared forty tables in one swipe',
      'Available from 3 a.m. only',
      'Fluent in staring',
      'Managed a household of four',
      'Won every staring contest',
    ],
  },
  {
    ask: 'A warning sign nobody wants to read',
    examples: [
      'Bridge mostly finished',
      'Do not feed the manager',
      'Gravity may vary',
      'Beware of enthusiastic geese',
      'Elevator is learning',
      'Please hold your breath',
    ],
  },
  {
    ask: 'The worst prize at a raffle',
    examples: [
      'A lifetime supply of one sock',
      'Dinner with my landlord',
      'Half a trampoline',
      'Someone else’s homework',
      'A haunted accordion',
      'Two hundred live snails',
    ],
  },
];
`;

const creativeTest = `import { expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { PROMPTS } from './prompts';

it('has six different examples for every prompt', () => {
  for (const { examples } of PROMPTS) {
    expect(examples.length).toBeGreaterThanOrEqual(6);
    expect(new Set(examples).size).toBe(examples.length);
  }
});

it('refuses an answer that is too short', async () => {
  const m = await play(game);
  expect(await m.refused(['submit', 'Nope'])).toBe('Use at least 2 words');
});

it('enters the answer on today’s board', async () => {
  const m = await play(game);
  await m.move(['submit', 'A perfectly fine answer']);
  const [made] = await m.entries();
  expect(made).toMatchObject({ board: 'today', entry: 'A perfectly fine answer' });
});
`;

const blank = `import { Board, Button, defineGame, type ViewProps } from 'zolvery';

export const game = defineGame({
  name: 'Untitled game',
  setup: () => ({ count: 0 }),
  moves: {
    tap(s) {
      s.count++;
    },
  },
  end: (s) => (s.count >= 3 ? { winners: [0] } : null),
});

export default function View({ state, move, myTurn }: ViewProps<typeof game>) {
  return (
    <Board>
      <p>Taps: {state.count}</p>
      <Button primary disabled={!myTurn} onClick={() => move('tap')}>
        Tap
      </Button>
    </Board>
  );
}
`;

export const TEMPLATES: Template[] = [
  {
    id: 'dice',
    title: 'Dice game',
    description: 'Turns, chance, and a bot for two to four players.',
    files: {
      'game.tsx': pig,
      'game.test.ts': pigTest,
      'rules.md':
        'Roll as often as you like to grow the pot. Hold to bank it. A one loses the pot and ends your turn. The first to 50 wins.\n',
    },
  },
  {
    id: 'daily',
    title: 'Daily puzzle',
    description: 'One shared secret a day and a fewest-guesses board.',
    files: { 'game.tsx': guess },
  },
  {
    id: 'creative',
    title: 'Creative game',
    description: 'A daily prompt, written answers, and a vote for the best.',
    files: {
      'game.tsx': creative,
      'prompts.ts': prompts,
      'game.test.ts': creativeTest,
      'rules.md':
        '1. Read today’s prompt.\n2. Write one answer of up to ten words.\n3. Pick your favorite among other players’ answers.\n4. The answer picked most often wins.\n',
    },
  },
  {
    id: 'blank',
    title: 'Blank',
    description: 'The least a game needs.',
    files: { 'game.tsx': blank },
  },
];

export const templateFor = (id: string) => TEMPLATES.find((t) => t.id === id);
