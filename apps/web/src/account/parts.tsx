import { type FormEvent, type ReactNode, useId, useState } from 'react';
import {
  type Account,
  type AuthRedirect,
  cleanName,
  NAME_MAX,
  nameProblem,
  safeNext,
  signInPath,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useSession } from '../app/api';
import { Avatar, Button, ButtonLink, Notice, Page, Problem } from '../app/ui';

export const query = (key: string) => new URLSearchParams(location.search).get(key);
export const nextPath = () => safeNext(query('next'));

export const date = (ms: number, day = false) =>
  new Date(ms).toLocaleDateString(undefined, {
    month: day ? 'short' : 'long',
    ...(day ? { day: 'numeric' } : { year: 'numeric' }),
  });

export function Shell({ children, narrow }: { children: ReactNode; narrow?: boolean }) {
  return (
    <Page narrow>
      <main className={narrow ? 'column acct-narrow' : 'column'}>{children}</main>
    </Page>
  );
}

export function Identity({
  name,
  player,
  children,
}: {
  name: string;
  player?: string;
  children: ReactNode;
}) {
  return (
    <div className="acct-id">
      <Avatar name={name} player={player} large />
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
      action={<ButtonLink to={signInPath(location.pathname + location.search)}>Sign in</ButtonLink>}
    >
      {children}
    </Notice>
  );
}

/** Asks the server where to go and leaves the page. */
export async function leave(path: string, body: unknown = {}) {
  const { to } = await api<AuthRedirect>(path, body);
  location.assign(to);
}

export function NameForm({
  initial,
  action,
  done,
  onSaved,
  before,
  save,
  label = 'Display name',
  hint = 'Other players see this name.',
  after,
  children,
}: {
  initial: string;
  action: string;
  done?: string;
  onSaved?: (a: Account) => void;
  /** Runs before the name is saved. Throw to stop. */
  before?: () => Promise<unknown>;
  /** Takes the name in place of renaming the signed-in player. */
  save?: (name: string) => Promise<unknown>;
  label?: string;
  hint?: string | null;
  /** Shown under the button. */
  after?: ReactNode;
  children?: ReactNode;
}) {
  const hintId = useId();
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
      await before?.();
      if (save) return void (await save(cleanName(name)));
      const a = await api<Account>('/account/name', { name });
      await session.refresh();
      setName(a.name);
      setSaved(a.name);
      setNote(true);
      onSaved?.(a);
    });
  };

  return (
    <form className="form" onSubmit={submit} noValidate>
      <label className="field">
        {label}
        <input
          value={name}
          maxLength={NAME_MAX * 2}
          autoComplete="nickname"
          aria-invalid={!!error}
          aria-describedby={hint ? hintId : undefined}
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
            setNote(false);
          }}
        />
      </label>
      {hint && (
        <p id={hintId} className="hint">
          {hint}
        </p>
      )}
      {children && <div onChange={() => setError(null)}>{children}</div>}
      <Problem>{error}</Problem>
      <div className="actions">
        <Button
          type="submit"
          kind="primary"
          disabled={busy || (!!done && cleanName(name) === saved)}
        >
          {action}
        </Button>
        {note && done && (
          <span className="hint" role="status">
            {done}
          </span>
        )}
      </div>
      {after}
    </form>
  );
}
