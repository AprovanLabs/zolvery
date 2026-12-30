import { useState } from 'react';
import type { GameSummary, PlayedMatch, PlayerHistory } from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useApi, useLoad } from '../app/api';
import type { Slots } from '../app/features';
import { plural } from '../app/format';
import { Button, GameIcon, Load, Problem, Row, Rows, Section } from '../app/ui';
import { playPath } from '../play/model';
import { shortDay } from './format';

const PAGE = 10;

function outcome(m: PlayedMatch, game?: GameSummary) {
  if (m.result?.label) return m.result.label;
  if (m.forfeited) return 'Forfeited';
  if (m.won) return m.result?.forfeit === undefined ? 'Won' : 'Won by forfeit';
  if (!m.result) return 'Finished';
  if (m.result.winners.length === 1) return 'Lost';
  // Without a winner, only a game that always seats rivals is surely a draw.
  return (game?.manifest.seats.min ?? 0) > 1 ? 'Draw' : 'Finished';
}

function List({ id, first }: { id: string; first: PlayerHistory }) {
  const loaded = useApi<GameSummary[]>('/games');
  const games = new Map(loaded.status === 'ready' ? loaded.data.map((g) => [g.slug, g]) : []);
  const [more, setMore] = useState<PlayedMatch[]>([]);
  const [done, setDone] = useState(false);
  const { busy, error, run } = useAction();
  const all = [...first.matches, ...more];

  const next = () =>
    run(async () => {
      const before = all[all.length - 1].endedAt;
      const page = await api<PlayerHistory>(`${path(id)}?limit=${PAGE}&before=${before}`);
      setMore([...more, ...page.matches]);
      setDone(page.matches.length < PAGE);
    });

  return (
    <Section
      title="Recent games"
      aside={`${plural(first.played, 'game')} played${first.streak > 1 ? ` · ${first.streak}-day streak` : ''}`}
    >
      <Rows>
        {all.map((m) => (
          <Row
            key={m.id}
            to={playPath(m.game)}
            icon={<GameIcon src={games.get(m.game)?.icon ?? null} name={m.title} />}
            title={m.title}
            detail={`${shortDay(m.day)}${m.daily ? ' · Daily' : ''}`}
            status={outcome(m, games.get(m.game))}
          />
        ))}
      </Rows>
      <Problem>{error}</Problem>
      {!done && all.length < first.played && (
        <Button kind="quiet" className="history-more" disabled={busy} onClick={next}>
          Show more
        </Button>
      )}
    </Section>
  );
}
const path = (id: string) => `/players/${encodeURIComponent(id)}/matches`;

/** Recent results on a player's profile. */
export function History({ profile }: Slots['profile.section']) {
  const url = `${path(profile.id)}?limit=${PAGE}`;
  const loaded = useLoad(url, () => api<PlayerHistory>(url));
  return (
    <Load of={loaded} loading={<div hidden />}>
      {(h) => h.played > 0 && <List id={profile.id} first={h} />}
    </Load>
  );
}
