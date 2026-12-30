import { useState } from 'react';
import {
  can,
  type Draft,
  type MakerGame,
  type NewToken,
  type Scope,
  TOKEN_NAME_MAX,
  type TokenInfo,
} from 'zolvery/platform';
import { TEMPLATES } from 'zolvery/templates';
import { api, useApi, useSession } from '../app/api';
import { Slot } from '../app/registry';
import { Link, navigate } from '../app/router';
import { BarButton, Button, ButtonLink, Dialog, GameIcon, Load, Page, Section } from '../app/ui';
import { playPath } from '../play/model';
import { CopyField } from '../play/share';
import '../home/home.css';
import '../play/play.css';
import { ago, MakersOnly, Problem, useAction } from './common';
import './editor.css';

function Templates() {
  const act = useAction();
  const create = (template: string) =>
    act.run(async () => {
      const d = await api<Draft>('/maker/games', { template });
      navigate(`/make/${d.id}`);
    });
  return (
    <div className="mk-templates">
      {TEMPLATES.map((t) => (
        <button key={t.id} type="button" disabled={act.busy} onClick={() => create(t.id)}>
          <b>{t.title}</b>
          <span>{t.description}</span>
        </button>
      ))}
      <Problem>{act.error}</Problem>
    </div>
  );
}

function statusOf(g: MakerGame) {
  if (g.hidden) return 'Hidden by a moderator';
  if (!g.live) return 'Draft';
  return `Version ${g.live}${g.changed ? ', unpublished changes' : ' live'}`;
}

function Row({ game: g, onGone }: { game: MakerGame; onGone: () => void }) {
  const [asking, setAsking] = useState(false);
  const act = useAction();
  return (
    <li className="mk-game">
      <Link to={`/make/${g.id}`} className="game-row">
        <GameIcon src={g.icon} />
        <span className="game-row-text">
          <span>{g.name}</span>
          <small>
            {statusOf(g)} · {ago(g.updatedAt)}
            {g.parent && ` · remix of ${g.parent.name}`}
          </small>
          <Slot name="maker.game" props={{ game: g }} />
        </span>
      </Link>
      <Slot name="maker.actions" props={{ game: g }} />
      {g.slug && (
        <ButtonLink kind="quiet" to={playPath(g.slug)}>
          Play
        </ButtonLink>
      )}
      {!g.hidden && (
        <BarButton
          icon="trash"
          label={`Delete ${g.name}`}
          compact
          onClick={() => setAsking(true)}
        />
      )}
      {asking && (
        <Dialog title={`Delete ${g.name}?`} onClose={() => setAsking(false)}>
          <p className="panel-lead">
            {g.live
              ? 'This permanently removes the game and all its versions for every player.'
              : 'This permanently removes the draft.'}
          </p>
          <Problem>{act.error}</Problem>
          <Button
            kind="primary"
            disabled={act.busy}
            onClick={() =>
              act.run(async () => {
                await api(`/maker/games/${g.id}/delete`, {});
                onGone();
              })
            }
          >
            {g.live ? 'Delete game' : 'Delete draft'}
          </Button>
        </Dialog>
      )}
    </li>
  );
}

function List({ adding, onClose }: { adding: boolean; onClose: () => void }) {
  const games = useApi<MakerGame[]>('/maker/games');
  const [gone, setGone] = useState<string[]>([]);
  return (
    <>
      {adding && (
        <Dialog title="Start a new game" onClose={onClose}>
          <Templates />
        </Dialog>
      )}
      <Load of={games}>
        {(all) => {
          const list = all.filter((g) => !gone.includes(g.id));
          if (!list.length)
            return (
              <Section title="Start your first game">
                <p className="mk-lead">Pick a starting point, or remix any game from its page.</p>
                <Templates />
              </Section>
            );
          return (
            <Section title="Your games" aside={list.length}>
              <ul className="game-list">
                {list.map((g) => (
                  <Row key={g.id} game={g} onGone={() => setGone((x) => [...x, g.id])} />
                ))}
              </ul>
            </Section>
          );
        }}
      </Load>
    </>
  );
}

export function GamesPage() {
  const { actor } = useSession();
  const [adding, setAdding] = useState(false);
  return (
    <Page
      narrow
      actions={
        can(actor, 'game.create') && (
          <BarButton icon="plus" label="New game" onClick={() => setAdding(true)} />
        )
      }
    >
      <MakersOnly>
        <main className="home mk">
          <h1 className="sr-only">My games</h1>
          <List adding={adding} onClose={() => setAdding(false)} />
          <Section title="Work on your computer">
            <p className="mk-lead">
              Use your own editor or coding agent with <code>zolvery dev</code>,{' '}
              <code>zolvery test</code>, and <code>zolvery push</code>.
            </p>
            <ButtonLink kind="secondary" to="/make/tokens">
              Manage CLI tokens
            </ButtonLink>
          </Section>
        </main>
      </MakersOnly>
    </Page>
  );
}

const SCOPE_NAMES: Record<Scope, string> = {
  drafts: 'Save drafts',
  publish: 'Save drafts and publish',
};

function Tokens() {
  const tokens = useApi<TokenInfo[]>('/tokens');
  const [name, setName] = useState('');
  const [scope, setScope] = useState<Scope>('drafts');
  const [made, setMade] = useState<NewToken | null>(null);
  const act = useAction();
  return (
    <>
      <Section title={made ? 'Your token' : 'New token'}>
        {made ? (
          <div className="ed-form">
            <CopyField label="Token" value={made.token} primary />
            <p className="mk-muted">Copy this token now. You won't see it again.</p>
            <Button kind="quiet" onClick={() => setMade(null)}>
              Done
            </Button>
          </div>
        ) : (
          <form
            className="ed-form"
            onSubmit={(e) => {
              e.preventDefault();
              act.run(async () => {
                setMade(await api<NewToken>('/tokens', { name, scope }));
                setName('');
                tokens.retry();
              });
            }}
          >
            <label className="field">
              <span>Name</span>
              <input
                value={name}
                maxLength={TOKEN_NAME_MAX}
                placeholder="Laptop"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="field">
              <span>Allowed to</span>
              <select value={scope} onChange={(e) => setScope(e.target.value as Scope)}>
                {Object.entries(SCOPE_NAMES).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <Button kind="primary" type="submit" disabled={act.busy}>
              Create token
            </Button>
          </form>
        )}
        <Problem>{act.error}</Problem>
      </Section>
      <Section title="Connect">
        <p className="mk-lead">Run this, then paste the token when asked.</p>
        <CopyField label="Sign-in command" value={`zolvery login --server ${location.origin}`} />
      </Section>
      <Section title="Active tokens">
        <Load of={tokens}>
          {(list) =>
            list.length ? (
              <ul className="game-list">
                {list.map((t) => (
                  <li key={t.id} className="mk-game">
                    <span className="game-row mk-token">
                      <span className="game-row-text">
                        <span>{t.name}</span>
                        <small>
                          {SCOPE_NAMES[t.scope]} ·{' '}
                          {t.usedAt ? `used ${ago(t.usedAt)}` : 'never used'} · expires{' '}
                          {new Date(t.expiresAt).toLocaleDateString()}
                        </small>
                      </span>
                    </span>
                    <Button
                      kind="quiet"
                      disabled={act.busy}
                      aria-label={`Revoke ${t.name}`}
                      onClick={() =>
                        act.run(async () => {
                          await api(`/tokens/${t.id}/revoke`, {});
                          if (made?.id === t.id) setMade(null);
                          tokens.retry();
                        })
                      }
                    >
                      Revoke
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mk-muted">No tokens yet.</p>
            )
          }
        </Load>
      </Section>
    </>
  );
}

export function TokensPage() {
  return (
    <Page title="CLI tokens" back={{ to: '/make', label: 'My games' }}>
      <MakersOnly>
        <main className="home mk">
          <p className="mk-lead">
            A token lets the command line reach your games for 30 days. It can't change your
            account.
          </p>
          <Tokens />
        </main>
      </MakersOnly>
    </Page>
  );
}
