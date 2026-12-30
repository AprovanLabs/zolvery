import { useState } from 'react';
import type { GameSummary, PlayedMatch, PlayerHistory } from 'zolvery/platform';
import { api, useApi, useLoad } from '../app/api';
import type { Slots } from '../app/features';
import { Link } from '../app/router';
import { Button, GameIcon, Load, Section } from '../app/ui';
import { playPath } from '../play/model';
import { plural, shortDay } from './format';

const PAGE = 10;

function outcome(m: PlayedMatch) {
  if (m.result?.label) return m.result.label;
  if (m.forfeited) return 'Forfeited';
  if (m.won) return m.result?.forfeit === undefined ? 'Won' : 'Won by forfeit';
  return m.result?.winners.length === 1 ? 'Lost' : 'Finished';
}

function List({ id, first }: { id: string; first: PlayerHistory }) {
  const games = useApi<GameSummary[]>('/games');
  const icons = new Map(games.status === 'ready' ? games.data.map((g) => [g.slug, g.icon]) : []);
  const [more, setMore] = useState<PlayedMatch[]>([]);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const all = [...first.matches, ...more];

  const next = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const before = all[all.length - 1].endedAt;
      const page = await api<PlayerHistory>(`${path(id)}?limit=${PAGE}&before=${before}`);
      setMore([...more, ...page.matches]);
      setDone(page.matches.length < PAGE);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      title="Recent games"
      aside={`${plural(first.played, 'game')} played${first.streak > 1 ? ` · ${first.streak}-day streak` : ''}`}
    >
      <ul className="history">
        {all.map((m) => (
          <li key={m.id}>
            <Link to={playPath(m.game)}>
              <GameIcon src={icons.get(m.game) ?? null} />
              <span className="history-text">
                {m.title}
                <small>
                  {shortDay(m.day)}
                  {m.daily && ' · Daily'}
                </small>
              </span>
              <span className="history-end">{outcome(m)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {error && (
        <p className="board-error" role="alert">
          {error}
        </p>
      )}
      {!done && all.length < first.played && (
        <Button kind="quiet" disabled={busy} onClick={next}>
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
