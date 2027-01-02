import { type RefObject, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { GameDetail, VoiceReader } from 'zolvery/platform';
import {
  describeMini,
  hasMiniView,
  type MiniSetup,
  miniSession,
  sharedDrafts,
} from 'zolvery/runtime';
import { drafts } from '../app/drafts';
import { useGate } from '../app/entitlements';
import type { GameSlot, MatchSlot } from '../app/features';
import { fetchRules } from '../app/local';
import { Slot } from '../app/registry';
import { BarButton, ModeBar, Toast } from '../app/ui';
import { SETUP } from '../play/model';
import { Coords } from './Coords';
import { type Moment, seatNames } from './choices';
import { Consent, Docked, decider, none, Settings, useRecognizer, usual, WAITING } from './common';
import { type Control, createControl } from './control';
import { Marks, pointsAt } from './Highlights';
import { carries, carry, matchHas, matchMic, sharedMic, useShared } from './navigate/handoff';
import { useRoom } from './room';
import { handedOver } from './speech';
import { useOffer, useVoice, voiceOn, voiceState } from './state';
import './voice.css';

/** Games where saying a move aloud can give away a secret. */
const secret = (g: GameDetail) =>
  g.manifest.seats.max > 1 &&
  !!g.meta?.tags?.some((t) => t === 'social-deduction' || t === 'bluffing');

const Secret = () => (
  <p className="voice-warn">
    This game has secrets. Saying your move out loud can give it away to anyone nearby.
  </p>
);

function Agree({ game, onClose: close }: { game: GameDetail; onClose: () => void }) {
  const v = useVoice();
  return (
    <Consent
      title="Play by voice"
      reader={v.reader}
      sends="To pick your move, the text of each command and the position you see go to"
      onAgree={v.agree}
      onClose={close}
    >
      <p>
        Say the move you want in your own words. Each move plays after a short countdown. Voice
        control stays on for your account until you turn it off.
      </p>
      <ul>
        <li>“Cancel” stops a move and “yes” plays it now.</li>
        <li>“What can I say?” lists some of your moves.</li>
        <li>“Stop listening” pauses the microphone.</li>
        <li>Press and hold the bar under the game to turn voice off.</li>
      </ul>
      {secret(game) && <Secret />}
    </Consent>
  );
}

/** One control that turns voice control on or off, asking for consent first. */
function useSwitch(game: GameDetail) {
  const offer = useOffer(game);
  const v = useVoice();
  const [asking, setAsking] = useState(false);
  const gate = useGate('voice.play');
  return {
    shown: !!offer && v.ready,
    on: v.on && !gate.locked,
    problem: v.problem,
    turn: (on: boolean) =>
      gate.locked ? on && gate.ask() : on && !v.agreed ? setAsking(true) : v.turn(on),
    dialog: gate.locked
      ? gate.offer && <Slot name="upgrade" props={gate.offer} />
      : asking && offer && <Agree game={game} onClose={() => setAsking(false)} />,
  };
}

/** Says when a change couldn't be saved. */
const Unsaved = ({ problem }: { problem: string | null }) =>
  problem && (
    <Toast alert lasts={6000} onClose={voiceOn.dismiss}>
      {problem}
    </Toast>
  );

export function Toggle({ game }: MatchSlot) {
  const v = useSwitch(game);
  if (!v.shown) return null;
  return (
    <>
      <BarButton
        icon="mic"
        label="Voice control"
        data-replay="hide"
        aria-pressed={v.on}
        onClick={() => v.turn(!v.on)}
      />
      {v.dialog}
    </>
  );
}

/** The same choice as a bar of two modes, before a game and among its preferences. */
export function Preference({ game, mode }: GameSlot) {
  const v = useSwitch(game);
  if (!v.shown) return null;
  return (
    <>
      <ModeBar<'touch' | 'voice'>
        label="Voice control"
        replay="block"
        value={v.on ? 'voice' : 'touch'}
        modes={[
          { id: 'touch', label: 'Touch', icon: 'touch', hint: 'Tap to move' },
          {
            id: 'voice',
            label: 'Voice',
            icon: 'mic',
            hint: v.on && secret(game) ? 'Others may hear' : 'Say your moves',
            strong: true,
          },
        ]}
        onChange={(m) => v.turn(m === 'voice')}
      />
      {mode !== SETUP && v.on && <Settings />}
      {v.dialog}
      {mode === SETUP && <Unsaved problem={v.problem} />}
    </>
  );
}

/** Narrowest window with room beside a game. */
const WIDE = 1000;

/**
 * Whether the dock belongs beside the game, because the game can't shrink
 * enough to leave room under it. Once beside, it stays until the window resizes.
 */
function useBeside(dock: RefObject<HTMLElement | null>) {
  const [beside, set] = useState(false);
  useEffect(() => {
    const el = dock.current;
    const stage = el?.previousElementSibling;
    if (!el || !stage) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let size = `${innerWidth}x${innerHeight}`;
    const check = () => {
      clearTimeout(timer);
      // Games that fill the screen take a moment to make room.
      timer = setTimeout(() => {
        const frame = stage.querySelector<HTMLElement>('.game-frame[data-ready]');
        if (!frame || innerWidth < WIDE || el.hasAttribute('data-beside')) return;
        const main = el.parentElement!;
        const s = getComputedStyle(main);
        const top = main.getBoundingClientRect().top + scrollY + Number.parseFloat(s.paddingTop);
        const kept = Number(el.getAttribute('data-room-keep')) || el.offsetHeight;
        if (top + frame.offsetHeight + kept > innerHeight) set(true);
      }, 400);
    };
    const resized = () => {
      const now = `${innerWidth}x${innerHeight}`;
      if (now === size) return;
      size = now;
      set(false);
      check();
    };
    const watch = new ResizeObserver(check);
    const look = () => {
      watch.disconnect();
      watch.observe(stage);
      watch.observe(el);
      for (const f of stage.querySelectorAll('.game-frame')) watch.observe(f);
    };
    look();
    const changes = new MutationObserver(look);
    changes.observe(stage, { childList: true });
    addEventListener('resize', resized);
    return () => {
      clearTimeout(timer);
      changes.disconnect();
      watch.disconnect();
      removeEventListener('resize', resized);
    };
  }, [dock]);
  return beside;
}

function Live({
  game,
  host,
  version,
  again,
  waits,
  reader,
}: MatchSlot & { waits: boolean; reader: VoiceReader }) {
  const { prefs } = useVoice();
  const r = useRecognizer();
  const typed = r === null || prefs.type;
  const [control, set] = useState<Control | null>(null);
  const restart = useRef(again);
  restart.current = again;
  const canAgain = !!again;
  // One open microphone serves every match played here.
  const shared = useShared().beside;
  const mic = useMemo(() => (r ? (shared ? sharedMic(r) : handedOver(r)) : null), [r, shared]);
  const dock = useRef<HTMLElement>(null);
  const held = useRef(waits);
  held.current = waits;
  /** Whether listening carries on after the pill's menu turns voice control off. */
  const handed = useRef<boolean | null>(null);

  useEffect(() => {
    if (!host || r === undefined) return;
    const url =
      version === game.version ? game.rules : `/g/${encodeURIComponent(version)}/rules.js`;
    const rules = fetchRules(url);
    rules.catch(() => {});
    let setup: MiniSetup | undefined;
    const session = miniSession(host, sharedDrafts(host, drafts));
    const look = async (): Promise<Moment | null> => {
      const seen = host.get();
      const loaded = await rules;
      if (!hasMiniView(loaded)) return null;
      const got = await session.look(loaded, game.manifest, seen, { setup: !setup });
      setup ??= got.setup;
      const accent = setup?.accent;
      const names = seen.seats.map((s) => s.name);
      return {
        frame: got.frame,
        seen: describeMini(got.frame, { names, accent }),
        told: describeMini(got.frame, { names: seatNames(names.length), accent, people: true }),
      };
    };
    if (shared) matchHas(true);
    const c = createControl({
      host,
      game: game.manifest.name,
      look,
      session,
      decide: decider(game.slug, reader),
      recognizer: typed ? null : shared && mic ? matchMic(mic) : mic,
      ...usual(),
      wide: () => Math.min(560, (dock.current?.clientWidth || innerWidth) - 16),
      points: (list, ask) => pointsAt(dock.current?.previousElementSibling, list, ask),
      again: canAgain ? () => restart.current?.() : undefined,
      outside: shared?.read,
    });
    set(c);
    // A microphone opened from elsewhere, or out of sight, waits for a tap.
    const ready = !(voiceState().prefs.once || held.current || document.hidden);
    if (typed || (shared && !document.hidden ? carries(ready) : ready)) c.start();
    mic?.free();
    const hide = () => document.hidden && !typed && c.pause();
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      if (shared && mic) carry(handed.current ?? c.listening());
      handed.current = null;
      if (mic) mic.hand(c.close);
      else c.close();
      session.close();
      set(null);
    };
  }, [host, game, version, reader, r, mic, typed, canAgain, shared]);

  // Kept through restarts, so voice navigation doesn't step in between matches.
  useEffect(() => {
    if (!shared) return;
    return () => matchHas(false);
  }, [shared]);

  useEffect(() => {
    if (!mic || shared) return;
    const hide = () => document.hidden && mic.free();
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      mic.close();
    };
  }, [mic, shared]);

  const beside = useBeside(dock);
  const face = useSyncExternalStore(control?.subscribe ?? none, () => control?.get() ?? WAITING);
  const live = control && host ? face : WAITING;
  useRoom(dock, !beside, live);

  return (
    <section
      ref={dock}
      className="voice-dock"
      aria-label="Voice control"
      data-typed={typed || undefined}
      data-beside={beside || undefined}
    >
      <Docked
        control={host ? control : null}
        face={live}
        typed={typed}
        both={
          shared
            ? (resume) => {
                handed.current = resume;
              }
            : undefined
        }
      >
        <Coords control={control} dock={dock} />
        <Marks control={control} dock={dock} over={shared?.over} />
      </Docked>
    </section>
  );
}

export function Dock(props: MatchSlot) {
  const offer = useOffer(props.game);
  const { on, reader, ready, arrived, problem } = useVoice();
  // Whether this match was already open with voice off.
  const [was, setWas] = useState({ on, waits: false });
  const [seenOff, setSeenOff] = useState(false);
  if (ready && !on && !seenOff) setSeenOff(true);
  if (was.on !== on) setWas({ on, waits: on && arrived && seenOff });
  return (
    <>
      {offer && on && reader && <Live {...props} waits={was.waits} reader={reader} />}
      <Unsaved problem={problem} />
    </>
  );
}
