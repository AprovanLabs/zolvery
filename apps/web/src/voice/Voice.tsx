import { type RefObject, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  type GameDetail,
  VOICE_READERS,
  type VoiceRequest,
  type VoiceSetup,
} from 'zolvery/platform';
import {
  describeMini,
  hasMiniView,
  type MiniSetup,
  miniSession,
  sharedDrafts,
} from 'zolvery/runtime';
import { type Decider, readDecision, VOICE_LIMITS } from 'zolvery/voice';
import { ApiFailure, api, explain, useSession } from '../app/api';
import { drafts } from '../app/drafts';
import type { MatchSlot } from '../app/features';
import { host as around } from '../app/host';
import { fetchRules } from '../app/local';
import { Link } from '../app/router';
import { BarButton, Button, ChoiceRow, Dialog, Section, SwitchRow } from '../app/ui';
import { Coords } from './Coords';
import { type Moment, seatNames } from './choices';
import { type Control, createControl, type Face } from './control';
import { Marks, pointsAt } from './Highlights';
import { announce, Pill } from './Pill';
import { useRoom } from './room';
import { findRecognizer, type Recognizer, speak } from './speech';
import { preferVoice, setVoice, useOffer, useVoice, voiceState } from './state';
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

function Agree({ game, offer }: { game: GameDetail; offer: VoiceSetup }) {
  const me = useSession().actor.id!;
  const r = useRecognizer();
  const close = () => setVoice({ asking: false });
  return (
    <Dialog
      title="Play by voice"
      onClose={close}
      footer={
        <>
          <Button kind="quiet" onClick={close}>
            Not now
          </Button>
          <Button kind="primary" onClick={() => setVoice({ agreed: me, asking: false, on: true })}>
            Turn on
          </Button>
        </>
      }
    >
      <div className="voice-about">
        <p>Say the move you want in your own words. Each move plays after a short countdown.</p>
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
          {VOICE_READERS[offer.reader]}. We don't store what you say.{' '}
          <Link className="text-link" to="/privacy">
            Privacy
          </Link>
        </p>
      </div>
    </Dialog>
  );
}

export function Toggle({ game }: MatchSlot) {
  const offer = useOffer(game);
  const v = useVoice();
  const me = useSession().actor.id;
  useEffect(() => () => setVoice({ asking: false }), []);
  if (!offer) return null;
  return (
    <>
      <BarButton
        compact
        icon="mic"
        label="Voice control"
        aria-pressed={v.on}
        onClick={() => (v.agreed === me ? setVoice({ on: !v.on }) : setVoice({ asking: true }))}
      />
      {v.asking && <Agree game={game} offer={offer} />}
    </>
  );
}

const decider =
  (game: string): Decider =>
  async ({ heard, situation, choices }) => {
    const d = readDecision(
      await api('/voice/decide', { game, heard, situation, choices } satisfies VoiceRequest),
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

function Live({ game, host, version, again }: MatchSlot) {
  const { prefs } = useVoice();
  const r = useRecognizer();
  const typed = r === null || prefs.type;
  const [control, set] = useState<Control | null>(null);
  const [text, setText] = useState('');
  const restart = useRef(again);
  restart.current = again;
  const canAgain = !!again;
  const dock = useRef<HTMLElement>(null);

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
      decide: decider(game.slug),
      recognizer: typed ? null : r,
      wait: () => voiceState().prefs.wait,
      linger: 450,
      wide: () => Math.min(560, (dock.current?.clientWidth || innerWidth) - 16),
      points: (list, ask) => pointsAt(dock.current?.previousElementSibling, list, ask),
      once: () => voiceState().prefs.once,
      again: canAgain ? () => restart.current?.() : undefined,
      say: prefs.speak ? speak : undefined,
      over: (e) =>
        e instanceof ApiFailure && (e.code === 'limit' || [401, 403, 404].includes(e.status)),
      explain,
    });
    set(c);
    if (!voiceState().prefs.once || typed) c.start();
    const hide = () => document.hidden && !typed && c.pause();
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      c.close();
      session.close();
      set(null);
    };
  }, [host, game, version, r, typed, prefs.speak, canAgain]);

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
  const { on } = useVoice();
  return offer && on ? <Live {...props} /> : null;
}

const WAITS = [
  { value: 1500, label: '1.5 s' },
  { value: 3000, label: '3 s' },
  { value: 0, label: 'Ask me' },
];

export function Settings({ game }: MatchSlot) {
  const offer = useOffer(game);
  const { on, prefs } = useVoice();
  const r = useRecognizer();
  if (!offer || !on) return null;
  return (
    <Section title="Voice control" aside="For every game">
      {secret(game) && <Secret />}
      <div className="options">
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
      </div>
    </Section>
  );
}
