import { type FormEvent, type ReactNode, useState } from 'react';
import {
  can,
  type InviteStatus,
  type Makers,
  type NewInvite,
  NOTE_MAX,
  profilePath,
  signInPath,
} from 'zolvery/platform';
import { ApiFailure, api, useApi, useLoad, useSession } from '../app/api';
import { Link, type Params } from '../app/router';
import { Button, ButtonLink, Load, Notice, Section } from '../app/ui';
import { Avatar, date, Problem, Shell, useAction } from './parts';

export function AcceptInvite({ params }: { params: Params }) {
  const { token } = params;
  const { actor, refresh } = useSession();
  const status = useLoad(token, () => api<InviteStatus>('/invites/check', { token }));
  const { busy, error, run } = useAction();
  const [joined, setJoined] = useState(false);
  const home = <ButtonLink to="/">See all games</ButtonLink>;

  let body: ReactNode;
  if (joined)
    body = (
      <Notice title="You're a maker" action={home}>
        You can now create and publish games on Zolvery.
      </Notice>
    );
  else if (can(actor, 'game.create'))
    body = (
      <Notice title="You're already a maker" action={home}>
        This invite is still unused, so someone else can have it.
      </Notice>
    );
  else if (
    status.status === 'error' &&
    status.error instanceof ApiFailure &&
    status.error.status === 404
  )
    body = (
      <Notice title="This invite doesn't work" action={home}>
        {status.error.message}. Ask whoever invited you for a new link.
      </Notice>
    );
  else
    body = (
      <Load of={status}>
        {({ expires }) => (
          <>
            <Notice
              title="You're invited to make games"
              action={
                can(actor, 'invite.accept') ? (
                  <Button
                    kind="primary"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await api('/invites/accept', { token });
                        setJoined(true);
                        await refresh();
                      })
                    }
                  >
                    Become a maker
                  </Button>
                ) : (
                  <ButtonLink to={signInPath(location.pathname)}>Sign in to accept</ButtonLink>
                )
              }
            >
              Makers create and publish games on Zolvery. This invite works once and expires{' '}
              {date(expires, true)}.
            </Notice>
            <div className="acct-center">
              <Problem>{error}</Problem>
            </div>
          </>
        )}
      </Load>
    );
  return <Shell>{body}</Shell>;
}

export function ManageMakers() {
  const { actor } = useSession();
  return (
    <Shell>
      {can(actor, 'moderate') ? (
        <Manage />
      ) : (
        <Notice title="Moderators only" action={<ButtonLink to="/">See all games</ButtonLink>}>
          Only moderators can invite makers.
        </Notice>
      )}
    </Shell>
  );
}

function Manage() {
  const loaded = useApi<Makers>('/invites');
  return <Load of={loaded}>{(m) => <Lists initial={m} />}</Load>;
}

function Lists({ initial }: { initial: Makers }) {
  const { actor } = useSession();
  const [data, setData] = useState(initial);
  const [note, setNote] = useState('');
  const [made, setMade] = useState<NewInvite | null>(null);
  const [copied, setCopied] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const create = useAction();
  const change = useAction();
  const reload = async () => setData(await api<Makers>('/invites'));
  const link = made && `${location.origin}/invite/${made.token}`;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.run(async () => {
      setMade(await api<NewInvite>('/invites', { note }));
      setCopied(false);
      setNote('');
      await reload();
    });
  };
  const act = (path: string) =>
    change.run(async () => {
      await api(path, {});
      setRemoving(null);
      await reload();
    });

  return (
    <>
      <Link to="/account" className="acct-back">
        ← Account
      </Link>
      <h1 className="acct-title">Makers</h1>

      <Section title="Invite a maker">
        <form className="acct-form" onSubmit={submit}>
          <label className="field">
            Who is it for? (optional)
            <input value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)} />
          </label>
          <Problem>{create.error}</Problem>
          <div className="acct-actions">
            <Button type="submit" kind="primary" disabled={create.busy}>
              Create invite link
            </Button>
          </div>
        </form>
        {link && (
          <div className="acct-card">
            <label className="field">
              Invite link
              <input readOnly value={link} onFocus={(e) => e.target.select()} />
            </label>
            <p className="acct-hint">Copy it now. It works once and won't be shown again.</p>
            <div className="acct-actions">
              <Button
                onClick={() =>
                  navigator.clipboard?.writeText(link).then(
                    () => setCopied(true),
                    () => create.setError("Couldn't copy. Select the link and copy it yourself."),
                  )
                }
              >
                {copied ? 'Copied' : 'Copy link'}
              </Button>
            </div>
          </div>
        )}
      </Section>

      <Problem>{change.error}</Problem>
      <Section title="Open invites" aside={data.invites.length || undefined}>
        {data.invites.length ? (
          <ul className="acct-list">
            {data.invites.map((i) => (
              <li key={i.id}>
                <span className="acct-grow">
                  {i.note || 'Unnamed invite'}
                  <small>Expires {date(i.expires, true)}</small>
                </span>
                <Button
                  kind="quiet"
                  disabled={change.busy}
                  aria-label={`Cancel invite for ${i.note || 'unnamed invite'}`}
                  onClick={() => {
                    if (made?.invite.id === i.id) setMade(null);
                    act(`/invites/${i.id}/cancel`);
                  }}
                >
                  Cancel
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="acct-empty">No open invites.</p>
        )}
      </Section>

      <Section title="Current makers" aside={data.makers.length || undefined}>
        {data.makers.length ? (
          <ul className="acct-list">
            {data.makers.map((m) => (
              <li key={m.id}>
                <Link to={profilePath(m.id)} className="acct-grow acct-person">
                  <Avatar name={m.name} />
                  <span>
                    {m.name}
                    {m.id === actor.id && <small>You</small>}
                  </span>
                </Link>
                {m.id !== actor.id &&
                  (removing === m.id ? (
                    <>
                      <Button kind="quiet" onClick={() => setRemoving(null)}>
                        Keep
                      </Button>
                      <Button
                        kind="quiet"
                        disabled={change.busy}
                        onClick={() => act(`/makers/${m.id}/remove`)}
                      >
                        Confirm removal
                      </Button>
                    </>
                  ) : (
                    <Button
                      kind="quiet"
                      aria-label={`Remove ${m.name}`}
                      onClick={() => setRemoving(m.id)}
                    >
                      Remove
                    </Button>
                  ))}
              </li>
            ))}
          </ul>
        ) : (
          <p className="acct-empty">No makers yet. Create an invite to add one.</p>
        )}
      </Section>
    </>
  );
}
