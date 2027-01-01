import { profilePath, type Suspension } from 'zolvery/platform';
import { api, useApi } from '../app/api';
import { ago, fullDate } from '../app/format';
import { Confirm, Item, Items } from '../app/manage';
import { Load, Section } from '../app/ui';

/** Players shut out after a parent withdrew consent. Hidden while there are none. */
export function Suspensions() {
  const loaded = useApi<Suspension[]>('/suspensions');
  if (loaded.status === 'loading') return null;
  if (loaded.status === 'ready' && !loaded.data.length) return null;
  return (
    <Section title="Suspended accounts">
      <Load of={loaded}>
        {(all) => (
          <Items>
            {all.map((s) => (
              <Item
                key={s.id}
                label={s.name}
                title={s.name}
                to={profilePath(s.id)}
                facts={[
                  s.guest && 'Guest',
                  `Suspended ${ago(s.at)}`,
                  `${s.guest ? 'Will be deleted by' : 'Will be deleted on'} ${fullDate(s.until)}`,
                ]}
                actions={
                  <Confirm
                    label="Restore access"
                    confirm="Restore"
                    note="Restore access only once a parent or guardian has given permission again, or when this account was suspended by mistake."
                    run={async () => {
                      await api(`/suspensions/${s.id}/lift`, {});
                      loaded.retry();
                    }}
                  />
                }
              />
            ))}
          </Items>
        )}
      </Load>
    </Section>
  );
}
