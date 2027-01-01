import { profilePath } from 'zolvery/platform';
import { useAction } from '../app/actions';
import { ago } from '../app/format';
import { Avatar, Button, Icon, Problem, Row, Rows, Section } from '../app/ui';
import { useBlocks } from './blocks';

export function BlockedList() {
  const blocks = useBlocks();
  const act = useAction();
  if (!blocks.list && !blocks.error) return null;
  return (
    <Section title="Blocked players" aside={blocks.list?.length || undefined}>
      <Problem>{act.error ?? blocks.error}</Problem>
      {blocks.error && !blocks.list && (
        <Button kind="quiet" onClick={() => blocks.reload()}>
          Try again
        </Button>
      )}
      {blocks.list &&
        (blocks.list.length ? (
          <Rows>
            {blocks.list.map((b) => (
              <Row
                key={b.id}
                to={b.anonymous ? undefined : profilePath(b.id)}
                icon={
                  b.anonymous ? (
                    <span className="avatar" aria-hidden="true">
                      <Icon name="person" />
                    </span>
                  ) : (
                    <Avatar name={b.name} player={b.id} />
                  )
                }
                title={b.name}
                detail={`Blocked ${ago(b.at)}${b.anonymous ? ' · Named once results are out' : ''}`}
                actions={
                  <Button
                    kind="quiet"
                    disabled={act.busy}
                    aria-label={`Unblock ${b.name}`}
                    onClick={() => act.run(() => blocks.set(b.id, false))}
                  >
                    Unblock
                  </Button>
                }
              />
            ))}
          </Rows>
        ) : (
          <p className="muted">
            You haven't blocked anyone. Block a player from their profile, a leaderboard, or an
            online table.
          </p>
        ))}
    </Section>
  );
}
