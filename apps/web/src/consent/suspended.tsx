import { type Suspensions as Listed, profilePath } from 'zolvery/platform';
import { api, useApi } from '../app/api';
import { ago, fullDate, plural } from '../app/format';
import { Confirm, Item, Items } from '../app/manage';
import { Load, Section } from '../app/ui';

/** Players shut out after a parent withdrew consent. Hidden while there are none. */
export function Suspensions() {
  const loaded = useApi<Listed>('/suspensions');
  if (loaded.status === 'loading') return null;
  if (loaded.status === 'ready' && !loaded.data.players.length) return null;
  return (
    <Section title="Suspended accounts">
      <Load of={loaded}>
        {({ players, held }) => (
          <Items>
            {held && (
              <Item
                label="Deletion on hold"
                title="Deletion on hold"
                facts={[`${plural(held.count, 'account')} due for deletion`]}
                actions={
                  <Confirm
                    label="Approve deletion"
                    confirm={`Delete ${plural(held.count, 'account')}`}
                    note={`This permanently deletes ${plural(held.count, 'suspended account')}. It can't be undone.`}
                    run={async () => {
                      await api('/suspensions/release', { through: held.through });
                      loaded.retry();
                    }}
                  />
                }
              >
                <p>
                  Too many accounts came due for deletion in one day. Restore any that were
                  suspended by mistake, then approve deleting the rest.
                </p>
              </Item>
            )}
            {players.map((s) => (
              <Item
                key={s.id}
                label={s.name}
                title={s.name}
                to={profilePath(s.id)}
                facts={[
                  s.guest && 'Guest',
                  `Suspended ${ago(s.at)}`,
                  held && s.at <= held.through
                    ? 'Deletion on hold'
                    : `${s.guest ? 'Will be deleted by' : 'Will be deleted on'} ${fullDate(s.until)}`,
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
