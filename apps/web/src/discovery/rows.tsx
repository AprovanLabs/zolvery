import type { ReactNode } from 'react';
import { byline } from 'zolvery/browse';
import type { GameSummary } from 'zolvery/platform';
import { GameIcon, Row, Rows } from '../app/ui';
import { playPath } from '../play/model';

/** Where choosing a game leads, and which game, or games, are the current choice. */
export interface GamePick {
  to: (g: GameSummary) => string;
  chosen?: string | readonly string[] | null;
  /** Replaces the usual line under each game. */
  detail?: (g: GameSummary) => ReactNode;
  status?: (g: GameSummary) => ReactNode;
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
          chosen={
            typeof pick?.chosen === 'string'
              ? pick.chosen === game.slug
              : !!pick?.chosen?.includes(game.slug)
          }
          icon={<GameIcon src={game.icon} name={game.manifest.name} size={size} lazy />}
          title={game.manifest.name}
          about={about ? game.manifest.description : undefined}
          detail={pick?.detail ? pick.detail(game) : detail ? detail(game) : byline(game)}
          status={(status ?? pick?.status)?.(game)}
          hideDetail={!!game.ownerId}
          hideStatus
          actions={actions?.(game)}
        />
      ))}
    </Rows>
  );
}
