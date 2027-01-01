import { useState } from 'react';
import type { GameSummary, PlayedMatch, PlayerHistory } from 'zolvery/platform';
import { cadenceOf } from 'zolvery/runtime';
import { useAction } from '../app/actions';
import { api, useApi, useLoad, useSession } from '../app/api';
import type { Slots } from '../app/features';
import { CADENCE, names, plural } from '../app/format';
import { Button, GameIcon, Load, Problem, Row, Rows, Section } from '../app/ui';
import { playPath } from '../play/model';
import { outcome, periodLabel, shortDay } from './format';

function played(m: PlayedMatch, g: GameSummary | undefined) {
  const c = m.daily && g ? cadenceOf(g.manifest) : 'day';
  if (c !== 'day') return `${periodLabel(c, m.day, false)} · ${CADENCE[c].label}`;
  return `${shortDay(m.day)}${m.daily ? ' · Daily' : ''}`;
}

const PAGE = 10;

const withWhom = (m: PlayedMatch) =>
  !m.with?.length
    ? ''
    : ` · With ${m.with.length > 2 ? `${m.with[0]} and ${m.with.length - 1} more` : names(m.with)}`;

function List({ url, first, casual }: { url: string; first: PlayerHistory; casual?: boolean }) {
  const loaded = useApi<GameSummary[]>('/games');
  const games = new Map(loaded.status === 'ready' ? loaded.data.map((g) => [g.slug, g]) : []);
  const [more, setMore] = useState<PlayedMatch[]>([]);
  const [done, setDone] = useState(false);
  const { busy, error, run } = useAction();
  const all = [...first.matches, ...more];

  const next = () =>
    run(async () => {
      const before = all[all.length - 1].endedAt;
      const page = await api<PlayerHistory>(`${url}&before=${before}`);
      setMore([...more, ...page.matches]);
      setDone(page.matches.length < PAGE);
    });

  return (
    <Section
      title={casual ? 'Unranked games' : 'Recent games'}
      aside={`${plural(first.played, 'game')} played${!casual && first.streak > 1 ? ` · ${first.streak}-day streak` : ''}`}
    >
      {casual && (
        <p className="hint">
          Only you see these.
          {all.some((m) => m.unverified) &&
            " Results from games played between devices are as a player's device reported them."}
        </p>
      )}
      <Rows>
        {all.map((m) => (
          <Row
            key={m.id}
            to={playPath(m.game)}
            icon={<GameIcon src={games.get(m.game)?.icon ?? null} name={m.title} />}
            title={m.title}
            detail={`${played(m, games.get(m.game))}${withWhom(m)}`}
            status={outcome(m.result, m, games.get(m.game)?.manifest)}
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

function Recent({ url, casual }: { url: string; casual?: boolean }) {
  const loaded = useLoad(url, () => api<PlayerHistory>(url));
  return (
    <Load of={loaded} loading={<div hidden />}>
      {(h) => h.played > 0 && <List url={url} first={h} casual={casual} />}
    </Load>
  );
}

/** Recent results on a player's profile. */
export function History({ profile }: Slots['profile.section']) {
  return <Recent url={`${path(profile.id)}?limit=${PAGE}`} />;
}

/** The player's own casual results, on the account page. */
export function CasualHistory() {
  const { actor } = useSession();
  return actor.id ? <Recent url={`${path(actor.id)}?casual=1&limit=${PAGE}`} casual /> : null;
}
