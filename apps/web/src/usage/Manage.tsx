// Ratings for makers and the catalog's order for moderators.
import { useState } from 'react';
import {
  DISLIKES,
  type Dislike,
  type GameRatings,
  PUBLIC_RATINGS,
  profilePath,
  type RatingTotals,
  type UsageReview,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useApi } from '../app/api';
import { plural } from '../app/format';
import { Glyph, Item, Items, Stack, Tag } from '../app/manage';
import { recount } from '../app/moderation';
import { Avatar, Button, Detail, Problem, Row, Rows, Section, SwitchRow } from '../app/ui';
import { shortDay } from '../boards/format';
import { playPath } from '../play/model';

const total = (t: RatingTotals) => t.up + t.down;

function Counts({ t }: { t: RatingTotals }) {
  const n = total(t);
  const reasons = (Object.entries(t.reasons) as [Dislike, number][]).sort((a, b) => b[1] - a[1]);
  return n ? (
    <>
      <Detail label="Liked it">
        {Math.round((t.up / n) * 100)}% of {plural(n, 'rating')}
      </Detail>
      {reasons.map(([r, c]) => (
        <Detail key={r} label={DISLIKES[r]}>
          {c}
        </Detail>
      ))}
    </>
  ) : (
    <p className="hint">No ratings yet.</p>
  );
}

function Tally({ title, t, note }: { title: string; t: RatingTotals; note?: string }) {
  return (
    <div>
      <h3>{title}</h3>
      <Counts t={t} />
      {note && <p className="hint">{note}</p>}
    </div>
  );
}

function useTotals(id: string) {
  const loaded = useApi<GameRatings>(`/usage/ratings/${encodeURIComponent(id)}`);
  return loaded.status === 'ready' ? loaded.data : null;
}

/** Beside a submitted game, for its reviewer. */
export function ForReview({ id }: { id: string }) {
  const t = useTotals(id);
  if (!t) return null;
  return (
    <>
      {total(t) > 0 && (
        <Section title="Ratings">
          <Counts t={t} />
        </Section>
      )}
      {total(t.testing) > 0 && (
        <Section title="Ratings from testing">
          <Counts t={t.testing} />
        </Section>
      )}
    </>
  );
}

export function Totals({ id }: { id: string }) {
  const t = useTotals(id);
  if (!t) return null;
  return (
    <>
      {(total(t) > 0 || !total(t.testing)) && (
        <Tally
          title="Ratings"
          t={t}
          note={`Only players who finish a game are asked.${
            total(t) < PUBLIC_RATINGS
              ? ` Everyone sees the share after ${PUBLIC_RATINGS} ratings.`
              : ''
          }`}
        />
      )}
      {total(t.testing) > 0 && (
        <Tally
          title="Ratings from testing"
          t={t.testing}
          note="Only you and reviewers see these. They don't count once the game is public."
        />
      )}
    </>
  );
}

export function Review() {
  const loaded = useApi<UsageReview>('/usage/review');
  const [next, setNext] = useState<UsageReview>();
  const { busy, error, run } = useAction();
  const r = next ?? (loaded.status === 'ready' ? loaded.data : null);
  if (!r || (!r.held.length && !r.excluded.length)) return null;
  const exclude = (id: string, excluded: boolean) =>
    run(async () => {
      await api(`/usage/exclude/${encodeURIComponent(id)}`, { excluded });
      setNext(await api<UsageReview>('/usage/review'));
    });
  return (
    <Section title="Game ranking" aside={r.held.length || undefined}>
      <Problem>{error}</Problem>
      <Stack>
        {r.held.length > 0 && (
          <Items>
            {r.held.map((h) => (
              <Item
                key={h.slug}
                label={`Ranking: ${h.name}`}
                icon={<Glyph name="chart" />}
                title={h.name}
                to={playPath(h.slug)}
                facts={[`${plural(h.players, 'player')} on ${shortDay(h.day)}`]}
                end={<Tag strong>On hold</Tag>}
                actions={
                  <div className="actions">
                    <Button
                      small
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          setNext(
                            await api<UsageReview>(
                              `/usage/release/${encodeURIComponent(h.slug)}`,
                              {},
                            ),
                          );
                          recount();
                        })
                      }
                    >
                      Release hold
                    </Button>
                  </div>
                }
              >
                <p className="muted">
                  Usually about {h.usual} a day play it. Its place in the list is on hold.
                </p>
                {h.sample.length > 0 && (
                  <div>
                    <p className="hint">Newest accounts that played</p>
                    <Rows>
                      {h.sample.map((p) => (
                        <Row
                          key={p.id}
                          to={profilePath(p.id)}
                          icon={<Avatar name={p.name} player={p.id} />}
                          title={p.name}
                          actions={
                            <Button small disabled={busy} onClick={() => exclude(p.id, true)}>
                              Exclude
                            </Button>
                          }
                        />
                      ))}
                    </Rows>
                  </div>
                )}
              </Item>
            ))}
          </Items>
        )}
        {r.excluded.length > 0 && (
          <div>
            <p className="hint">
              These accounts don't count toward ranking, ratings, or favorites.
            </p>
            <Rows>
              {r.excluded.map((p) => (
                <Row
                  key={p.id}
                  to={profilePath(p.id)}
                  icon={<Avatar name={p.name} player={p.id} />}
                  title={p.name}
                  actions={
                    <Button small disabled={busy} onClick={() => exclude(p.id, false)}>
                      Include
                    </Button>
                  }
                />
              ))}
            </Rows>
          </div>
        )}
      </Stack>
    </Section>
  );
}

export function Exclude({ id }: { id: string }) {
  const path = `/usage/exclude/${encodeURIComponent(id)}`;
  const loaded = useApi<{ excluded: boolean }>(path);
  const [now, setNow] = useState<boolean>();
  const { error, run } = useAction();
  if (loaded.status !== 'ready') return null;
  return (
    <Section title="Moderation">
      <SwitchRow
        label="Count toward game ranking"
        hint="Turn off to ignore this account's play, ratings, and favorites."
        on={!(now ?? loaded.data.excluded)}
        onChange={(on) =>
          run(async () =>
            setNow((await api<{ excluded: boolean }>(path, { excluded: !on })).excluded),
          )
        }
      />
      <Problem>{error}</Problem>
    </Section>
  );
}
