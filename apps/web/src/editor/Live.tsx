import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  addDays,
  createLocalHost,
  deriveSeed,
  isDay,
  type Json,
  type LocalHost,
  type LoggedMove,
  type LogLine,
  type Manifest,
  type MatchSeat,
  playsSideways,
  previewRules,
} from 'zolvery/runtime';
import { useSession } from '../app/api';
import { useObservation } from '../app/GameFrame';
import { localExecutor } from '../app/local';
import { Sideways } from '../app/orientation';
import { BarButton, Button, Notice } from '../app/ui';
import {
  type Choices,
  choicesFor,
  countsFor,
  levelName,
  localBlock,
  opponentsFor,
  setupFor,
} from '../play/model';
import { SettingsForm } from '../play/setup';
import { Stage } from '../play/stage';
import type { Build } from './draft';

interface Setup {
  choices: Partial<Choices>;
  /** Bots take every seat. */
  watch: boolean;
  seed: string;
  day: string;
  daily: boolean;
  content: string;
}

const randomSeed = () => Math.random().toString(36).slice(2, 7);

function arrange(m: Manifest, s: Setup) {
  const daily = !!m.daily && (!m.daily.optional || s.daily);
  const choices = choicesFor(m, s.choices, false, true);
  const count = daily && m.daily?.optional ? 1 : choices.count;
  const watch = s.watch && m.hasBot;
  const strength = choices.opponent === 'person' ? 'medium' : choices.opponent;
  const seats: MatchSeat[] = watch
    ? Array.from({ length: count }, (_, i) => ({
        name: count > 1 ? `Bot ${i + 1}` : 'Bot',
        bot: strength,
      }))
    : setupFor({ ...choices, count }).seats;
  return { daily, choices, count, watch, seats, needsContent: daily && !m.daily!.generated };
}

function Control({ label, children }: { label: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: children is the control
    <label className="ed-control">
      <span>{label}</span>
      {children}
    </label>
  );
}

/** A text input that commits on Enter or blur. */
function Later({ value, set }: { value: string; set: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => draft !== value && set(draft);
  return (
    <input
      size={6}
      value={draft}
      maxLength={40}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  );
}

export function Steps({ host, restart }: { host: LocalHost; restart?: () => void }) {
  useObservation(host);
  const h = host.history!;
  const waiting = h.paused && host.match.turn.some((s) => host.match.seats[s].bot);
  return (
    <div className="ed-steps">
      <BarButton
        icon="prev"
        label="Step back"
        compact
        disabled={!h.at}
        onClick={() => h.seek(h.at - 1)}
      />
      <input
        type="range"
        aria-label="Move"
        min={0}
        max={h.length}
        value={h.at}
        disabled={!h.length}
        onChange={(e) => h.seek(Number(e.target.value))}
      />
      <BarButton
        icon="next"
        label="Step forward"
        compact
        disabled={h.at === h.length}
        onClick={() => h.seek(h.at + 1)}
      />
      <span className="ed-count">
        Move {h.at} of {h.length}
      </span>
      {waiting && (
        <Button kind="quiet" onClick={() => h.resume()}>
          Resume bots
        </Button>
      )}
      {restart && <BarButton icon="restart" label="Restart" onClick={restart} />}
    </div>
  );
}

export function Preview({
  build,
  stale,
  renew,
  onLog,
  simple,
}: {
  build: Build;
  stale: boolean;
  /** Makes sure the server still has the frame. */
  renew: () => Promise<void>;
  onLog: (lines: LogLine[]) => void;
  /** Leaves out the controls only a developer needs. */
  simple?: boolean;
}) {
  const { day } = useSession();
  const { manifest } = build;
  const [setup, setSetup] = useState<Setup>(() => ({
    choices: {},
    watch: false,
    seed: randomSeed(),
    day,
    daily: true,
    content: '',
  }));
  const [round, setRound] = useState(0);
  const [more, setMore] = useState(false);
  const [turned, setTurned] = useState(false);
  const turns = playsSideways(manifest);
  const sideways = turns && turned;
  const [live, setLive] = useState<{ host: LocalHost; build: Build } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const kept = useRef<{ key: string; host: LocalHost } | null>(null);
  const log = useRef(onLog);
  log.current = onLog;

  const set = (patch: Partial<Setup>) => setSetup((s) => ({ ...s, ...patch }));
  const restart = () => setRound((r) => r + 1);
  const a = arrange(manifest, setup);
  const counts = a.daily && manifest.daily?.optional ? [1] : countsFor(manifest, false, true);
  const opponents = a.count > 1 ? opponentsFor(manifest) : [];
  const settings = Object.keys(manifest.settings).length > 0;
  const blocked =
    manifest.seats.min > 1 && !opponentsFor(manifest).length
      ? localBlock({ manifest, rules: build.rules })
      : null;
  const missing = a.needsContent && !setup.content.trim();
  const idle = !!blocked || missing;

  useEffect(() => {
    let alive = true;
    let made: LocalHost | undefined;
    setFailed(null);
    if (idle) return;
    const key = JSON.stringify([setup, round]);
    // After an edit, replay the same moves so the preview stays where it was.
    const replay: LoggedMove[] =
      kept.current?.key === key ? kept.current.host.log.slice(0, 200) : [];
    const fail = (e: Error) => {
      if (!alive) return;
      setFailed(e.message);
      log.current([{ level: 'error', text: e.message, from: 'rules' }]);
    };
    (async () => {
      await renew();
      const { seats, choices, daily, needsContent } = arrange(build.manifest, setup);
      let content: Json | undefined;
      if (needsContent) {
        try {
          content = JSON.parse(setup.content);
        } catch {
          throw new Error('The sample content is not valid JSON');
        }
      }
      const rules = previewRules(localExecutor(), build.rules, (l) => alive && log.current(l));
      return createLocalHost(
        rules,
        build.manifest,
        {
          seed: await deriveSeed('zolvery-preview', setup.seed, daily ? setup.day : ''),
          day: setup.day,
          seats,
          settings: choices.settings,
          content,
          daily,
        },
        { history: true, replay, onError: fail, botDelayMs: 500 },
      );
    })().then((host) => {
      if (!alive) return host.close();
      made = host;
      kept.current = { key, host };
      setLive({ host, build });
    }, fail);
    return () => {
      alive = false;
      made?.close();
    };
  }, [build, setup, round, idle]);

  return (
    <div className="ed-preview">
      <div className="ed-toolbar">
        {manifest.daily?.optional && (
          <Control label={simple ? 'Mode' : 'Match'}>
            <select
              value={a.daily ? 'daily' : 'free'}
              onChange={(e) => set({ daily: e.target.value === 'daily' })}
            >
              <option value="daily">Daily</option>
              <option value="free">{simple ? 'Practice' : 'Ordinary'}</option>
            </select>
          </Control>
        )}
        {counts.length > 1 && (
          <Control label={simple ? 'Players' : 'Seats'}>
            <select
              value={a.count}
              onChange={(e) => set({ choices: { ...a.choices, count: Number(e.target.value) } })}
            >
              {counts.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </Control>
        )}
        {(opponents.length > 0 || manifest.hasBot) && (
          <Control label={simple ? 'Play' : 'Players'}>
            <select
              value={a.watch ? 'watch' : a.count > 1 ? a.choices.opponent : 'you'}
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'watch') set({ watch: true });
                else if (v === 'you') set({ watch: false });
                else
                  set({
                    watch: false,
                    choices: { ...a.choices, opponent: v as Choices['opponent'] },
                  });
              }}
            >
              {a.count > 1 ? (
                opponents.map((o) => (
                  <option key={o} value={o}>
                    {o === 'person'
                      ? simple
                        ? 'Pass and play'
                        : 'Same device'
                      : `${levelName(o)} ${simple ? 'computer' : 'bot'}`}
                  </option>
                ))
              ) : (
                <option value="you">You</option>
              )}
              {manifest.hasBot && (
                <option value="watch">{simple ? 'Watch the computer' : 'Watch bots'}</option>
              )}
            </select>
          </Control>
        )}
        {turns && (
          <Control label="Phone">
            <select
              value={turned ? 'sideways' : 'upright'}
              onChange={(e) => setTurned(e.target.value === 'sideways')}
            >
              <option value="upright">Upright</option>
              <option value="sideways">Sideways</option>
            </select>
          </Control>
        )}
        {settings && simple && (
          <Button kind="quiet" aria-expanded={more} onClick={() => setMore(!more)}>
            Settings
          </Button>
        )}
        {simple ? (
          <span className="ed-push">
            {a.daily ? (
              <BarButton
                icon="shuffle"
                label="Another day"
                onClick={() => set({ day: addDays(setup.day, 1) })}
              />
            ) : (
              <BarButton
                icon="restart"
                label="Restart"
                onClick={() => set({ seed: randomSeed() })}
              />
            )}
          </span>
        ) : (
          <>
            <span className="ed-seed">
              <Control label="Seed">
                <Later value={setup.seed} set={(seed) => set({ seed })} />
              </Control>
              <BarButton
                icon="shuffle"
                label="New seed"
                compact
                onClick={() => set({ seed: randomSeed() })}
              />
            </span>
            <Control label="Day">
              <input
                type="date"
                value={setup.day}
                onChange={(e) => isDay(e.target.value) && set({ day: e.target.value })}
              />
            </Control>
          </>
        )}
        {settings && !simple && (
          <Button kind="quiet" aria-expanded={more} onClick={() => setMore(!more)}>
            Settings
          </Button>
        )}
      </div>
      {((more && settings) || a.needsContent) && (
        <div className="ed-settings">
          {more && (
            <SettingsForm
              defs={manifest.settings}
              value={a.choices.settings}
              onChange={(s) => set({ choices: { ...a.choices, settings: s } })}
            />
          )}
          {a.needsContent && (
            <label className="ed-content">
              <span>Sample daily content (JSON)</span>
              <textarea
                rows={3}
                defaultValue={setup.content}
                onBlur={(e) => e.target.value !== setup.content && set({ content: e.target.value })}
              />
            </label>
          )}
        </div>
      )}
      <div
        className="ed-stage"
        data-room
        data-stale={stale || undefined}
        data-sideways={sideways || undefined}
      >
        {stale && <p className="ed-stale">Showing the last version that built</p>}
        {blocked ? (
          <Notice title={blocked.title}>
            {simple
              ? 'Ask for computer players to preview this game here.'
              : 'Add a bot to preview this game here.'}
          </Notice>
        ) : missing ? (
          <Notice title="Add sample content">
            Enter one day's content above to preview this game.
          </Notice>
        ) : (
          <Sideways value={sideways}>
            <Stage
              src={live?.build.frame ?? build.frame}
              title={live?.build.manifest.name ?? manifest.name}
              teams={(live?.build.manifest ?? manifest).teams}
              host={live?.host ?? null}
              failed={failed}
              onFail={(text) => {
                setFailed(text);
                log.current([{ level: 'error', text, from: 'view' }]);
              }}
              onRestart={restart}
              onLog={onLog}
            />
          </Sideways>
        )}
      </div>
      {live && !idle && !simple && <Steps host={live.host} restart={restart} />}
    </div>
  );
}
