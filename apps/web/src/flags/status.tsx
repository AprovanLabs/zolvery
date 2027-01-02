// What moderators see of release flags. Flags are changed elsewhere.
import { useState } from 'react';
import {
  type AskFlagId,
  type ConfigStatus,
  type FlagId,
  type FlagMode,
  type FlagStatus,
  type FlagsStatus,
  profilePath,
  readReach,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useApi } from '../app/api';
import { ago, fullDate } from '../app/format';
import {
  Empty,
  Fold,
  Found,
  InlineForm,
  Item,
  Items,
  type Level,
  Pill,
  Pills,
  Specs,
  Stack,
  Tag,
  Task,
  Toolbar,
  ToolbarText,
  Warning,
} from '../app/manage';
import { Avatar, Button, CopyField, Detail, Icon, Load, Problem, Section } from '../app/ui';
import './flags.css';

const MODES: Record<FlagMode, { label: string; level: Level }> = {
  off: { label: 'Off', level: 'off' },
  some: { label: 'On for some', level: 'part' },
  all: { label: 'On for everyone', level: 'on' },
};

const day = (iso: string) => fullDate(Date.parse(`${iso}T12:00:00`));

/** "zolvery-moderators" reads as "Moderators". */
function groupName(g: string) {
  const words = g.replace(/^zolvery-/, '').replaceAll('-', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const PLACES = { web: 'Website', ios: 'iOS', android: 'Android' };

/** "ios@1.2" reads as "iOS 1.2 and later". */
function placeName(p: string) {
  const r = readReach(p);
  if (!r) return p;
  const place = r.from ? `${PLACES[r.platform]} ${r.from} and later` : PLACES[r.platform];
  return r.channel ? `${place} (internal builds)` : place;
}

function Flag({ f }: { f: FlagStatus }) {
  const mode = MODES[f.mode];
  const who = [
    ...f.groups.map((g) => (
      <Pill key={g} icon={<Icon name="people" size={14} />} hint={g}>
        {groupName(g)}
      </Pill>
    )),
    ...f.accounts.map((a) => (
      <Pill key={a.id} icon={<Avatar name={a.name} player={a.id} />} to={profilePath(a.id)}>
        {a.name}
      </Pill>
    )),
  ];
  return (
    <Item
      article
      label={`Flag ${f.name}`}
      title={f.title}
      facts={[f.name]}
      about={f.about}
      end={<Tag level={mode.level}>{mode.label}</Tag>}
    >
      {f.refused && (
        <Warning title="Latest change refused" note="The flag keeps the state shown here.">
          {f.refused}
        </Warning>
      )}
      {who.length > 0 && <Pills label="On for">{who}</Pills>}
      <Specs
        of={[
          ...(f.platforms
            ? [{ label: 'Where', value: f.platforms.map(placeName).join(', ') }]
            : []),
          { label: 'Owner', value: f.owner },
          {
            label: f.overdue ? 'Review was due' : 'Review by',
            value: (
              <>
                {day(f.review)}
                {f.overdue && <Tag strong>Overdue</Tag>}
              </>
            ),
          },
        ]}
      />
    </Item>
  );
}

function Config({ c }: { c: ConfigStatus }) {
  const set = c.value !== null && c.value !== undefined;
  return (
    <Item
      article
      label={`Setting ${c.name}`}
      title={c.title}
      facts={[c.name]}
      about={c.about}
      end={<Tag level={set ? 'on' : 'off'}>{set ? 'Custom' : 'Defaults'}</Tag>}
    >
      {c.refused && (
        <Warning title="Latest change refused" note="The settings shown here stay in use.">
          {c.refused}
        </Warning>
      )}
      {set && (
        <Fold label="Show settings">
          <pre className="flag-config">{JSON.stringify(c.value, null, 2)}</pre>
        </Fold>
      )}
    </Item>
  );
}

function Lookup({
  groups,
  flags,
  where,
}: {
  groups: string[];
  flags: FlagStatus[];
  where: string;
}) {
  const [player, setPlayer] = useState('');
  const [found, setFound] = useState<FlagId>();
  const act = useAction();
  const titleOf = (name: string) => flags.find((f) => f.name === name)?.title ?? name;
  return (
    <Task
      title="Look up a player"
      about={`See which flags a player has, and get the id that names them in ${where}.`}
    >
      <InlineForm
        label="Player name or profile link"
        action="Get flag id"
        bare
        placeholder="Name or profile link"
        error={act.error}
        disabled={act.busy || !player.trim()}
        value={player}
        maxLength={300}
        autoComplete="off"
        onChange={(e) => {
          setPlayer(e.target.value);
          act.setError(null);
        }}
        onSubmit={() => {
          setFound(undefined);
          act.run(async () =>
            setFound(await api<FlagId>('/flags/id', { player } satisfies AskFlagId)),
          );
        }}
      />
      {found && (
        <Found>
          <CopyField key={found.id} label={`Flag id for ${found.player.name}`} value={found.id} />
          {found.on.length ? (
            <Pills label={`On for ${found.player.name}`}>
              {found.on.map((n) => (
                <Pill key={n} icon={<Icon name="check" size={14} />} hint={n}>
                  {titleOf(n)}
                </Pill>
              ))}
            </Pills>
          ) : (
            <p>No flags are on for {found.player.name}.</p>
          )}
          <p>
            To turn a flag on for them, add a condition in {where} where <code>flag_account</code>{' '}
            equals this id.
          </p>
        </Found>
      )}
      <Fold label={`How to set conditions in ${where}`}>
        <div className="flag-guide">
          <Detail label="Everyone">No conditions</Detail>
          <Detail label="One player">
            <code>flag_account</code> equals their flag id
          </Detail>
          {groups.map((g) => (
            <Detail key={g} label={groupName(g)}>
              <code>flag_group</code> equals <code>{g}</code>
            </Detail>
          ))}
          {flags.some((f) => f.platforms) && (
            <Detail label="Where">
              <code>flag_platform</code> equals <code>web</code>, <code>ios</code>,{' '}
              <code>android</code>, a first release such as <code>ios@1.2</code>, or internal builds
              alone, such as <code>ios-internal</code>
            </Detail>
          )}
          <p className="hint">
            Give each condition its own set at 100% rollout. Visitors and guests get a flag only
            when it is on for everyone.
            {flags.some((f) => f.platforms) &&
              ' To change where a flag applies, add the same flag_platform condition to every set. Without it, the flag keeps its usual places.'}
          </p>
        </div>
      </Fold>
    </Task>
  );
}

function Source({ s, busy, refresh }: { s: FlagsStatus; busy: boolean; refresh: () => void }) {
  const { source } = s;
  if (!source?.url)
    return (
      <Toolbar>
        <ToolbarText icon={source ? 'code' : 'offline'}>
          {source
            ? `Set by ${source.name.toLowerCase()}.`
            : 'No flag service is connected, so every flag is off.'}
        </ToolbarText>
      </Toolbar>
    );
  return (
    <Toolbar>
      <ToolbarText
        note={`${s.checked === null ? 'Not checked yet' : `Last checked ${ago(s.checked)}`} · Changes arrive within a minute`}
      >
        Flags are changed in {source.name}.
      </ToolbarText>
      <div className="actions">
        <Button small kind="quiet" disabled={busy} onClick={refresh}>
          <Icon name="restart" size={14} />
          Refresh
        </Button>
        <a
          className="btn btn-secondary btn-small"
          href={source.url}
          target="_blank"
          rel="noopener noreferrer"
        >
          Open {source.name}
          <Icon name="out" size={14} />
        </a>
      </div>
    </Toolbar>
  );
}

export function Status() {
  const loaded = useApi<FlagsStatus>('/flags');
  const [next, set] = useState<FlagsStatus>();
  const act = useAction();
  const now = next ?? (loaded.status === 'ready' ? loaded.data : null);
  const on = now?.flags.filter((f) => f.mode !== 'off').length;
  return (
    <Section
      title="Feature flags"
      aside={now?.flags.length ? `${on} of ${now.flags.length} on` : undefined}
    >
      <Load of={loaded}>
        {(first) => {
          const s = next ?? first;
          return (
            <div className="flags">
              <Stack>
                <Source
                  s={s}
                  busy={act.busy}
                  refresh={() => act.run(async () => set(await api<FlagsStatus>('/flags')))}
                />
                <Problem>{act.error}</Problem>
                {s.failure && (
                  <Warning
                    icon="offline"
                    title={`Couldn't check ${s.source?.name ?? 'for changes'}`}
                    note="Flags keep their last settings."
                  >
                    {s.failure}
                  </Warning>
                )}
                {s.flags.length ? (
                  <Items framed label="Flags">
                    {s.flags.map((f) => (
                      <Flag key={f.name} f={f} />
                    ))}
                  </Items>
                ) : (
                  <Empty icon="flag" title="There are no feature flags.">
                    Flags declared in Zolvery's code show up here.
                  </Empty>
                )}
                {s.configs && (
                  <Items framed label="Remote settings">
                    {s.configs.map((c) => (
                      <Config key={c.name} c={c} />
                    ))}
                  </Items>
                )}
              </Stack>
              <Lookup
                groups={s.groups}
                flags={s.flags}
                where={s.source?.url ? s.source.name : 'PostHog'}
              />
            </div>
          );
        }}
      </Load>
    </Section>
  );
}
