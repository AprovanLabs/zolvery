// Guests who joined a table or a private game with only a name, and their way to an account.
import { type ReactNode, useState } from 'react';
import {
  type Actor,
  authPath,
  GUEST_DAYS,
  type JoinAsGuest,
  safeNext,
  signInPath,
  type Table,
  TERMS_VERSION,
} from 'zolvery/platform';
import { date, NameForm } from '../account/parts';
import { ApiFailure, api, useSession } from '../app/api';
import { defineFeature, type Slots } from '../app/features';
import { useObservation } from '../app/GameFrame';
import { Link } from '../app/router';
import { Avatar, Button, Dialog, Icon, Menu } from '../app/ui';
import { liveOf } from '../boards/live';
import { recall, remember } from '../play/memory';
import { TermsOnPress } from '../terms';
import './guest.css';

const here = () => safeNext(location.pathname + location.search);

/** Goes straight to creating an account, then back here. */
export function CreateAccount({
  kind = 'primary',
  next = here(),
}: {
  kind?: 'primary' | 'secondary';
  next?: string;
}) {
  const { signIn } = useSession();
  if (!signIn) return null;
  return (
    <a className={`btn btn-${kind}`} href={authPath(next)}>
      Create account
    </a>
  );
}

/** Whether a visitor without a name may join this table as a guest. */
export const joinsAsGuest = (actor: Actor, table: Table) => !actor.id && !!table.guests;

interface JoinProps {
  /** The API path that admits a guest. */
  path: string;
  /** Where signing in instead leads back to. */
  back: string;
  action: string;
  /** Anything else to know before joining. */
  note?: ReactNode;
}

function JoinForm({ path, back, action, note }: JoinProps) {
  const { signIn, refresh } = useSession();
  const save = async (name: string) => {
    const body: JoinAsGuest = { name, terms: TERMS_VERSION };
    try {
      await api(path, body);
    } catch (e) {
      // Joined from another tab meanwhile.
      if (e instanceof ApiFailure && e.status === 409) await refresh();
      throw e;
    }
    await refresh();
  };
  return (
    <div className="guest-join">
      <NameForm
        initial=""
        label="Your name"
        hint={`Other players see this. We keep it for ${GUEST_DAYS} days.`}
        action={action}
        save={save}
        after={
          signIn && (
            <p className="guest-alt">
              Have an account?{' '}
              <Link className="text-link" to={signInPath(back)}>
                Sign in
              </Link>
            </p>
          )
        }
      >
        {note}
        <TermsOnPress doing="joining" />
      </NameForm>
    </div>
  );
}

/** Asks a visitor for a name and seats them. `compact` opens the form in a dialog. */
export function GuestJoin({ compact, ...form }: JoinProps & { compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const { action } = form;
  if (!compact) return <JoinForm {...form} />;
  return (
    <>
      <Button kind="primary" onClick={() => setOpen(true)}>
        {action}
      </Button>
      {open && (
        <Dialog title={action} onClose={() => setOpen(false)}>
          <JoinForm {...form} action="Join" />
        </Dialog>
      )}
    </>
  );
}

function GuestMenu() {
  const { actor, signIn } = useSession();
  if (!actor.guest) return null;
  return (
    <Menu
      label={`Guest menu: ${actor.name}`}
      className="guest-me"
      trigger={
        <>
          <Avatar name={actor.name} />
          <span className="guest-me-name">{actor.name}</span>
          <Icon name="down" size={14} />
        </>
      }
    >
      {(close) => (
        <div className="guest-menu">
          <div className="guest-who">
            <b>{actor.name}</b>
            <span>Guest until {date(actor.guest!.until, true)}</span>
          </div>
          {signIn && (
            <div className="guest-offer">
              <p>Keep your name and results, open your own tables, and play ranked.</p>
              <CreateAccount />
            </div>
          )}
          <nav className="guest-links" aria-label="Guest">
            <Link to="/account" onClick={close}>
              <Icon name="clock" />
              Your games and data
            </Link>
          </nav>
        </div>
      )}
    </Menu>
  );
}

const QUIET_MS = 24 * 3600_000;

/** An offer to keep playing under an account, after a game. */
function AfterGame({ host }: Slots['game.result']) {
  const { actor, signIn } = useSession();
  const o = useObservation(host);
  const [quiet, setQuiet] = useState(() => (recall<number>('guest.quiet') ?? 0) > Date.now());
  if (!actor.guest || actor.hidden || !signIn || quiet) return null;
  if (!liveOf(host) || o.me === null || !o.result) return null;
  const won = o.result.winners.length === 1 && o.result.winners[0] === o.me;
  return (
    <aside className="guest-cta" aria-label="Create an account">
      <div>
        <b>{won ? 'Keep this win' : 'Keep your games'}</b>
        <p>
          {won
            ? 'A free account saves your results and lets you invite friends.'
            : 'A free account keeps your name and lets you host the next one.'}
        </p>
      </div>
      <div className="guest-cta-actions">
        <CreateAccount kind="secondary" />
        <Button
          kind="quiet"
          onClick={() => {
            remember('guest.quiet', Date.now() + QUIET_MS);
            setQuiet(true);
          }}
        >
          Not now
        </Button>
      </div>
    </aside>
  );
}

export default defineFeature({
  slots: {
    header: [{ order: 100, component: GuestMenu }],
    'game.result': [{ order: 100, component: AfterGame }],
  },
});
