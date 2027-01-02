import type { ReactNode } from 'react';
import { byline } from 'zolvery/browse';
import type { GameSummary } from 'zolvery/platform';
import { GameIcon, Row, Rows } from '../app/ui';
import { playPath } from '../play/model';

/** Where choosing a game leads, and which game is the current choice. */
export interface GamePick {
  to: (g: GameSummary) => string;
  chosen?: string | null;
}

/** A list of games that open when chosen. */
export function GameRows({
  games,
  about,
  detail,
  status,
  actions,
  size,
  pick,
}: {
  games: GameSummary[];
  /** Includes each game's description. */
  about?: boolean;
  detail?: (g: GameSummary) => ReactNode;
  status?: (g: GameSummary) => ReactNode;
  actions?: (g: GameSummary) => ReactNode;
  size?: number;
  pick?: GamePick;
}) {
  return (
    <Rows>
      {games.map((game) => (
        <Row
          key={game.slug}
          to={pick ? pick.to(game) : playPath(game.slug)}
          chosen={pick?.chosen === game.slug}
          icon={<GameIcon src={game.icon} name={game.manifest.name} size={size} lazy />}
          title={game.manifest.name}
          about={about ? game.manifest.description : undefined}
          detail={detail ? detail(game) : byline(game)}
          status={status?.(game)}
          hideDetail={!!game.ownerId}
          hideStatus
          actions={actions?.(game)}
        />
      ))}
    </Rows>
  );
}
