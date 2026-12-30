import { useEffect, useId, useState } from 'react';
import type { GameDetail } from 'zolvery/platform';
import {
  createLocalHost,
  type MatchHost,
  type MatchSeat,
  newSeed,
  type Observation,
  playsLocally,
  type Rules,
  resolveSettings,
  type Setting,
  type Settings,
  type SettingValue,
  type Strength,
} from 'zolvery/runtime';
import { useApi, useLoad, useSession } from '../app/api';
import { defineFeature } from '../app/features';
import { GameFrame, useObservation } from '../app/GameFrame';
import { fetchRules } from '../app/local';
import { Slot, sources } from '../app/registry';
import type { Params } from '../app/router';
import { type Opened, Unavailable } from '../app/sources';
import { Button, Load, Notice, Page, Section } from '../app/ui';
import './play.css';

type Opponent = Strength | 'person';
const OPPONENTS: [Opponent, string][] = [
  ['easy', 'Easy bot'],
  ['medium', 'Medium bot'],
  ['hard', 'Hard bot'],
  ['person', 'Someone here'],
];

function seatsFor(game: GameDetail, opponent: Opponent): MatchSeat[] {
  const { seats, hasBot, shared } = game.manifest;
  const n = hasBot || shared ? Math.max(seats.min, Math.min(2, seats.max)) : seats.min;
  return Array.from({ length: n }, (_, i) => {
    if (opponent === 'person') return { name: n === 1 ? 'You' : `Player ${i + 1}`, bot: null };
    return i === 0
      ? { name: 'You', bot: null }
      : { name: n > 2 ? `Bot ${i}` : 'Bot', bot: opponent };
  });
}

function verdict({ result, seats }: Observation): string {
  if (!result) return '';
  if (result.label) return result.label;
  if (seats.length === 1) return result.winners.length ? 'You did it' : 'Game over';
  if (result.winners.length !== 1) return "It's a draw";
  const w = seats[result.winners[0]];
  return w.name === 'You' ? 'You won' : `${w.name} won`;
}

function Status({ host, restart }: { host: MatchHost; restart: (() => void) | null }) {
  const seen = useObservation(host);
  if (!seen.result) return <div className="play-status" />;
  return (
    <div className="play-status" role="status">
      <strong>{verdict(seen)}</strong>
      {restart && (
        <Button kind="primary" onClick={restart}>
          Play again
        </Button>
      )}
    </div>
  );
}

function SettingInput({
  def,
  value,
  set,
}: {
  def: Setting;
  value: SettingValue;
  set: (v: SettingValue) => void;
}) {
  const id = useId();
  return (
    <label className="field" htmlFor={id}>
      <span>{def.label}</span>
      {def.type === 'choice' && (
        <select id={id} value={String(value)} onChange={(e) => set(e.target.value)}>
          {def.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
      {def.type === 'number' && (
        <input
          id={id}
          type="number"
          min={def.min}
          max={def.max}
          value={Number(value)}
          onChange={(e) => set(Math.min(def.max, Math.max(def.min, Number(e.target.value))))}
        />
      )}
      {def.type === 'toggle' && (
        <input
          id={id}
          type="checkbox"
          checked={Boolean(value)}
          onChange={(e) => set(e.target.checked)}
        />
      )}
    </label>
  );
}

function Table({ game, rules }: { game: GameDetail; rules: Rules | null }) {
  const { day, actor } = useSession();
  const { manifest } = game;
  const offered = sources.filter((s) => s.offers(game, actor));
  const [mode, setMode] = useState<string>();
  const source =
    mode === 'local' && rules ? undefined : (offered.find((s) => s.id === mode) ?? offered[0]);
  const opponents = OPPONENTS.filter(([o]) =>
    o === 'person' ? manifest.shared && !source : manifest.hasBot,
  );
  const [chosen, setOpponent] = useState<Opponent>(manifest.hasBot ? 'medium' : 'person');
  const opponent = source && chosen === 'person' && manifest.hasBot ? 'medium' : chosen;
  const [opened, setOpened] = useState<Opened | null>(null);
  const [closed, setClosed] = useState<Unavailable | null>(null);
  const [settings, setSettings] = useState<Settings>(() => resolveSettings(manifest.settings));
  const [round, setRound] = useState(0);
  const host = opened?.host ?? null;
  const [failed, setFailed] = useState<string | null>(null);
  const [open, setOpen] = useState(() => matchMedia('(min-width: 900px)').matches);
  const restart = () => setRound((r) => r + 1);
  const again = opened?.again === false ? null : restart;

  useEffect(() => {
    let made: MatchHost | undefined;
    let live = true;
    const fail = (e: Error) => live && setFailed(e.message);
    setFailed(null);
    setClosed(null);
    setOpened(null);
    const seats = seatsFor(game, opponent);
    let next: Promise<Opened>;
    if (source) next = source.open(game, { seats, settings, fresh: round > 0, onError: fail });
    else if (rules)
      next = createLocalHost(
        rules,
        manifest,
        { seed: newSeed(), day, settings, seats },
        { onError: fail },
      ).then((host) => ({ host }));
    else next = Promise.reject(new Unavailable('Sign in to play', 'This game is played online.'));
    next.then(
      (o) => {
        if (!live) return o.host.close();
        made = o.host;
        setOpened(o);
      },
      (e) => (live && e instanceof Unavailable ? setClosed(e) : fail(e)),
    );
    return () => {
      live = false;
      made?.close();
    };
  }, [rules, game, source, opponent, settings, round]);

  return (
    <Page
      title={manifest.name}
      icon={game.icon}
      back={{ to: '/', label: 'Games' }}
      actions={
        <>
          {again && (
            <Button kind="quiet" onClick={again}>
              Restart
            </Button>
          )}
          <Button kind="quiet" aria-expanded={open} onClick={() => setOpen(!open)}>
            Details
          </Button>
        </>
      }
    >
      <div className="play" data-open={open || undefined}>
        <main className="play-main">
          {closed ? (
            <Notice title={closed.title}>{closed.message}</Notice>
          ) : failed ? (
            <Notice
              title="This game stopped"
              action={<Button onClick={restart}>Start over</Button>}
            >
              {failed}
            </Notice>
          ) : (
            host && (
              <>
                <GameFrame
                  src={opened?.frame ?? game.frame}
                  title={manifest.name}
                  host={host}
                  onFail={setFailed}
                />
                <Status host={host} restart={again} />
              </>
            )
          )}
        </main>
        {open && (
          <aside className="play-panel">
            <Slot name="game.panel" props={{ game, host }} />
            <Section title="This table">
              {offered.length > 0 && (rules || offered.length > 1) && (
                <label className="field">
                  <span>Mode</span>
                  <select
                    value={source?.id ?? 'local'}
                    onChange={(e) => {
                      setRound(0);
                      setMode(e.target.value);
                    }}
                  >
                    {offered.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                    {rules && <option value="local">Practice</option>}
                  </select>
                </label>
              )}
              {manifest.seats.max > 1 && opponents.length > 1 && (
                <label className="field">
                  <span>Opponent</span>
                  <select
                    value={opponent}
                    onChange={(e) => setOpponent(e.target.value as Opponent)}
                  >
                    {opponents.map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {Object.entries(manifest.settings).map(([id, def]) => (
                <SettingInput
                  key={id}
                  def={def}
                  value={settings[id]}
                  set={(v) => setSettings({ ...settings, [id]: v })}
                />
              ))}
            </Section>
            <Section title="About">
              <div className="kv">
                <span>Made by</span>
                <b>{game.author}</b>
              </div>
            </Section>
            {game.guide && (
              <Section title="Rules">
                <details className="guide">
                  <summary>{manifest.description || 'How to play'}</summary>
                  {game.guide
                    .split(/\n\s*\n/)
                    .filter((p) => !p.startsWith('#'))
                    .map((p, i) => (
                      <p key={i}>{p.replace(/\*\*/g, '')}</p>
                    ))}
                </details>
              </Section>
            )}
          </aside>
        )}
      </div>
    </Page>
  );
}

function Loaded({ game }: { game: GameDetail }) {
  return playsLocally(game.manifest) ? (
    <WithRules game={game} />
  ) : (
    <Table game={game} rules={null} />
  );
}

function WithRules({ game }: { game: GameDetail }) {
  const rules = useLoad(game.rules, () => fetchRules(game.rules));
  if (rules.status === 'ready') return <Table game={game} rules={rules.data} />;
  return (
    <Page title={game.manifest.name} icon={game.icon} back={{ to: '/', label: 'Games' }}>
      <Load of={rules}>{() => null}</Load>
    </Page>
  );
}

function Play({ params }: { params: Params }) {
  const game = useApi<GameDetail>(`/games/${encodeURIComponent(params.slug)}`);
  if (game.status === 'ready') return <Loaded game={game.data} />;
  return (
    <Page back={{ to: '/', label: 'Games' }}>
      <Load of={game}>{() => null}</Load>
    </Page>
  );
}

export default defineFeature({ routes: [{ path: '/play/:slug', component: Play }] });
