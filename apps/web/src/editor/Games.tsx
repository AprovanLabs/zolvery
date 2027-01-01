import { useState } from 'react';
import { can, type Draft, type MakerGame } from 'zolvery/platform';
import { TEMPLATES } from 'zolvery/templates';
import { useAction } from '../app/actions';
import { api, useApi, useLoad, useSession } from '../app/api';
import { ago } from '../app/format';
import { assists, Slot } from '../app/registry';
import { navigate } from '../app/router';
import {
  BarButton,
  Button,
  ButtonLink,
  Dialog,
  GameIcon,
  Load,
  Page,
  Problem,
  Row,
  Rows,
  Section,
  Spinner,
} from '../app/ui';
import { playPath } from '../play/model';
import { MakersOnly } from './common';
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
  const where =
    g.listed === undefined
      ? ''
      : g.unlisted
        ? 'Unlisted by a moderator · '
        : g.listed
          ? 'Listed · '
          : 'Private · ';
  return `${where}Version ${g.live}${g.changed ? ', unpublished changes' : ' live'}`;
}

function GameRow({ game: g, onGone }: { game: MakerGame; onGone: () => void }) {
  const [asking, setAsking] = useState(false);
  const act = useAction();
  return (
    <Row
      to={`/make/${g.id}`}
      icon={<GameIcon src={g.icon} name={g.name} />}
      title={g.name}
      detail={
        <>
          {statusOf(g)} · {ago(g.updatedAt)}
          {g.parent && ` · remix of ${g.parent.name}`}
          <Slot name="maker.game" props={{ game: g }} />
        </>
      }
      actions={
        <>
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
              <p className="muted">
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
        </>
      }
    />
  );
}

function List({ adding, onClose }: { adding: boolean; onClose: () => void }) {
  const { actor } = useSession();
  const games = useApi<MakerGame[]>('/maker/games');
  const help = useLoad(`assist:${actor.id}`, () => assists(actor).catch(() => false));
  const [gone, setGone] = useState<string[]>([]);
  const invited = can(actor, 'game.create');
  const assisted = help.status === 'ready' && help.data;
  return (
    <>
      {adding && (
        <Dialog title="Start a new game" onClose={onClose}>
          <Templates />
        </Dialog>
      )}
      <Slot name="maker.start" props={{}} />
      {help.status === 'loading' ? (
        <Spinner />
      ) : (
        <Load of={games}>
          {(all) => {
            const list = all.filter((g) => !gone.includes(g.id));
            if (!list.length && assisted)
              return (
                <p className="mk-muted mk-none">
                  Your games will show here. You can also remix any game from its page.
                </p>
              );
            if (!list.length)
              return (
                <Section title="Start your first game">
                  <p className="mk-lead">Pick a starting point, or remix any game from its page.</p>
                  <Templates />
                </Section>
              );
            return (
              <Section title="Your games" aside={list.length}>
                {!invited && <p className="mk-lead">Only you can see and play these games.</p>}
                <Rows>
                  {list.map((g) => (
                    <GameRow key={g.id} game={g} onGone={() => setGone((x) => [...x, g.id])} />
                  ))}
                </Rows>
              </Section>
            );
          }}
        </Load>
      )}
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
        can(actor, 'draft.create') && (
          <BarButton icon="plus" label="New game" onClick={() => setAdding(true)} />
        )
      }
    >
      <MakersOnly>
        <main className="column mk">
          <h1 className="sr-only">My games</h1>
          <List adding={adding} onClose={() => setAdding(false)} />
        </main>
      </MakersOnly>
    </Page>
  );
}
