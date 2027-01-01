import { useEffect, useState } from 'react';
import {
  Button,
  Covered,
  countOf,
  DRAWING,
  type Drawing,
  DrawingView,
  defineGame,
  HideButton,
  isBlankDrawing,
  type PartyState,
  type PartyTurn,
  PartyView,
  Private,
  partyGame,
  promptBank,
  SketchPad,
  type TurnFace,
  useCover,
  useRoom,
  useSketchPad,
  type ViewProps,
} from 'zolvery';
import prompts from './prompts.txt';
import './style.css';

export const bank = promptBank(prompts, {
  mix: { hint: 'A little from every deck', figure: 'star' },
});
const LEVELS = ['Easy', 'Medium', 'Hard'];

export const party = partyGame({
  name: 'Watch Me Draw',
  description:
    'Draw a secret prompt on one shared screen while your friends shout guesses. Play in teams or all together.',
  bank,
  group: { players: [2, 12], scoring: ['teams', 'together'], teams: [2, 4], open: true },
  seconds: [45, 60, 90],
  rounds: [2, 3, 5],
  startRounds: 3,
  stack: 20,
  options: {
    mode: {
      label: 'Each turn',
      description: 'Draw one prompt worth up to 3 points, or many worth 1 point each.',
      options: [
        { value: 'one', label: 'One drawing' },
        { value: 'many', label: 'Many' },
      ],
    },
    pen: {
      label: 'Pen',
      options: [
        { value: 'free', label: 'Free' },
        { value: 'line', label: 'One line' },
      ],
      anytime: true,
    },
  },
  plan: (c) =>
    c.mode === 'many'
      ? { pool: [1, 2], late: true, steal: true }
      : { levels: [1, 2, 3], steal: true },
  worth: (p, c) => (c.mode === 'many' ? { got: 1, steal: 1 } : { got: bank.level(p), steal: 1 }),
});

export const game = defineGame(party.rules);

type Art = Map<number, Drawing>;

function keep(art: Art, p: number, d: Drawing) {
  if (isBlankDrawing(d)) art.delete(p);
  else art.set(p, d);
}

function Face({ f, s, art }: { f: TurnFace; s: PartyState; art: Art }) {
  const many = s.choices.mode === 'many';
  const line = s.choices.pen === 'line';
  const over = f.left <= 0;
  // The first prompt of a turn was seen before the clock started.
  const [seen, setSeen] = useState(0);
  const cover = useCover(false, f.index);
  const room = useRoom();
  const fresh = many && seen < f.index && !over;
  const looking = cover.open && !over;
  const veil = useCover(true, f.index);
  const level = bank.level(f.prompt);
  const pad = useSketchPad({
    aspect: 'fill',
    key: f.prompt,
    size: DRAWING.most,
    strokes: line ? 1 : undefined,
    onChange: (d) => keep(art, f.prompt, d),
  });
  const { take } = pad;
  // The pad finishes a stroke cut short before this runs.
  useEffect(() => () => keep(art, f.prompt, take()), [art, f.prompt, take]);

  return (
    <div className="w-face" data-low={(!room.portrait && room.height < 480) || undefined}>
      <div className="w-bar">
        <span className="w-what" aria-live="polite">
          {looking && !fresh ? (
            <b>{f.text}</b>
          ) : !many ? (
            `${LEVELS[level - 1]} · ${countOf(level)}`
          ) : f.index > 0 ? (
            <>
              {f.marks[f.index - 1] === '1' ? 'Guessed' : 'Skipped'}:{' '}
              <b>{bank.text(s.stack[f.index - 1])}</b>
            </>
          ) : (
            '1 point each'
          )}
        </span>
        <HideButton
          cover={fresh && looking ? veil : { ...cover, open: looking }}
          show="Peek"
          disabled={over || (fresh && !looking)}
        />
      </div>
      <SketchPad
        pad={pad}
        locked={over || fresh}
        hint={
          over
            ? 'Nothing was drawn.'
            : line
              ? 'Draw it all in one line.'
              : 'Draw here. No talking, letters, or numbers.'
        }
      >
        {fresh && (
          <div className="w-cover">
            {looking ? (
              <Private label="Only the artist looks" className="w-secret">
                <Covered cover={veil}>
                  <b>{f.text}</b>
                </Covered>
              </Private>
            ) : (
              <p>Next drawing. Only the artist looks now.</p>
            )}
            <Button
              primary
              onClick={() => {
                if (!looking) return cover.show();
                setSeen(f.index);
                cover.hide();
              }}
            >
              {looking ? 'Hide and draw' : 'Show prompt'}
            </Button>
          </div>
        )}
      </SketchPad>
    </div>
  );
}

const drawn = (t: PartyTurn, art: Art) => [...t.prompts, t.open].filter((p) => art.has(p));

function Gallery({ list, art, title }: { list: number[]; art: Art; title?: string }) {
  const [big, setBig] = useState(-1);
  if (!list.length) return null;
  const picture = (p: number) => (
    <DrawingView drawing={art.get(p)!} label={`Drawing of ${bank.text(p)}`} crop bare />
  );
  return (
    <section className="w-gallery" aria-label="Drawings">
      {title && <h3>{title}</h3>}
      {list.length === 1 ? (
        <figure>
          {picture(list[0])}
          {title && <figcaption>{bank.text(list[0])}</figcaption>}
        </figure>
      ) : (
        <div>
          {list.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={big === p}
              onClick={() => setBig(big === p ? -1 : p)}
            >
              {picture(p)}
              <span>{bank.text(p)}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

export default function View({ move }: ViewProps<typeof game>) {
  // Drawings stay on this device and never enter the match.
  const [art] = useState<Art>(() => new Map());

  return (
    <PartyView
      party={party}
      move={move}
      accent="clay"
      intro="Draw while everyone else guesses."
      how={(c) =>
        c.mode === 'many'
          ? 'Draw as many prompts as you can. No talking, letters, or numbers.'
          : 'Pick a prompt in secret, then draw it where everyone can see. No talking, letters, or numbers.'
      }
      getReady="Put the screen where everyone can see it."
      words={{ pass: 'Skip' }}
      levels={LEVELS}
      peek
      face={(f, now) => <Face f={f} s={now} art={art} />}
      recap={(t) => <Gallery list={drawn(t, art)} art={art} />}
      finale={(end) => (
        <Gallery list={end.turns.flatMap((t) => drawn(t, art))} art={art} title="Your drawings" />
      )}
    />
  );
}
