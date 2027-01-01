import { type CSSProperties, useEffect, useId, useRef, useState } from 'react';
import {
  Board,
  Button,
  Controls,
  dayNumber,
  defineGame,
  Heading,
  refuse,
  SceneView,
  sameWord,
  Text,
  Tile,
  ToolButton,
  useDraft,
  useKeepFocus,
  useKeys,
  useRoom,
  useSend,
  type ViewProps,
} from 'zolvery';
import {
  ANGLES,
  advice,
  countWords,
  FEWEST,
  LONGEST,
  labelProblem,
  MOST,
  readExhibit,
  tidy,
} from './label';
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
      const why = labelProblem(text, s.name);
      if (why) refuse(why);
      if (s.examples.some((e) => sameWord(e, text)))
        refuse("That's one of the museum's own labels");
      s.label = tidy(text);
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
      title: "Today's labels",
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
const AROUND = 350;

function Words({ n }: { n: number }) {
  return (
    <div
      className="dp-words"
      role="img"
      aria-label={`${n} of ${MOST} words`}
      data-over={n > MOST || undefined}
      data-ready={n >= FEWEST || undefined}
    >
      <span className="dp-pips">
        {Array.from({ length: MOST }, (_, i) => (
          <i key={i} data-on={i < n || undefined} />
        ))}
      </span>
      <b>
        {n}/{MOST}
      </b>
    </div>
  );
}

export default function View({ state, move, myTurn, daily }: ViewProps<typeof game>) {
  const { name, also, scene, angles, label, examples } = state;
  const room = useRoom();
  const [text, setText] = useDraft<string | null>(null, name, 'label');
  const [angle, setAngle] = useDraft(-1, name);
  const [asking, setAsking] = useDraft(false, name);
  const [error, setError] = useDraft<string | null>(null, name);
  const [favorite, setFavorite] = useState<number | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const go = useRef<HTMLDivElement>(null);
  const id = useId();
  const send = useSend((o) => {
    if (o.ok) setText(null);
    else setError(o.reason);
  });

  const draft = text ?? '';
  const n = countWords(draft);
  const why = labelProblem(draft, name);
  const writing = !label && myTurn;
  const fine = () => matchMedia('(pointer: fine)').matches;

  useEffect(() => {
    if (writing && matchMedia('(pointer: fine)').matches)
      box.current?.focus({ preventScroll: true });
  }, [writing]);
  useKeys(
    writing
      ? (k) => {
          if (k.length === 1 && k !== ' ') box.current?.focus({ preventScroll: true });
        }
      : examples.length && favorite === null
        ? (k) => {
            const i = Number(k) - 1;
            if (!examples[i]) return;
            setFavorite(i);
            return true;
          }
        : undefined,
  );
  useKeepFocus(label ? 'done' : null);

  const submit = () => {
    if (!why && writing) send(() => move('submit', draft));
  };

  if (label) {
    return (
      <Board accent="clay" width={480} fill={false} className="dp">
        <figure className="dp-case dp-done z-rise">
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

  const tall = Math.max(150, Math.min(360, room.height - AROUND));
  const wide = Math.round((tall * scene.width) / scene.height);
  const help = advice(draft, name, also);
  const short = n < FEWEST && why === `Use at least ${FEWEST} words`;
  const wrong = error ?? (n > 0 && !short ? why : null);

  return (
    <Board accent="clay" width={480} fill={false} className="dp">
      <Heading kicker={daily ? 'Unearthed 1,000 years from now' : 'Practice exhibit'}>
        {name}
      </Heading>
      <div className="dp-case">
        <div className="dp-art" style={{ '--dp-wide': `${wide}px` } as CSSProperties}>
          <SceneView scene={scene} bare />
        </div>
        <div className="dp-placard">
          <label className="dp-tag" htmlFor={id}>
            Unknown artifact
          </label>
          <textarea
            id={id}
            ref={box}
            className="dp-label"
            aria-label="Your label"
            aria-invalid={!!wrong || undefined}
            rows={3}
            value={draft}
            maxLength={LONGEST + 40}
            placeholder="Ceremonial hat for a very small king…"
            disabled={!myTurn}
            autoComplete="off"
            autoCapitalize="sentences"
            enterKeyHint="done"
            onChange={(e) => {
              setText(e.target.value.replace(/[\r\n]+/g, ' '));
              setError(null);
              setAsking(false);
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
              e.preventDefault();
              if (e.repeat || why) return;
              if (e.metaKey || e.ctrlKey) submit();
              else if (fine()) go.current?.querySelector<HTMLElement>('[data-primary]')?.focus();
              else box.current?.blur();
            }}
          />
          <Words n={n} />
        </div>
      </div>
      <div className="dp-foot" ref={go}>
        <Controls
          status={asking ? ANGLES[angles[angle % angles.length]] : help.say}
          tone={help.warn && !asking ? 'hold' : undefined}
          error={wrong}
        >
          <ToolButton
            tool="hint"
            disabled={!myTurn}
            onClick={() => {
              setAngle(angle + 1);
              setAsking(true);
              setError(null);
              if (fine()) box.current?.focus({ preventScroll: true });
            }}
          >
            {asking ? 'Another' : 'Idea'}
          </ToolButton>
          <Button primary disabled={!!why || !myTurn} onClick={submit}>
            Hang label
          </Button>
        </Controls>
      </div>
    </Board>
  );
}
