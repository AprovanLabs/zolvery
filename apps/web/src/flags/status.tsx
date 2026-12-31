// What moderators see of release flags. Flags are changed elsewhere.
import { Fragment, useState } from 'react';
import {
  type AskFlagId,
  type FlagId,
  type FlagMode,
  type FlagStatus,
  type FlagsStatus,
  profilePath,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useApi } from '../app/api';
import { ago, fullDate, names } from '../app/format';
import { Empty, InlineForm, Item, Items, Stack, Tag } from '../app/manage';
import { Link } from '../app/router';
import { CopyField, Load, Problem, Section, TextButton } from '../app/ui';
import './flags.css';

const MODES: Record<FlagMode, string> = {
  off: 'Off',
  some: 'On for some',
  all: 'On for everyone',
};

const day = (iso: string) => fullDate(Date.parse(`${iso}T12:00:00`));

function Flag({ f }: { f: FlagStatus }) {
  const who = [
    ...f.groups.map((g) => <code key={g}>{g}</code>),
    ...f.accounts.map((a) => (
      <Link key={a.id} className="text-link" to={profilePath(a.id)}>
        {a.name}
      </Link>
    )),
  ];
  return (
    <Item
      article
      label={`Flag ${f.name}`}
      title={f.name}
      facts={[f.about]}
      end={<Tag strong={f.mode !== 'off'}>{MODES[f.mode]}</Tag>}
    >
      {who.length > 0 && (
        <p>
          {who.map((w, i) => (
            <Fragment key={w.key}>
              {i > 0 && ', '}
              {w}
            </Fragment>
          ))}
        </p>
      )}
      {f.refused && (
        <p className="problem">
          <strong>Refused:</strong> {f.refused}
        </p>
      )}
      <p className="hint">
        Owner: {f.owner}.{' '}
        {f.overdue ? (
          <strong>Review was due {day(f.review)}.</strong>
        ) : (
          `Review by ${day(f.review)}.`
        )}
      </p>
    </Item>
  );
}

function Lookup({ groups, where }: { groups: string[]; where: string }) {
  const [player, setPlayer] = useState('');
  const [found, setFound] = useState<FlagId>();
  const act = useAction();
  return (
    <Stack>
      <InlineForm
        label="Player name or profile link"
        action="Get flag id"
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
        hint={
          <>
            To turn a flag on for one player, add a condition in {where} where{' '}
            <code>flag_account</code> equals their flag id. For a group, use <code>flag_group</code>{' '}
            with{' '}
            {groups.map((g, i) => (
              <Fragment key={g}>
                {i > 0 && ' or '}
                <code>{g}</code>
              </Fragment>
            ))}
            .
          </>
        }
      />
      {found && (
        <div className="card">
          <CopyField key={found.id} label={`Flag id for ${found.player.name}`} value={found.id} />
          <p className="hint">
            {found.on.length
              ? `On for ${found.player.name}: ${names(found.on)}.`
              : `No flags are on for ${found.player.name}.`}
          </p>
        </div>
      )}
    </Stack>
  );
}

function Shown({ first }: { first: FlagsStatus }) {
  const [s, set] = useState(first);
  const act = useAction();
  const { source } = s;
  return (
    <div className="flags">
      <div className="flag-source">
        <p className="muted">
          {!source ? (
            'No flag service is connected, so every flag is off.'
          ) : source.url ? (
            <>
              Change flags in{' '}
              <a className="text-link" href={source.url} target="_blank" rel="noopener noreferrer">
                {source.name}
              </a>
              . Changes arrive within a minute.{' '}
              {s.checked === null ? 'Not checked yet.' : `Last checked ${ago(s.checked)}.`}
            </>
          ) : (
            `Set by ${source.name.toLowerCase()}.`
          )}
        </p>
        {source?.url && (
          <TextButton
            disabled={act.busy}
            onClick={() => act.run(async () => set(await api<FlagsStatus>('/flags')))}
          >
            Refresh
          </TextButton>
        )}
      </div>
      <Problem>{act.error}</Problem>
      {s.failure && (
        <p className="problem">
          Couldn't check {source?.name}: {s.failure}. Flags keep their last settings.
        </p>
      )}
      {s.flags.length ? (
        <Items>
          {s.flags.map((f) => (
            <Flag key={f.name} f={f} />
          ))}
        </Items>
      ) : (
        <Empty icon="flag" title="There are no feature flags." />
      )}
      <Lookup groups={s.groups} where={source?.url ? source.name : 'PostHog'} />
    </div>
  );
}

export function Status() {
  const loaded = useApi<FlagsStatus>('/flags');
  return (
    <Section title="Feature flags">
      <Load of={loaded}>{(s) => <Shown first={s} />}</Load>
    </Section>
  );
}
