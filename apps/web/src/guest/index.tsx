// Guests who play at tables or in private games with only a name, visitors in daily games,
// and their way to an account.
import { type ReactNode, useState } from 'react';
import {
  type Actor,
  authPath,
  GUEST_ACTIVE_DAYS,
  GUEST_DAYS,
  hasAccount,
  isJudged,
  type JoinAsGuest,
  safeNext,
  signInPath,
  type Table,
  TERMS_VERSION,
} from 'zolvery/platform';
import { cadenceOf, entersVote, ranks, victors } from 'zolvery/runtime';
import { date, NameForm } from '../account/parts';
import { ApiFailure, api, useSession } from '../app/api';
import { defineFeature, type Slots } from '../app/features';
import { CADENCE } from '../app/format';
import { useObservation } from '../app/GameFrame';
import { recall, remember } from '../app/memory';
import { Link, usePath } from '../app/router';
import { Avatar, Button, Dialog, Icon, type IconName } from '../app/ui';
import { liveOf } from '../boards/live';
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
  /** More to send with the name. */
  more?: object;
  /** Runs once the guest is in. */
  then?: (answer: any) => void;
  /** What pressing the button does, for the terms notice. */
  doing?: string;
}

function JoinForm({ path, back, action, note, more, then, doing = 'joining' }: JoinProps) {
  const { signIn, refresh } = useSession();
  const save = async (name: string) => {
    const body: JoinAsGuest = { ...more, name, terms: TERMS_VERSION };
    let answer: unknown;
    try {
      answer = await api(path, body);
    } catch (e) {
      // Joined from another tab meanwhile.
      if (e instanceof ApiFailure && e.status === 409) await refresh();
      throw e;
    }
    await refresh();
    then?.(answer);
  };
  return (
    <div className="guest-join">
      <NameForm
        initial=""
        label="Your name"
        hint={`Other players see this. We keep it ${GUEST_DAYS} days, or ${GUEST_ACTIVE_DAYS} after you last play.`}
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
        <TermsOnPress doing={doing} />
      </NameForm>
    </div>
  );
}

/** Asks a visitor for a name and seats them. `compact` opens the form in a dialog. */
export function GuestJoin({
  compact,
  confirm = 'Join',
  kind = 'primary',
  icon,
  ...form
}: JoinProps & {
  compact?: boolean;
  confirm?: string;
  kind?: 'primary' | 'secondary';
  icon?: IconName;
}) {
  const [open, setOpen] = useState(false);
  const { action } = form;
  if (!compact) return <JoinForm {...form} />;
  return (
    <>
      <Button kind={kind} onClick={() => setOpen(true)}>
        {icon && <Icon name={icon} />}
        {action}
      </Button>
      {open && (
        <Dialog title={action} onClose={() => setOpen(false)}>
          <JoinForm {...form} action={confirm} />
        </Dialog>
      )}
    </>
  );
}

function GuestMenu() {
  const { actor, signIn } = useSession();
  const path = usePath();
  const [at, setAt] = useState<string | null>(null);
  const close = () => setAt(null);
  if (at !== null && at !== path) close();
  if (!actor.guest) return null;
  return (
    <>
      <button
        type="button"
        className="guest-me"
        data-replay="block"
        aria-label={`Guest menu: ${actor.name}`}
        aria-haspopup="dialog"
        onClick={() => setAt(path)}
      >
        <Avatar name={actor.name} />
        <span className="guest-me-name">{actor.name}</span>
      </button>
      {at === path && (
        <Dialog title="Guest account" onClose={close}>
          <div className="guest-who">
            <b>{actor.name}</b>
            <span>Guest until {date(actor.guest.until, true)}</span>
          </div>
          {signIn && (
            <div className="guest-offer">
              <p>Keep your name and results for good, host live games, and play ranked.</p>
              <CreateAccount />
            </div>
          )}
          <nav className="guest-links" aria-label="Guest">
            <Link to="/account" onClick={close}>
              <Icon name="clock" />
              Your games and data
            </Link>
          </nav>
        </Dialog>
      )}
    </>
  );
}

const QUIET_MS = 24 * 3600_000;

/** An offer to keep playing under an account, after a game. */
function AfterGame({ host, game }: Slots['game.result']) {
  const { actor, signIn } = useSession();
  const o = useObservation(host);
  const [quiet, setQuiet] = useState(() => (recall<number>('guest.quiet') ?? 0) > Date.now());
  const live = liveOf(host);
  if (live?.guest) {
    if (hasAccount(actor) || actor.hidden || !signIn || live.status !== 'finished') return null;
    // A challenge leaves nothing to keep.
    if (live.archived) return null;
    const link = (
      <a className="text-link" href={authPath(here())}>
        Create a free account
      </a>
    );
    const judged = game.manifest.boards.find(isJudged);
    const span = CADENCE[cadenceOf(game.manifest)].own;
    return (
      <p className="guest-nudge">
        {entersVote(game.manifest) ? (
          judged?.votes.style === 'play' ? (
            <>{link} to play what others made and enter your own.</>
          ) : (
            <>
              Only you can see this entry. {link} to enter it in {span}{' '}
              {judged?.votes.style === 'split' ? 'round' : 'vote'}.
            </>
          )
        ) : (
          <>
            {link} to keep this result
            {ranks(game.manifest, 'daily') ? ' and compete for a place next time.' : '.'}
          </>
        )}
      </p>
    );
  }
  if (!actor.guest || actor.hidden || !signIn || quiet) return null;
  if (!live || o.me === null || !o.result) return null;
  const won = victors(o.result, o.seats.length, game.manifest.teams).includes(o.me);
  return (
    <aside className="guest-cta" aria-label="Create an account">
      <div>
        <b>{won ? 'Keep this win' : 'Keep your games'}</b>
        <p>
          {won
            ? 'A free account saves your results for good and lets you play ranked.'
            : 'A free account keeps your name for good and lets you host live games.'}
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
