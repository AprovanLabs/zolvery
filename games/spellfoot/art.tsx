import { Figure, type FigureLayers, type Places } from 'zolvery';
import { isPond, TALL, valley, WIDE } from './valley';

/** Room around the squares and above them for the finish. */
const EDGE = 0.1;
const HEAD = 0.46;

const x = (i: number) => EDGE + valley.col(i) + 0.5;
const y = (i: number) => HEAD + valley.row(i) + 0.5;

export const SPOTS: Places = {
  width: WIDE + EDGE * 2,
  height: TALL + HEAD + EDGE,
  at: valley.cells.map((i) => [x(i), y(i)] as const),
};

// A round little hiker in a brimmed hat.
const HIKER: FigureLayers = [
  'bM24 17c11 0 18 8 18 17 0 7-7 10-18 10S6 41 6 34c0-9 7-17 18-17z',
  'kM17.5 25a3 3 0 1 0 .01 0zM30.5 25a3 3 0 1 0 .01 0z',
  'sM20 35c2.5 2.5 5.5 2.5 8 0',
  'bM12 18c0-9 5-14 12-14s12 5 12 14z',
  'sM12.5 13h23',
  'bM3 19c0-3 10-3 21-3s21 0 21 3-10 3-21 3S3 22 3 19z',
];

export const Walker = ({ on }: { on?: string }) => (
  <span className="sf-walker" data-piece="walker" data-is={on}>
    <Figure layers={HIKER} color="var(--z-paper)" />
  </span>
);

/** The finish along the top and the ponds, each drawn as one joined shape. */
export function Ground({ letters }: { letters: string }) {
  const wet = valley.cells.filter((i) => isPond(letters, i));
  let body = '';
  for (const i of wet) {
    body += `M${x(i)} ${y(i)}h.001`;
    for (const j of valley.neighbors(i))
      if (j > i && isPond(letters, j)) body += `M${x(i)} ${y(i)}L${x(j)} ${y(j)}`;
  }
  const ripples = wet.map((i) => `M${x(i) - 0.2} ${y(i)}q.1-.1.2 0t.2 0`).join('');
  const mid = SPOTS.width / 2;
  return (
    <g className="sf-ground">
      <rect className="sf-finish" x="0" y="0" width={SPOTS.width} height={HEAD + 1} />
      <path className="sf-line" d={`M0 ${HEAD + 1}H${SPOTS.width}`} />
      <path className="sf-pole" d={`M${mid - 0.62} 0.45V0.13`} />
      <path className="sf-flag" d={`M${mid - 0.62} 0.13h.26l-.07.09.07.09h-.26z`} />
      <text className="sf-head" x={mid - 0.24} y="0.4">
        Finish
      </text>
      <path className="sf-shore" d={body} />
      <path className="sf-water" d={body} />
      <path className="sf-ripple" d={ripples} />
    </g>
  );
}
