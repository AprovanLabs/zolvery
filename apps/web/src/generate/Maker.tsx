import { useCallback, useEffect, useRef, useState } from 'react';
import {
  EXAMPLE_MAX,
  type MakerGeneration,
  type NewMakerGeneration,
  PROMPT_MAX,
  upgradeName,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useApi, useSession } from '../app/api';
import type { Slots } from '../app/features';
import { Fold, Items, Stack } from '../app/manage';
import { Slot } from '../app/registry';
import { Button, Load, Problem, Section } from '../app/ui';
import { Balance } from '../assist/Balance';
import { Closed } from '../assist/parts';
import { forgetStatus } from '../assist/status';
import { readContent } from '../boards/text';
import { AskFor, Request } from './Requests';
import './generate.css';

const TITLE = 'Make puzzles with AI';

function Ask({
  path,
  st,
  done,
  close,
}: {
  path: string;
  st: MakerGeneration;
  done: (next: MakerGeneration) => void;
  close: () => void;
}) {
  const [prompt, setPrompt] = useState(st.prompt);
  const [example, setExample] = useState('');
  const sample = (
    <label className="field">
      <span>{st.needsExample ? "An example of one day's content" : 'Example'}</span>
      <textarea
        required={st.needsExample}
        rows={4}
        maxLength={EXAMPLE_MAX}
        placeholder="Text or JSON"
        value={example}
        onChange={(e) => setExample(e.target.value)}
      />
    </label>
  );
  return (
    <AskFor
      g={{ kind: 'model', span: 'day', most: st.most }}
      done={done}
      close={close}
      own={{
        title: TITLE,
        ready: !st.needsExample || !!example.trim(),
        fields: (
          <>
            <label className="field">
              <span>What should they be like? (optional)</span>
              <textarea
                rows={3}
                maxLength={PROMPT_MAX}
                placeholder="A theme, a difficulty, or anything to avoid"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
              />
            </label>
            {st.needsExample ? sample : <Fold label="Give an example to follow">{sample}</Fold>}
          </>
        ),
        hint: `Each fills the next free day, starting tomorrow. ${
          st.reviewed
            ? 'Players get them once a moderator approves them.'
            : 'Each one is scheduled as soon as your game can play it.'
        }`,
        foot: (
          <Stack>
            <Balance status={st.ai} />
            <p className="ai-fine">
              Sends this description, your game's rules, and some of its content to an AI service.{' '}
              <a href="/privacy" target="_blank" rel="noopener">
                Privacy
              </a>
            </p>
          </Stack>
        ),
        send: async (count) => {
          const ask: NewMakerGeneration = {
            count,
            prompt: prompt.trim(),
            ...(example.trim() ? { example: readContent(example) } : {}),
          };
          return api<MakerGeneration>(path, ask);
        },
      }}
    />
  );
}

function Panel({
  path,
  initial,
  changed,
}: {
  path: string;
  initial: MakerGeneration;
  changed: () => void;
}) {
  const [st, setSt] = useState(initial);
  const [asking, setAsking] = useState(false);
  const [polls, setPolls] = useState(0);
  const seen = useRef(initial);
  const turn = useRef(0);
  const open = useAction();

  const take = useCallback(
    (next: MakerGeneration) => {
      const before = seen.current;
      seen.current = next;
      setSt(next);
      if (next.ai.credits?.left !== before.ai.credits?.left) forgetStatus();
      const moved = next.requests.some(
        (r) => r.made !== (before.requests.find((b) => b.id === r.id)?.made ?? 0),
      );
      if (moved) changed();
    },
    [changed],
  );
  const settle = (next: MakerGeneration) => {
    turn.current++;
    take(next);
    setPolls((n) => n + 1);
  };
  const reload = useCallback(() => {
    const mine = ++turn.current;
    api<MakerGeneration>(path)
      .then(
        (next) => mine === turn.current && take(next),
        () => {},
      )
      .finally(() => setPolls((n) => n + 1));
  }, [path, take]);

  const going = st.requests.some((r) => r.status === 'running');
  useEffect(() => {
    if (!going) return;
    const t = setTimeout(reload, 1500);
    return () => clearTimeout(t);
  }, [going, polls, reload]);

  const item = (r: MakerGeneration['requests'][number]) => (
    <Request key={r.id} r={r} changed={reload} own={`${path}/${r.id}/stop`} />
  );
  const [latest, ...older] = st.requests;
  return (
    <Stack>
      <p className="muted">
        AI writes new puzzles like the ones your game has and checks that they can be played.
      </p>
      {going ? null : st.ai.confirm || st.ai.spent ? (
        <Closed status={st.ai} update={reload} />
      ) : st.most ? (
        <div className="actions">
          <Button
            disabled={open.busy}
            onClick={() =>
              open.run(async () => {
                // Content saved by hand meanwhile changes what is needed.
                settle(await api<MakerGeneration>(path));
                setAsking(true);
              })
            }
          >
            Make puzzles
          </Button>
        </div>
      ) : (
        <p className="hint">There are no free days left to fill.</p>
      )}
      <Problem>{open.error}</Problem>
      <Balance status={st.ai} />
      {latest && <Items framed>{item(latest)}</Items>}
      {older.length > 0 && (
        <Fold label={`${older.length} earlier`}>
          <Items>{older.map(item)}</Items>
        </Fold>
      )}
      {asking && st.most > 0 && !st.ai.spent && (
        <Ask
          path={path}
          st={st}
          close={() => setAsking(false)}
          done={(next) => {
            settle(next);
            setAsking(false);
          }}
        />
      )}
    </Stack>
  );
}

export function Maker({ game, changed }: Slots['content.add']) {
  const { actor } = useSession();
  const path = `/games/${encodeURIComponent(game.slug)}/generate`;
  const loaded = useApi<MakerGeneration>(path);
  if (loaded.status === 'loading') return null;
  if (loaded.status === 'ready' && !loaded.data.ai.enabled)
    return loaded.data.ai.offer ? (
      <Section title={TITLE}>
        <p className="muted">
          <Slot
            name="upgrade"
            props={{
              action: 'ai.credits',
              note: `Having AI write daily puzzles uses the credits that come with ${upgradeName(actor, 'ai.credits')}.`,
            }}
          />
        </p>
      </Section>
    ) : null;
  return (
    <Section title={TITLE}>
      <Load of={loaded}>{(st) => <Panel path={path} initial={st} changed={changed} />}</Load>
    </Section>
  );
}
