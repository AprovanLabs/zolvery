import { useState } from 'react';
import { can, type GameSummary, isPublic, type Profile } from 'zolvery/platform';
import { ApiFailure, useApi, useSession } from '../app/api';
import { Slot } from '../app/registry';
import type { Params } from '../app/router';
import { ButtonLink, GameIcon, Load, Notice, Row, Rows, Section } from '../app/ui';
import { playPath } from '../play/model';
import { date, Identity, Shell } from './parts';

export function ProfilePage({ params }: { params: Params }) {
  const { actor } = useSession();
  const [turn, setTurn] = useState(0);
  const profile = useApi<Profile>(`/players/${encodeURIComponent(params.id)}`);
  if (
    profile.status === 'error' &&
    profile.error instanceof ApiFailure &&
    profile.error.status === 404
  )
    return (
      <Shell>
        <Notice title="Player not found" action={<ButtonLink to="/">See all games</ButtonLink>}>
          This profile doesn't exist or was deleted.
        </Notice>
      </Shell>
    );
  return (
    <Shell>
      <Load of={profile}>
        {(p) => (
          <>
            <div className="acct-head">
              <Identity name={p.name} player={p.guest ? undefined : p.id}>
                {p.guest ? (
                  'Guest'
                ) : (
                  <>
                    {p.maker && 'Maker · '}Joined {date(p.joined)}
                  </>
                )}
              </Identity>
              <Slot name="profile.actions" props={{ profile: p }} />
              {can(actor, 'account.edit', { ownerId: p.id }) && (
                <ButtonLink kind="secondary" to="/account">
                  Edit profile
                </ButtonLink>
              )}
            </div>
            {p.hidden && (
              <p className="problem">A moderator hid this profile. Other players can't see it.</p>
            )}
            <div className="acct-sections" key={turn}>
              <Slot
                name="profile.section"
                props={{ profile: p, reload: () => setTurn((n) => n + 1) }}
              />
              {p.maker && <Made profile={p} />}
            </div>
            <p className="muted acct-fallback">Nothing to show here yet.</p>
          </>
        )}
      </Load>
    </Shell>
  );
}

function Made({ profile }: { profile: Profile }) {
  const games = useApi<GameSummary[]>('/games');
  if (games.status === 'loading') return <div hidden />;
  return (
    <Load of={games}>
      {(all) => {
        const mine = all.filter((g) => g.ownerId === profile.id && isPublic(g));
        return (
          mine.length > 0 && (
            <Section title="Games made" aside={mine.length}>
              <Rows>
                {mine.map((g) => (
                  <Row
                    key={g.slug}
                    to={playPath(g.slug)}
                    icon={<GameIcon src={g.icon} name={g.manifest.name} />}
                    title={g.manifest.name}
                    detail={g.manifest.description}
                  />
                ))}
              </Rows>
            </Section>
          )
        );
      }}
    </Load>
  );
}
