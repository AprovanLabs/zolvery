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
import { Link } from '../app/router';
import { Button, CopyField, Load, Problem, Section, TextButton } from '../app/ui';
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
    <article className="card flag" aria-label={`Flag ${f.name}`}>
      <header>
        <h3>{f.name}</h3>
        <span className="tag" data-on={f.mode !== 'off' || undefined}>
          {MODES[f.mode]}
        </span>
      </header>
      <p className="muted">{f.about}</p>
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
    </article>
  );
}

function Lookup({ groups, where }: { groups: string[]; where: string }) {
  const [player, setPlayer] = useState('');
  const [found, setFound] = useState<FlagId>();
  const act = useAction();
  return (
    <div className="flag-lookup">
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          setFound(undefined);
          act.run(async () =>
            setFound(await api<FlagId>('/flags/id', { player } satisfies AskFlagId)),
          );
        }}
      >
        <label className="field">
          Player name or profile link
          <input
            value={player}
            maxLength={300}
            autoComplete="off"
            aria-describedby="flag-hint"
            onChange={(e) => {
              setPlayer(e.target.value);
              act.setError(null);
            }}
          />
        </label>
        <p className="hint" id="flag-hint">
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
        </p>
        <Problem>{act.error}</Problem>
        <div className="actions">
          <Button type="submit" disabled={act.busy || !player.trim()}>
            Get flag id
          </Button>
        </div>
      </form>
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
    </div>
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
        s.flags.map((f) => <Flag key={f.name} f={f} />)
      ) : (
        <p className="muted">There are no feature flags.</p>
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
