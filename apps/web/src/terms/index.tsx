// Bundled with the app, so it opens offline too.
import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  type AcceptTerms,
  type Session,
  TERMS,
  TERMS_DATE,
  TERMS_PATH,
  TERMS_VERSION,
  type TermsBlock,
  type TermsDue,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, onRefusal, useSession } from '../app/api';
import { defineFeature } from '../app/features';
import { Link, usePath } from '../app/router';
import { Button, Dialog, Icon, Page, Problem, RowLink } from '../app/ui';
import { BACK } from '../play/layout';
import { Questions } from '../privacy/policy';
import './terms.css';

/** Records that the player accepted the terms this app shows. */
export const acceptTerms = () => api('/account/terms', { version: TERMS_VERSION } as AcceptTerms);

/** Text with `[label](/path)` links. In a dialog they open aside, so the page stays. */
function Text({ text, aside }: { text: string; aside?: boolean }) {
  return text.split(/\[([^\]]+)\]\(([^)]+)\)/).map((part, i, all) => {
    if (i % 3 === 2) return null;
    if (i % 3 === 0) return part;
    const to = all[i + 1];
    return aside ? (
      <a key={i} href={to} target="_blank" rel="noopener">
        {part}
      </a>
    ) : (
      <Link key={i} to={to}>
        {part}
      </Link>
    );
  });
}

const block = (b: TermsBlock, i: number, aside?: boolean) =>
  typeof b === 'string' ? (
    <p key={i}>
      <Text text={b} aside={aside} />
    </p>
  ) : (
    <ul key={i}>
      {b.map((t) => (
        <li key={t}>
          <Text text={t} aside={aside} />
        </li>
      ))}
    </ul>
  );

/** The text of a set of terms. */
export const TermsBody = ({ of = TERMS, aside }: { of?: typeof TERMS; aside?: boolean }) => (
  <>
    <p className="terms-intro">{of.intro}</p>
    {of.sections.map((s) => (
      <section key={s.title}>
        <h3>{s.title}</h3>
        {s.body.map((b, i) => block(b, i, aside))}
      </section>
    ))}
  </>
);

function Accept({
  due,
  onDone,
  decline,
}: {
  due: TermsDue;
  onDone: (accepted: boolean) => void;
  decline?: boolean;
}) {
  const { refresh } = useSession();
  const act = useAction();
  // An app left open across an update would show the old text.
  const stale = due.version !== TERMS_VERSION;
  return (
    <div className="terms-accept">
      {stale && <p className="muted">The terms have changed. Reload to read the new version.</p>}
      <Problem>{act.error}</Problem>
      <div className="actions">
        {stale ? (
          <Button kind="primary" onClick={() => location.reload()}>
            Reload
          </Button>
        ) : (
          <Button
            kind="primary"
            disabled={act.busy}
            onClick={() =>
              act.run(async () => {
                await acceptTerms();
                await refresh();
                onDone(true);
              })
            }
          >
            Accept terms
          </Button>
        )}
        {decline && (
          <Button kind="quiet" disabled={act.busy} onClick={() => onDone(false)}>
            Not now
          </Button>
        )}
      </div>
    </div>
  );
}

const lead = (due: TermsDue) =>
  due.again
    ? 'We updated our terms of use. Accept them to keep sharing your name, results, entries, and games with other players.'
    : 'Accept our terms of use to share your name, results, entries, and games with other players.';

/** Asks for the terms whenever the server refuses a request for want of them. */
function Prompt() {
  const [open, setOpen] = useState<{ due: TermsDue; done: (ok: boolean) => void } | null>(null);
  const path = usePath();
  const waiting = useRef<(ok: boolean) => void>(null);

  useEffect(
    () =>
      onRefusal('terms', async () => {
        const { actor } = await api<Session>('/session').catch(() => ({ actor: null }));
        if (!actor?.id) return false;
        // Accepted in another tab.
        const due = actor.terms;
        if (!due) return true;
        return new Promise<boolean>((resolve) => {
          const done = (ok: boolean) => {
            waiting.current = null;
            setOpen(null);
            resolve(ok);
          };
          waiting.current = done;
          setOpen({ due, done });
        });
      }),
    [],
  );
  useEffect(() => () => waiting.current?.(false), [path]);

  if (!open) return null;
  return (
    <Dialog
      title={open.due.again ? 'Updated terms of use' : 'Terms of use'}
      onClose={() => open.done(false)}
    >
      <div className="terms-prompt">
        <p className="muted terms-lead">{lead(open.due)}</p>
        {open.due.version === TERMS_VERSION && (
          <div className="terms-frame">
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users scroll this region. */}
            <section className="terms-scroll terms prose" aria-label="Full terms" tabIndex={0}>
              <TermsBody aside />
            </section>
          </div>
        )}
        <Accept due={open.due} onDone={open.done} decline />
      </div>
    </Dialog>
  );
}

function TermsPage() {
  const { actor, offline } = useSession();
  const [accepted, setAccepted] = useState(false);
  return (
    <Page narrow title="Terms" back={BACK}>
      <main className="column privacy terms terms-page prose">
        <h2>Terms of use</h2>
        <p className="privacy-date">Updated {TERMS_DATE}</p>
        <TermsBody />
        <section className="terms-contact">
          <Questions about="these terms" />
        </section>
        {actor.terms && !offline ? (
          <div className="terms-end">
            <p>{lead(actor.terms)}</p>
            <Accept due={actor.terms} onDone={setAccepted} />
          </div>
        ) : (
          accepted && (
            <p className="terms-done" role="status">
              <Icon name="check" />
              You accepted these terms.
            </p>
          )
        )}
      </main>
    </Page>
  );
}

/** A checkbox for agreeing to terms. */
export const Agree = ({
  on,
  onChange,
  children,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  children: ReactNode;
}) => (
  <label className="terms-agree">
    <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
    <span>{children}</span>
  </label>
);

/** The checkbox a new player ticks before choosing a name. */
export const AgreeToTerms = (props: { on: boolean; onChange: (on: boolean) => void }) => (
  <Agree {...props}>
    I accept the{' '}
    <a className="text-link" href={TERMS_PATH} target="_blank" rel="noopener">
      terms of use
    </a>
  </Agree>
);

/** Said beside a button whose press accepts the terms. */
export const TermsOnPress = ({ doing }: { doing: string }) => (
  <p className="hint terms-press">
    By {doing}, you confirm you're 13 or older and accept the{' '}
    <a className="text-link" href={TERMS_PATH} target="_blank" rel="noopener">
      terms of use
    </a>
    . See our{' '}
    <a className="text-link" href="/privacy" target="_blank" rel="noopener">
      privacy page
    </a>
    .
  </p>
);

const Footer = () => <Link to={TERMS_PATH}>Terms</Link>;
const AccountLink = () => <RowLink to={TERMS_PATH}>Terms of use</RowLink>;

export default defineFeature({
  routes: [{ path: TERMS_PATH, component: TermsPage }],
  slots: {
    'app.overlay': [{ component: Prompt }],
    'home.footer': [{ order: 101, component: Footer }],
    'signin.footer': [{ order: 1, component: Footer }],
    'account.links': [{ order: 101, component: AccountLink }],
  },
});
