import { useState } from 'react';
import {
  FEEDBACK,
  type Feedback,
  type FeedbackList,
  type FeedbackMeta,
  profilePath,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useApi } from '../app/api';
import { ago, number } from '../app/format';
import { Confirm, Empty, Facts, Glyph, Item, Items, Quote, Tag, Toolbar } from '../app/manage';
import { Link } from '../app/router';
import { Avatar, Button, ButtonLink, Load, Problem, Section, Tabs } from '../app/ui';
import { shortDay } from '../boards/format';
import { playPath } from '../play/model';
import { supplyPath } from '../supply/path';
import './feedback.css';

/** Mistakes shown among other sections before a moderator asks for the rest. */
const FIRST = 5;

const PLACES: Record<FeedbackMeta['platform'], string> = {
  web: 'Website',
  ios: 'iOS app',
  android: 'Android app',
  other: 'Unknown platform',
};

function Message({ f, removed }: { f: Feedback; removed: () => void }) {
  const { width, height, scale } = f.viewport;
  const m = f.meta;
  const day = f.mistake?.day && !f.game.gone ? f.mistake.day : null;
  return (
    <Item
      label={`Feedback on ${f.game.name}`}
      icon={f.by ? <Avatar name={f.by.name} player={f.by.id} /> : <Glyph name="person" />}
      title={f.game.name}
      to={f.game.gone ? null : playPath(f.game.slug)}
      facts={[
        f.by ? (
          <Link className="text-link" to={profilePath(f.by.id)}>
            {f.by.name}
          </Link>
        ) : (
          'Not signed in'
        ),
        ago(f.at),
        f.mistake && !day && 'Practice',
      ]}
      end={f.mistake && <Tag strong>Mistake</Tag>}
      actions={
        <Confirm
          kind="quiet"
          icon="trash"
          label="Delete"
          confirm="Confirm delete"
          note="This message and its screenshot are deleted for good."
          run={async () => {
            await api(`/feedback/${f.id}/delete`, {});
            removed();
          }}
          before={
            day && (
              <ButtonLink small kind="secondary" to={supplyPath(f.game.slug, day)}>
                Puzzle for {shortDay(day)}
              </ButtonLink>
            )
          }
        />
      }
    >
      <Quote>{f.text}</Quote>
      {f.shot && (
        <a className="feedback-shot" href={f.shot} target="_blank" rel="noreferrer">
          <img
            src={f.shot}
            alt={`Screenshot sent with feedback on ${f.game.name}`}
            loading="lazy"
          />
        </a>
      )}
      <div className="feedback-facts">
        {m && (
          <p className="hint">
            <Facts
              of={[
                m.appVersion ? `${PLACES[m.platform]} ${m.appVersion}` : PLACES[m.platform],
                m.os,
                m.browser,
                m.commit && `Build ${m.commit}`,
              ]}
            />
          </p>
        )}
        <p className="hint">
          <Facts
            of={[
              `${width} × ${height}${scale !== 1 ? ` at ${scale}x` : ''}`,
              <span title={f.version}>
                Game version {f.version.slice(0, 8)}
                {f.game.gone ? ' (game removed)' : f.current ? ' (current)' : ' (older)'}
              </span>,
            ]}
          />
        </p>
      </div>
    </Item>
  );
}

const pathOf = (mistakes: boolean, before?: number | null) => {
  const q = [before && `before=${before}`, mistakes && 'mistakes=1'].filter(Boolean).join('&');
  return q ? `/feedback?${q}` : '/feedback';
};

function List({ first, mistakes, few }: { first: FeedbackList; mistakes: boolean; few?: boolean }) {
  const [list, setList] = useState(first);
  const [all, setAll] = useState(!few);
  const act = useAction();
  const shown = all ? list.items : list.items.slice(0, FIRST);
  const older = () => {
    if (!all && shown.length < list.items.length) return setAll(true);
    act.run(async () => {
      const next = await api<FeedbackList>(pathOf(mistakes, list.more ?? undefined));
      setAll(true);
      setList((l) => ({ ...next, items: [...l.items, ...next.items] }));
    });
  };
  const body = (
    <>
      {shown.length ? (
        <Items>
          {shown.map((f) => (
            <Message
              key={f.id}
              f={f}
              removed={() =>
                setList((l) => ({
                  ...l,
                  total: l.total - 1,
                  items: l.items.filter((i) => i.id !== f.id),
                }))
              }
            />
          ))}
        </Items>
      ) : list.more ? (
        <p className="muted">Older feedback is still here.</p>
      ) : mistakes ? (
        <Empty title="No mistakes reported.">
          Players can report one under the result of a trivia or daily word game.
        </Empty>
      ) : (
        <Empty icon="chat" title="No feedback yet.">
          Players can send it from a game page, and it stays here for {FEEDBACK.keepDays} days.
        </Empty>
      )}
      <Problem>{act.error}</Problem>
      {(shown.length < list.items.length || list.more) && (
        <div className="feedback-more">
          <Button small disabled={act.busy} onClick={older}>
            Show older feedback
          </Button>
        </div>
      )}
    </>
  );
  return few ? (
    <Section title="Reported mistakes" aside={list.total ? number.format(list.total) : undefined}>
      {body}
    </Section>
  ) : (
    <section className="section" aria-label="Messages">
      {body}
    </section>
  );
}

/** Reported mistakes, among the puzzles. */
export function Mistakes() {
  const loaded = useApi<FeedbackList>(pathOf(true));
  return (
    <Load of={loaded} loading={null}>
      {(first) => <List first={first} mistakes few />}
    </Load>
  );
}

export function Inbox() {
  const [tab, setTab] = useState<'all' | 'mistakes'>('all');
  const mistakes = tab === 'mistakes';
  const loaded = useApi<FeedbackList>(pathOf(mistakes));
  return (
    <>
      <Toolbar>
        <Tabs
          segmented
          label="Feedback"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'all', label: 'All' },
            { id: 'mistakes', label: 'Mistakes' },
          ]}
        />
        <span className="hint">
          {loaded.status === 'ready' && loaded.data.total > 0
            ? `${number.format(loaded.data.total)} kept for ${FEEDBACK.keepDays} days`
            : ''}
        </span>
      </Toolbar>
      <Load of={loaded}>{(first) => <List key={tab} first={first} mistakes={mistakes} />}</Load>
    </>
  );
}
