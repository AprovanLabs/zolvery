import { type FormEvent, type ReactNode, useState } from 'react';
import {
  type Account,
  type AuthRedirect,
  cleanName,
  NAME_MAX,
  nameProblem,
  safeNext,
  signInPath,
} from 'zolvery/platform';
import { api, useSession } from '../app/api';
import { Button, ButtonLink, Notice, Page } from '../app/ui';

export const query = (key: string) => new URLSearchParams(location.search).get(key);
export const nextPath = () => safeNext(query('next'));

export const date = (ms: number, day = false) =>
  new Date(ms).toLocaleDateString(undefined, {
    month: day ? 'short' : 'long',
    ...(day ? { day: 'numeric' } : { year: 'numeric' }),
  });

export function Shell({ children, narrow }: { children: ReactNode; narrow?: boolean }) {
  return (
    <Page>
      <main className={narrow ? 'acct acct-narrow' : 'acct'}>{children}</main>
    </Page>
  );
}

export function Avatar({ name, large }: { name: string; large?: boolean }) {
  return (
    <span className={large ? 'avatar avatar-large' : 'avatar'} aria-hidden="true">
      {[...name][0]?.toUpperCase()}
    </span>
  );
}

export function Identity({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="acct-id">
      <Avatar name={name} large />
      <div>
        <h1>{name}</h1>
        <p>{children}</p>
      </div>
    </div>
  );
}

export function SignInFirst({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Notice
      title={title}
      action={<ButtonLink to={signInPath(location.pathname)}>Sign in</ButtonLink>}
    >
      {children}
    </Notice>
  );
}

/** Runs one action at a time and keeps its error. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(work: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, setError, run };
}

export const Problem = ({ children }: { children: ReactNode }) =>
  children ? (
    <p className="acct-problem" role="alert">
      {children}
    </p>
  ) : null;

/** Asks the server where to go and leaves the page. */
export async function leave(path: string) {
  const { to } = await api<AuthRedirect>(path, {});
  location.assign(to);
}

export function NameForm({
  initial,
  action,
  done,
  onSaved,
}: {
  initial: string;
  action: string;
  done?: string;
  onSaved?: (a: Account) => void;
}) {
  const session = useSession();
  const [name, setName] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [note, setNote] = useState(false);
  const { busy, error, setError, run } = useAction();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const problem = nameProblem(name);
    setNote(false);
    if (problem) return setError(problem);
    run(async () => {
      const a = await api<Account>('/account/name', { name });
      await session.refresh();
      setName(a.name);
      setSaved(a.name);
      setNote(true);
      onSaved?.(a);
    });
  };

  return (
    <form className="acct-form" onSubmit={submit} noValidate>
      <label className="field">
        Display name
        <input
          value={name}
          maxLength={NAME_MAX * 2}
          autoComplete="nickname"
          aria-invalid={!!error}
          aria-describedby="name-hint"
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
            setNote(false);
          }}
        />
      </label>
      <p id="name-hint" className="acct-hint">
        Other players see this name.
      </p>
      <Problem>{error}</Problem>
      <div className="acct-actions">
        <Button
          type="submit"
          kind="primary"
          disabled={busy || (!!done && cleanName(name) === saved)}
        >
          {action}
        </Button>
        {note && done && (
          <span className="acct-hint" role="status">
            {done}
          </span>
        )}
      </div>
    </form>
  );
}
