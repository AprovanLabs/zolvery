import { type CSSProperties, useState } from 'react';
import {
  Board,
  dayNumber,
  defineGame,
  EntryField,
  Heading,
  readText,
  refuse,
  SceneView,
  sameWord,
  Text,
  Tile,
  useKeepFocus,
  useKeys,
  useRoom,
  type ViewProps,
} from 'zolvery';
import { ANGLES, advice, LIMITS, labelProblem, nameProblem, readExhibit, tidy } from './label';
import './style.css';

/** Objects in `data/days`. */
export const OBJECTS = 123;
const ASK = 'Which label is funniest?';

const SPARES = [
  'Ceremonial object of great importance, probably to someone.',
  'Throne for a very small and very patient monarch.',
  'Household idol, worshipped chiefly on rainy afternoons.',
];

export const game = defineGame({
  name: 'Dusty Placard',
  description: 'Write a museum label for an everyday object dug up 1,000 years from now.',
  daily: { attempts: 1, distinct: OBJECTS },
  data: ({ today, daily, day, keys, random }) =>
    today ?? (daily ? keys[dayNumber(day) % keys.length] : random.pick(keys)),
  setup: ({ content, daily, personal }) => {
    const e = readExhibit(content);
    const spares = personal
      .shuffle(SPARES)
      .filter((x) => !labelProblem(x, e.name) && !e.examples.some((y) => sameWord(x, y)));
    return {
      ...e,
      examples: personal.shuffle(e.examples),
      angles: personal.shuffle(ANGLES.map((_, i) => i)),
      spare: spares[0] ?? 'Purpose unknown to all scholars here.',
      label: null as string | null,
      daily,
    };
  },
  moves: {
    submit(s, text: string) {
      const label = readText(text, LIMITS);
      const why = nameProblem(label, s.name);
      if (why) refuse(why);
      if (s.examples.some((e) => sameWord(e, label)))
        refuse("That's one of the museum's own labels");
      s.label = tidy(label);
    },
  },
  // Examples stay hidden until a practice label is written.
  view: ({ name, also, scene, angles, spare, label, examples, daily }) => ({
    name,
    also,
    scene,
    angles,
    spare,
    label,
    examples: label && !daily ? examples.slice(0, 3) : [],
  }),
  end: (s) =>
    s.label ? { winners: [0], label: s.daily ? 'Label hung' : 'Practice label hung' } : null,
  bot: (v) => (v.label ? null : ['submit', v.spare]),
  boards: {
    today: {
      title: 'Best labels',
      period: 'day',
      when: (_, f) => f.daily,
      prompt: ({ content }) => {
        const { name, scene } = readExhibit(content);
        return { title: name, scene };
      },
      entry: (s) => s.label,
      examples: ({ content }) => readExhibit(content).examples,
      votes: { style: 'pick', batch: 3, ask: ASK },
    },
  },
});

/** Height of everything but the picture while writing. */
const AROUND = 335;

export default function View({ state, move, myTurn, daily }: ViewProps<typeof game>) {
  const { name, also, scene, angles, label, examples } = state;
  const room = useRoom();
  const [favorite, setFavorite] = useState<number | null>(null);
  useKeys(
    examples.length && favorite === null
      ? (k) => {
          const i = Number(k) - 1;
          if (!examples[i]) return;
          setFavorite(i);
          return true;
        }
      : undefined,
  );
  useKeepFocus(label ? 'done' : null);

  if (label) {
    return (
      <Board accent="clay" width={480} fill={false} className="dp">
        <figure className="dp-case z-rise">
          <div className="dp-art">
            <SceneView scene={scene} bare />
          </div>
          <figcaption className="dp-placard">
            <span className="dp-tag">{name}</span>
            <p className="dp-label">{label}</p>
          </figcaption>
        </figure>
        {examples.length > 0 && (
          <section className="dp-others" aria-label="Other labels">
            <Text look="title">{favorite === null ? ASK : 'A fine choice, curator.'}</Text>
            {examples.map((e, i) => (
              <Tile
                key={e}
                className="dp-other"
                tone={favorite === null ? undefined : favorite === i ? 'accent' : 'soft'}
                label={favorite === i ? `Your favorite: ${e}` : undefined}
                onClick={favorite === null ? () => setFavorite(i) : undefined}
              >
                {favorite === i && (
                  <svg className="dp-tick" viewBox="0 0 16 16" aria-hidden="true">
                    <path d="m3 8.5 3.2 3.2L13 5" />
                  </svg>
                )}
                {e}
              </Tile>
            ))}
          </section>
        )}
      </Board>
    );
  }

  const tall = Math.max(150, Math.min(340, room.height - AROUND));
  const wide = Math.round((tall * scene.width) / scene.height);

  return (
    <Board accent="clay" width={480} fill={false} className="dp">
      <Heading kicker={daily ? 'Unearthed 1,000 years from now' : 'Practice exhibit'}>
        {name}
      </Heading>
      <div className="dp-art" style={{ '--dp-wide': `${wide}px` } as CSSProperties}>
        <SceneView scene={scene} />
      </div>
      <EntryField
        id={name}
        label="Your label"
        placeholder="Ceremonial hat for a very small king…"
        limits={LIMITS}
        check={(t) => nameProblem(t, name)}
        advice={(t) => advice(t, name, also)}
        ideas={angles.map((i) => ANGLES[i])}
        rows={3}
        meter
        enter="done"
        button="Hang label"
        disabled={!myTurn}
        onSend={(t) => move('submit', t)}
      />
    </Board>
  );
}
