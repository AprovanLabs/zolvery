// The one way the app celebrates and shares a place near the top of a public leaderboard.
import type { CSSProperties, ReactNode } from 'react';
import { type BoardOverview, type GameDetail, placePath, TOP_PLACES } from 'zolvery/platform';
import { platformDay } from 'zolvery/runtime';
import { Link } from '../app/router';
import { ShareButton } from '../app/ui';
import { cheer, placeLine, sharedPlace, standingLine } from './format';
import './top.css';

const STAR = 'm12 2.6 2.8 5.8 6.4.9-4.6 4.5 1.1 6.3L12 17.1l-5.7 3 1.1-6.3-4.6-4.5 6.4-.9Z';

const Star = ({ size }: { size: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
    <path d={STAR} />
  </svg>
);

/** A gold medal holding a place, or a star when the place is written nearby. */
const Medal = ({ rank }: { rank?: number }) => (
  <span className="top-medal" data-small={rank === undefined || undefined} aria-hidden="true">
    {rank ?? <Star size={14} />}
  </span>
);

/** The five places as steps, with this one raised. */
function Steps({ rank }: { rank: number }) {
  return (
    <span className="top-steps" aria-hidden="true">
      {Array.from({ length: TOP_PLACES }, (_, i) => (
        <i key={i} data-on={i + 1 === rank || undefined} style={{ '--i': i } as CSSProperties}>
          {i + 1 === rank && <Star size={16} />}
        </i>
      ))}
    </span>
  );
}

const SPARKS = [-150, -110, -60, -20, 30, 150, 200];

/** Celebrates the viewer's place under the result of a match. */
export function TopPlace({
  of,
  to,
  fresh,
}: {
  of: BoardOverview;
  to: string;
  /** True when the match just ended, which plays the celebration once. */
  fresh: boolean;
}) {
  const me = of.me!;
  return (
    <Link className="top-place" to={to} data-fresh={fresh || undefined}>
      <span className="top-burst">
        {fresh &&
          SPARKS.map((a, i) => (
            <i key={a} style={{ '--a': `${a}deg`, '--i': i } as CSSProperties} />
          ))}
        <Medal rank={me.rank} />
      </span>
      <span className="top-words">
        <strong>{cheer(me.rank, of.total)}</strong>{' '}
        <span>
          <b>{placeLine(me.rank, of.total)}</b> worldwide
        </span>{' '}
        <span>{standingLine(of.board, me)}</span>
      </span>
      <Steps rank={me.rank} />
    </Link>
  );
}

/** The same news in one line above a leaderboard. */
export function TopLine({ action, children }: { action?: ReactNode; children: ReactNode }) {
  return (
    <div className="top-line">
      <Medal />
      <span>{children}</span>
      {action}
    </div>
  );
}

/** Shares the viewer's place. */
export function SharePlace({
  game,
  of,
  day = platformDay(),
  kind,
  small,
  children = 'Share your place',
}: {
  game: Pick<GameDetail, 'slug' | 'manifest'>;
  of: BoardOverview;
  /** A day in the period shown. */
  day?: string;
  kind?: 'primary' | 'secondary';
  small?: boolean;
  children?: ReactNode;
}) {
  if (!of.me) return null;
  const path = placePath({
    game: game.slug,
    board: of.board.id,
    player: of.me.player,
    day: of.board.period === 'all' ? undefined : day,
  });
  const name = game.manifest.name;
  return (
    <ShareButton
      kind={kind}
      small={small}
      preview={{ kind: 'place', file: `${game.slug}-top-${TOP_PLACES}` }}
      // The preview says it all, and messengers show it best for a link alone.
      of={{
        url: location.origin + path,
        title: name,
        text: sharedPlace(name, of, day),
        bare: true,
      }}
    >
      {children}
    </ShareButton>
  );
}
