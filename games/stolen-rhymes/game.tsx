import { useState } from 'react';
import {
  Board,
  defineGame,
  EntryForm,
  endLine,
  Heading,
  Panel,
  refuse,
  Text,
  ToolButton,
  unendLine,
  type ViewProps,
} from 'zolvery';
import { entryOf, indexFor, promptOf, readRhymes, rhymeCount, rhymesAt, rhymesFor } from './rhymes';
import { advice, ideasFrom, LIMITS, poemOf, poemProblem, samePoem } from './verse';
import './style.css';

interface State {
  endings: string[];
  scheme: string;
  examples: string[][];
  poem: string[] | null;
  daily: boolean;
  /** Where this player's ideas start. */
  spark: number;
}

const SPARE = [
  'I never learned to write of',
  'and still I dream about',
  'so here I am composing',
  'and blaming it on',
];

export const game = defineGame({
  name: 'Stolen Rhymes',
  description: 'Everyone gets the same four line endings. Write the poem that leads up to them.',
  seats: 1,
  daily: {
    // The weekly board below gives each player one match a week, kept under its Monday.
    content: ({ day }) => rhymesFor(day),
    // Counted in days, and each set lasts a week.
    distinct: rhymeCount * 7,
  },
  setup: ({ content, daily, day, random, personal }): State => {
    const week = readRhymes(content);
    // Practice uses another week's endings, so it never rehearses this week's.
    const pick = daily
      ? week
      : rhymesAt((indexFor(day) + random.int(1, rhymeCount - 1)) % rhymeCount);
    return { ...pick, poem: null, daily, spark: personal.int(0, 99) };
  },
  moves: {
    submit(s, typed: string[]) {
      const why = poemProblem(typed, s.endings);
      if (why) refuse(why.at >= 0 ? `Line ${why.at + 1}: ${why.why}` : why.why);
      const poem = poemOf(typed, s.endings);
      if (s.examples.some((x) => samePoem(x, poem))) refuse("That's one of the example poems");
      s.poem = poem;
    },
  },
  // Examples stay hidden until the player has written, and only practice shows them here.
  view: (s) => ({
    endings: s.endings,
    scheme: s.scheme,
    poem: s.poem,
    spark: s.spark,
    examples: s.poem && !s.daily ? s.examples : [],
  }),
  end: (s) =>
    s.poem ? { winners: [0], label: s.daily ? 'Poem finished' : 'Practice poem finished' } : null,
  bot: (v, { content }) => {
    if (v.poem) return null;
    const taken = content ? readRhymes(content).examples : [];
    const lines = taken.some((x) => samePoem(x, poemOf(SPARE, v.endings)))
      ? SPARE.map((t) => `Oh, ${t}`)
      : SPARE;
    return ['submit', lines];
  },
  boards: {
    week: {
      title: 'Best poems',
      period: 'week',
      when: (_, f) => f.daily,
      format: 'verse',
      prompt: ({ content }) => promptOf(readRhymes(content).endings),
      entry: (s) => s.poem && entryOf(s.poem, s.endings),
      examples: ({ content }) => {
        const { endings, examples } = readRhymes(content);
        return examples.map((x) => entryOf(x, endings));
      },
      votes: {
        style: 'pick',
        batch: 2,
        ask: 'Which poem do you like more?',
        perPlayer: 10,
        judging: { hours: 24 },
      },
    },
  },
});

function Poem({ lines, endings, label }: { lines: string[]; endings: string[]; label: string }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout
    <div className="r-poem" role="group" aria-label={label}>
      {lines.map((text, i) => {
        const l = endLine(unendLine(text, endings[i]) ?? '', endings[i]);
        return (
          <p key={i}>
            {l.lead}
            {l.gap}
            <span>
              {l.open}
              <b>{l.ending}</b>
              {l.close}
            </span>{' '}
          </p>
        );
      })}
    </div>
  );
}

export default function View({ state, move, myTurn, daily }: ViewProps<typeof game>) {
  const { endings, scheme, poem, examples } = state;
  const [shown, setShown] = useState(-1);
  if (poem)
    return (
      <Board width={600} accent="rose">
        <Panel className="z-rise">
          <Text look="label" align="start" className="r-prompt">
            {promptOf(endings)}
          </Text>
          <Poem lines={poem} endings={endings} label="Your poem" />
        </Panel>
        {!daily && examples.length > 0 && (
          <>
            {shown >= 0 && (
              <div className="r-example" aria-live="polite">
                <Panel title={`Example ${shown + 1} of ${examples.length}`}>
                  <Poem lines={examples[shown]} endings={endings} label="Example poem" />
                </Panel>
              </div>
            )}
            <ToolButton tool="reveal" onClick={() => setShown((shown + 1) % examples.length)}>
              {shown < 0 ? 'See an example' : 'Another example'}
            </ToolButton>
          </>
        )}
      </Board>
    );
  return (
    <Board width={600} accent="rose">
      <Heading kicker={daily ? "This week's endings" : 'Practice endings'}>
        Lead up to every ending
      </Heading>
      {scheme && <span className="z-hidden">Rhyme scheme {scheme}.</span>}
      <EntryForm
        id={`${daily ? 'week' : 'practice'} ${endings.join(' ')}`}
        marks
        limits={LIMITS}
        parts={endings.map((ending, i) => ({
          label: `Line ${i + 1}`,
          ending,
          badge: scheme[i],
        }))}
        check={(t) => poemProblem(t, endings)}
        advice={(t, at) => advice(t, endings, scheme, at)}
        ideas={ideasFrom(state.spark)}
        review={{
          button: 'Review poem',
          note: daily
            ? "You get one poem a week, and it can't be changed."
            : 'Practice poems stay with you.',
        }}
        button={daily ? 'Enter poem' : 'Finish poem'}
        disabled={!myTurn}
        onSend={(t) => move('submit', t)}
      />
    </Board>
  );
}
