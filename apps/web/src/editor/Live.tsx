import { type ReactNode, useEffect, useRef, useState } from 'react';
import { isJudged } from 'zolvery/platform';
import {
  addDays,
  createLocalHost,
  dealOf,
  deriveSeed,
  isDay,
  type Json,
  type LocalHost,
  type LoggedMove,
  type LogLine,
  type Manifest,
  type MatchConfig,
  type MatchSeat,
  playsSideways,
  previewRules,
  type Rules,
} from 'zolvery/runtime';
import { useSession } from '../app/api';
import { useObservation } from '../app/GameFrame';
import { localExecutor } from '../app/local';
import { Sideways } from '../app/orientation';
import { Slot } from '../app/registry';
import { SoundButton } from '../app/SoundButton';
import { BarButton, Button, Notice, Pick } from '../app/ui';
import { GroupForm } from '../play/group';
import {
  type Choices,
  choicesFor,
  countsFor,
  levelName,
  localBlock,
  opponentsFor,
  setupFor,
} from '../play/model';
import { RegroupButton, SettingsForm } from '../play/setup';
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
  /** An entry the maker made in an earlier preview, dealt into this one. */
  dealt?: MatchConfig['dealt'];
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

const Choose = <T extends string | number>(props: Parameters<typeof Pick<T>>[0]) => (
  <Control label={props.label}>
    <Pick {...props} field />
  </Control>
);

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
  const [small, setSmall] = useState(false);
  const mini = small ? build.mini : undefined;
  const turns = playsSideways(manifest) && !mini;
  const sideways = turns && turned;
  const [live, setLive] = useState<{
    host: LocalHost;
    build: Build;
    rules: Rules;
    n: number;
    dealt?: Setup['dealt'];
  } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const kept = useRef<{ key: string; host: LocalHost } | null>(null);
  const starts = useRef(0);
  const log = useRef(onLog);
  log.current = onLog;

  const set = (patch: Partial<Setup>) => setSetup((s) => ({ ...s, ...patch }));
  const restart = () => {
    if (setup.dealt) set({ dealt: undefined });
    setRound((r) => r + 1);
  };
  const a = arrange(manifest, setup);
  const counts = a.daily && manifest.daily?.optional ? [1] : countsFor(manifest, false, true);
  const opponents = a.count > 1 ? opponentsFor(manifest) : [];
  const settings =
    !!manifest.group || !!manifest.squad || Object.keys(manifest.settings).length > 0;
  const blocked =
    manifest.seats.min > 1 && !opponentsFor(manifest).length
      ? localBlock({ manifest, rules: build.rules })
      : null;
  const missing = a.needsContent && !setup.content.trim();
  const idle = !!blocked || missing || !!mini;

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
      const dealt = dealOf(build.manifest)?.deal?.count ? setup.dealt : undefined;
      const host = await createLocalHost(
        rules,
        build.manifest,
        {
          seed: await deriveSeed('zolvery-preview', setup.seed, daily ? setup.day : ''),
          day: setup.day,
          seats,
          settings: choices.settings,
          group: choices.group,
          content,
          daily,
          dealt,
        },
        { history: true, replay, onError: fail, botDelayMs: 500 },
      );
      return { host, rules, dealt };
    })().then(({ host, rules, dealt }) => {
      if (!alive) return host.close();
      made = host;
      kept.current = { key, host };
      setLive({ host, build, rules, dealt, n: ++starts.current });
    }, fail);
    return () => {
      alive = false;
      made?.close();
    };
  }, [build, setup, round, idle]);

  const form = (
    <SettingsForm
      manifest={manifest}
      defs={manifest.settings}
      value={a.choices.settings}
      onChange={(s) => set({ choices: { ...a.choices, settings: s } })}
    />
  );

  return (
    <div className="ed-preview">
      <div className="ed-toolbar">
        {build.mini && (
          <Choose
            label="View"
            value={mini ? 'mini' : 'full'}
            options={[
              { value: 'full', label: 'Full game' },
              { value: 'mini', label: 'Mini mode' },
            ]}
            onChange={async (v) => {
              if (v === 'mini') await renew().catch(() => {});
              setSmall(v === 'mini');
            }}
          />
        )}
        {!mini && (
          <>
            {manifest.daily?.optional && (
              <Choose
                label={simple ? 'Mode' : 'Match'}
                value={a.daily ? 'daily' : 'free'}
                options={[
                  { value: 'daily', label: 'Daily' },
                  { value: 'free', label: simple ? 'Practice' : 'Ordinary' },
                ]}
                onChange={(v) => set({ daily: v === 'daily' })}
              />
            )}
            {counts.length > 1 && (
              <Choose
                label={simple ? 'Players' : 'Seats'}
                value={a.count}
                options={counts.map((n) => ({ value: n, label: String(n) }))}
                onChange={(count) => set({ choices: { ...a.choices, count } })}
              />
            )}
            {(opponents.length > 0 || manifest.hasBot) && (
              <Choose<string>
                label={simple || manifest.group ? 'Play' : 'Players'}
                value={a.watch ? 'watch' : a.count > 1 ? a.choices.opponent : 'you'}
                options={[
                  ...(a.count > 1
                    ? opponents.map((o) => ({
                        value: o,
                        label:
                          o === 'person'
                            ? simple
                              ? 'Pass and play'
                              : 'Same device'
                            : `${levelName(o)} ${simple ? 'computer' : 'bot'}`,
                      }))
                    : [{ value: 'you', label: 'You' }]),
                  ...(manifest.hasBot
                    ? [{ value: 'watch', label: simple ? 'Watch the computer' : 'Watch bots' }]
                    : []),
                ]}
                onChange={(v) => {
                  if (v === 'watch') set({ watch: true });
                  else if (v === 'you') set({ watch: false });
                  else
                    set({
                      watch: false,
                      choices: { ...a.choices, opponent: v as Choices['opponent'] },
                    });
                }}
              />
            )}
            {turns && (
              <Choose
                label="Phone"
                value={turned ? 'sideways' : 'upright'}
                options={[
                  { value: 'upright', label: 'Upright' },
                  { value: 'sideways', label: 'Sideways' },
                ]}
                onChange={(v) => setTurned(v === 'sideways')}
              />
            )}
            {settings && simple && (
              <Button kind="quiet" aria-expanded={more} onClick={() => setMore(!more)}>
                Settings
              </Button>
            )}
            {live && !idle && !a.watch && !failed && (
              <RegroupButton manifest={live.build.manifest} host={live.host} />
            )}
            {simple ? (
              <span className="ed-push">
                <SoundButton />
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
            {!simple && <SoundButton />}
          </>
        )}
      </div>
      {!mini && ((more && settings) || a.needsContent) && (
        <div className="ed-settings">
          {more &&
            (manifest.group && a.choices.group ? (
              <div className="options">
                <GroupForm
                  limits={manifest.group}
                  value={a.choices.group}
                  onChange={(group) => set({ choices: { ...a.choices, group } })}
                >
                  {form}
                </GroupForm>
              </div>
            ) : (
              form
            ))}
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
        {mini ? (
          <Slot name="preview.mini" props={{ path: mini, name: manifest.name }} />
        ) : blocked ? (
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
              extra={
                live?.build.manifest.boards.some(isJudged) ? (
                  <Slot
                    key={live.n}
                    name="preview.result"
                    props={{
                      manifest: live.build.manifest,
                      host: live.host,
                      rules: live.rules,
                      dealt: live.dealt,
                      play: (entry) => {
                        set({ dealt: [entry] });
                        setRound((r) => r + 1);
                      },
                    }}
                  />
                ) : undefined
              }
              onLog={onLog}
            />
          </Sideways>
        )}
      </div>
      {live && !idle && !simple && <Steps host={live.host} restart={restart} />}
    </div>
  );
}
