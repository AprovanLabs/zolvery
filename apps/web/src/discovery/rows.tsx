import type { ReactNode } from 'react';
import type { GameSummary } from 'zolvery/platform';
import { GameIcon, Row, Rows } from '../app/ui';
import { byline } from '../home/shelves';
import { playPath } from '../play/model';

/** A list of games that open when chosen. */
export function GameRows({
  games,
  about,
  detail,
  status,
  actions,
  size,
}: {
  games: GameSummary[];
  /** Includes each game's description. */
  about?: boolean;
  detail?: (g: GameSummary) => ReactNode;
  status?: (g: GameSummary) => ReactNode;
  actions?: (g: GameSummary) => ReactNode;
  size?: number;
}) {
  return (
    <Rows>
      {games.map((game) => (
        <Row
          key={game.slug}
          to={playPath(game.slug)}
          icon={<GameIcon src={game.icon} name={game.manifest.name} size={size} lazy />}
          title={game.manifest.name}
          about={about ? game.manifest.description : undefined}
          detail={detail ? detail(game) : byline(game)}
          status={status?.(game)}
          actions={actions?.(game)}
        />
      ))}
    </Rows>
  );
}
