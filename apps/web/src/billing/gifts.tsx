// Plans moderators give at no charge.
import { useState } from 'react';
import {
  type Gift,
  type Gifts,
  type PaidPlan,
  PLAN_NAMES,
  type Profile,
  profilePath,
  type SetGift,
  SOLD,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useApi, useSession } from '../app/api';
import { fullDate, plural } from '../app/format';
import {
  Avatar,
  Button,
  Load,
  Problem,
  Row,
  Rows,
  Section,
  SelectRow,
  TextButton,
} from '../app/ui';

const SPANS = [
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days' },
  { value: 365, label: '1 year' },
  { value: 0, label: 'Until taken back' },
];
const describe = (g: Gift) =>
  `${PLAN_NAMES[g.plan]} ${g.until ? `until ${fullDate(g.until)}` : 'with no end date'}`;
const at = (player: string) => `/billing/gifts/${encodeURIComponent(player)}`;

function useGifts(path: string) {
  const loaded = useApi<Gifts>(path);
  const [now, set] = useState<Gifts>();
  const { refresh } = useSession();
  const act = useAction();
  const change = (player: string, gift: SetGift, after?: () => void) =>
    act.run(async () => {
      const g = await api<Gifts>(at(player), gift);
      set(g);
      after?.();
      await refresh();
    });
  return { loaded, now, act, change };
}

export function GiftFor({ profile }: { profile: Profile }) {
  const { loaded, now, act, change } = useGifts(at(profile.id));
  const [days, setDays] = useState(30);
  const [plan, setPlan] = useState<PaidPlan>(SOLD[0]);
  const seen = now ?? (loaded.status === 'ready' ? loaded.data : undefined);
  if (loaded.status === 'loading' || (seen?.closed && !seen.gifts.length)) return null;
  return (
    <Section title="Complimentary plan" aside="Only moderators see this">
      <Load of={loaded}>
        {(first) => {
          const g = (now ?? first).gifts[0];
          return g ? (
            <div className="actions plan-actions">
              <span>{describe(g)}</span>
              <Button
                kind="quiet"
                disabled={act.busy}
                onClick={() => change(profile.id, { plan: null })}
              >
                Take back
              </Button>
            </div>
          ) : (
            <>
              {first.plans.length > 1 && (
                <SelectRow
                  label="Plan"
                  value={plan}
                  options={first.plans.map((p) => ({ value: p, label: PLAN_NAMES[p] }))}
                  onChange={setPlan}
                />
              )}
              <SelectRow label="Lasts" value={days} options={SPANS} onChange={setDays} />
              <div className="actions plan-actions">
                <Button
                  disabled={act.busy}
                  onClick={() => change(profile.id, { plan, days: days || null })}
                >
                  Give {PLAN_NAMES[plan]}
                </Button>
              </div>
            </>
          );
        }}
      </Load>
      <Problem>{act.error}</Problem>
    </Section>
  );
}

export function AllGifts() {
  const { loaded, act, change } = useGifts('/billing/gifts');
  const [gone, setGone] = useState<string[]>([]);
  if (loaded.status === 'loading') return null;
  if (loaded.status === 'ready') {
    const { closed, subscribers, gifts } = loaded.data;
    if (closed && !subscribers && !gifts.length) return null;
  }
  return (
    <Section
      title="Paid plans"
      aside={loaded.status === 'ready' && plural(loaded.data.subscribers, 'subscriber')}
    >
      <Problem>{act.error}</Problem>
      <Load of={loaded}>
        {(d) => {
          const gifts = d.gifts.filter((g) => !gone.includes(g.player));
          return gifts.length ? (
            <Rows>
              {gifts.map((g) => (
                <Row
                  key={g.player}
                  to={profilePath(g.player)}
                  icon={<Avatar name={g.name} player={g.player} />}
                  title={g.name}
                  detail={`Complimentary ${describe(g)}`}
                  actions={
                    <TextButton
                      disabled={act.busy}
                      aria-label={`Take back ${g.name}'s plan`}
                      onClick={() =>
                        change(g.player, { plan: null }, () => setGone((x) => [...x, g.player]))
                      }
                    >
                      Take back
                    </TextButton>
                  }
                />
              ))}
            </Rows>
          ) : (
            <p className="muted">
              {d.closed
                ? 'Paid plans are off. Subscribers can still manage and cancel their subscriptions.'
                : "No complimentary plans. Open a player's profile to give them one."}
            </p>
          );
        }}
      </Load>
    </Section>
  );
}
