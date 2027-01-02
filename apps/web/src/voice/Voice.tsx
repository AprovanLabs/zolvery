import { type RefObject, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  type GameDetail,
  VOICE_READERS,
  type VoiceReader,
  type VoiceRequest,
} from 'zolvery/platform';
import {
  describeMini,
  hasMiniView,
  type MiniSetup,
  miniSession,
  sharedDrafts,
} from 'zolvery/runtime';
import { type Decider, readDecision, VOICE_LIMITS } from 'zolvery/voice';
import { ApiFailure, api, explain } from '../app/api';
import { drafts } from '../app/drafts';
import type { GameSlot, MatchSlot } from '../app/features';
import { host as around } from '../app/host';
import { fetchRules } from '../app/local';
import { Link } from '../app/router';
import { BarButton, Button, ChoiceRow, Dialog, ModeBar, SwitchRow, Toast } from '../app/ui';
import { SETUP } from '../play/model';
import { Coords } from './Coords';
import { type Moment, seatNames } from './choices';
import { type Control, createControl, type Face } from './control';
import { Marks, pointsAt } from './Highlights';
import { announce, Pill } from './Pill';
import { useRoom } from './room';
import { findRecognizer, handedOver, type Recognizer, speak } from './speech';
import { preferVoice, useOffer, useVoice, voiceOn, voiceState } from './state';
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

let found: Promise<Recognizer | null> | undefined;
/** Undefined while looking, null when this device has none. */
function useRecognizer() {
  const [r, set] = useState<Recognizer | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    found ??= findRecognizer();
    void found.then((x) => {
      // An app slow to say hello may answer later.
      if (!x && around.ear) found = undefined;
      if (live) set(x);
    });
    return () => {
      live = false;
    };
  }, []);
  return r;
}

function Agree({ game, onClose: close }: { game: GameDetail; onClose: () => void }) {
  const v = useVoice();
  const r = useRecognizer();
  const agree = () => {
    v.agree();
    close();
  };
  return (
    <Dialog
      title="Play by voice"
      onClose={close}
      footer={
        <>
          <Button kind="quiet" onClick={close}>
            Not now
          </Button>
          <Button kind="primary" onClick={agree}>
            Turn on
          </Button>
        </>
      }
    >
      <div className="voice-about">
        <p>
          Say the move you want in your own words. Each move plays after a short countdown. Voice
          control stays on for your account until you turn it off.
        </p>
        <ul>
          <li>“Cancel” stops a move and “yes” plays it now.</li>
          <li>“What can I say?” lists some of your moves.</li>
          <li>“Stop listening” pauses the microphone.</li>
        </ul>
        {secret(game) && <Secret />}
        {r === null && (
          <p className="voice-warn">
            {around.ear
              ? "This version of the app can't listen yet. You can type commands or use your keyboard's dictation."
              : "This browser can't recognize speech. You can type commands or use your keyboard's dictation."}
          </p>
        )}
        <p className="muted">
          {r !== null &&
            'Your browser or device turns speech into text, sometimes through its maker’s speech service. Zolvery never receives audio. '}
          To pick your move, the text of each command and the position you see go to{' '}
          {v.reader && VOICE_READERS[v.reader]}. We don't store what you say.{' '}
          <Link className="text-link" to="/privacy">
            Privacy
          </Link>
        </p>
      </div>
    </Dialog>
  );
}

/** One control that turns voice control on or off, asking for consent first. */
function useSwitch(game: GameDetail) {
  const offer = useOffer(game);
  const v = useVoice();
  const [asking, setAsking] = useState(false);
  return {
    shown: !!offer && v.ready,
    on: v.on,
    problem: v.problem,
    turn: (on: boolean) => (on && !v.agreed ? setAsking(true) : v.turn(on)),
    dialog: asking && offer && <Agree game={game} onClose={() => setAsking(false)} />,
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

const decider =
  (game: string, reader: VoiceReader): Decider =>
  async ({ heard, situation, choices }) => {
    const sent = { game, reader, heard, situation, choices } satisfies VoiceRequest;
    const d = readDecision(
      await api('/voice/decide', sent).catch((e) => {
        // The reader changed. Learning the new one turns voice off until the player agrees.
        if (e instanceof ApiFailure && e.status === 409) void voiceOn.load();
        throw e;
      }),
      choices.length,
    );
    if (!d) throw new Error("Voice control couldn't answer. Try again.");
    return d;
  };

const WAITING: Face = { kind: 'idle', note: 'Getting ready' };
const none = () => () => {};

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
  const [text, setText] = useState('');
  const restart = useRef(again);
  restart.current = again;
  const canAgain = !!again;
  // One open microphone serves every match played here.
  const mic = useMemo(() => (r ? handedOver(r) : null), [r]);
  const dock = useRef<HTMLElement>(null);
  const held = useRef(waits);
  held.current = waits;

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
    const c = createControl({
      host,
      game: game.manifest.name,
      look,
      session,
      decide: decider(game.slug, reader),
      recognizer: typed ? null : mic,
      wait: () => voiceState().prefs.wait,
      linger: 450,
      wide: () => Math.min(560, (dock.current?.clientWidth || innerWidth) - 16),
      points: (list, ask) => pointsAt(dock.current?.previousElementSibling, list, ask),
      once: () => voiceState().prefs.once,
      again: canAgain ? () => restart.current?.() : undefined,
      say: speak,
      speaks: () => voiceState().prefs.speak,
      over: (e) =>
        e instanceof ApiFailure && (e.code === 'limit' || [401, 403, 404, 409].includes(e.status)),
      explain,
    });
    set(c);
    // A microphone opened from elsewhere, or out of sight, waits for a tap.
    if (typed || !(voiceState().prefs.once || held.current || document.hidden)) c.start();
    mic?.free();
    const hide = () => document.hidden && !typed && c.pause();
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      if (mic) mic.hand(c.close);
      else c.close();
      session.close();
      set(null);
    };
  }, [host, game, version, reader, r, mic, typed, canAgain]);

  useEffect(() => {
    if (!mic) return;
    const hide = () => document.hidden && mic.free();
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      mic.close();
    };
  }, [mic]);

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
      <div className="sr-only" role="status" aria-live="polite">
        {prefs.speak ? '' : announce(live)}
      </div>
      <Coords control={control} dock={dock} />
      <Marks control={control} dock={dock} />
      <div className="voice-hold">
        {control && host && <Pill face={face} control={control} typed={typed} />}
        {typed && (
          <form
            className="voice-type field"
            onSubmit={(e) => {
              e.preventDefault();
              control?.hear(text);
              setText('');
            }}
          >
            <input
              aria-label="Command"
              placeholder="Type a move"
              autoComplete="off"
              enterKeyHint="send"
              maxLength={VOICE_LIMITS.heard}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <Button type="submit" kind="primary" disabled={!control || !text.trim()}>
              Send
            </Button>
          </form>
        )}
      </div>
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

const WAITS = [
  { value: 1500, label: '1.5 s' },
  { value: 3000, label: '3 s' },
  { value: 0, label: 'Ask me' },
];

/** How voice behaves on this device, shown under its switch during a match. */
function Settings() {
  const { prefs } = useVoice();
  const r = useRecognizer();
  return (
    <>
      <ChoiceRow
        label="Before a move"
        value={prefs.wait}
        options={WAITS}
        onChange={(wait) => preferVoice({ wait })}
      />
      {r && !prefs.type && (
        <SwitchRow
          label="Tap to talk"
          hint="Listen for one command after each tap"
          on={prefs.once}
          onChange={(once) => preferVoice({ once })}
        />
      )}
      {typeof speechSynthesis !== 'undefined' && (
        <SwitchRow
          label="Spoken replies"
          on={prefs.speak}
          onChange={(speak) => preferVoice({ speak })}
        />
      )}
      {r && (
        <SwitchRow
          label="Type commands"
          on={prefs.type}
          onChange={(type) => preferVoice({ type })}
        />
      )}
    </>
  );
}
