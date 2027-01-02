// What voice control in a match and voice navigation around the app share.
import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import {
  type Entitlement,
  VOICE_READERS,
  type VoiceReader,
  type VoiceRequest,
} from 'zolvery/platform';
import { type Decider, readDecision, VOICE_LIMITS } from 'zolvery/voice';
import { ApiFailure, api, explain, useSession } from '../app/api';
import { entitlements, noteUsage, offersUpgrade } from '../app/entitlements';
import { host as around } from '../app/host';
import { Slot } from '../app/registry';
import { Link } from '../app/router';
import { Button, ChoiceRow, Dialog, SwitchRow } from '../app/ui';
import type { Control, Face, Setup } from './control';
import { keepNavigating } from './navigate/kept';
import { announce, Pill } from './Pill';
import type { Off } from './press';
import { findRecognizer, type Recognizer, speak } from './speech';
import { preferVoice, useVoice, voiceOn, voiceState } from './state';
import './voice.css';

let found: Promise<Recognizer | null> | undefined;
/** Undefined while looking, null when this device has none. */
export function useRecognizer() {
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

/** Asks for consent before anything listens. `sends` says what goes to the reader. */
export function Consent({
  title,
  reader,
  sends,
  onAgree,
  onClose: close,
  children,
}: {
  title: string;
  reader: VoiceReader | null;
  sends: string;
  onAgree: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const r = useRecognizer();
  const agree = () => {
    onAgree();
    close();
  };
  return (
    <Dialog
      title={title}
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
        {children}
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
          {sends} {reader && VOICE_READERS[reader]}. We don't store what you say.{' '}
          <Link className="text-link" to="/privacy">
            Privacy
          </Link>
        </p>
      </div>
    </Dialog>
  );
}

// The last refusal for want of a plan, until the player has seen what would help.
let refused: Entitlement | null = null;
const watching = new Set<() => void>();
const refuse = (e: Entitlement | null) => {
  refused = e;
  for (const l of watching) l();
};
const watchRefusal = (l: () => void) => {
  watching.add(l);
  return () => void watching.delete(l);
};

function Refused() {
  const { actor } = useSession();
  const e = useSyncExternalStore(watchRefusal, () => refused);
  useEffect(() => () => refuse(null), []);
  // Docks let presses through, so the dialog stands outside them.
  return e && offersUpgrade(actor, e)
    ? createPortal(
        <Slot
          name="upgrade"
          props={{ action: e, as: 'dialog', optional: true, onClose: () => refuse(null) }}
        />,
        document.body,
      )
    : null;
}

/** Asks the server which choice was meant. `game` is null for commands around the app. */
export const decider =
  (game: string | null, reader: VoiceReader): Decider =>
  async ({ heard, situation, choices }) => {
    const sent = { game, reader, heard, situation, choices } satisfies VoiceRequest;
    const d = readDecision(
      await api('/voice/decide', sent).catch((e) => {
        // The reader changed. Learning the new one turns voice off until the player agrees.
        if (e instanceof ApiFailure && e.status === 409) void voiceOn.load();
        if (e instanceof ApiFailure && e.entitlement) {
          const u = entitlements()?.usage['voice.commands'];
          if (u && e.entitlement === 'voice.commands')
            noteUsage('voice.commands', { used: u.most, most: u.most });
          refuse(e.entitlement);
        }
        throw e;
      }),
      choices.length,
    );
    if (!d) throw new Error("Voice control couldn't answer. Try again.");
    return d;
  };

/** How every control behaves on this device. */
export const usual = (): Pick<
  Setup,
  'wait' | 'linger' | 'once' | 'say' | 'speaks' | 'over' | 'explain'
> => ({
  wait: () => voiceState().prefs.wait,
  linger: 450,
  once: () => voiceState().prefs.once,
  say: speak,
  speaks: () => voiceState().prefs.speak,
  over: (e) =>
    e instanceof ApiFailure && (e.code === 'limit' || [401, 403, 404, 409].includes(e.status)),
  explain,
});

export const WAITING: Face = { kind: 'idle', note: 'Getting ready' };
export const none = () => () => {};

/**
 * The pill, what screen readers hear of it, and the field for typed commands.
 * `both` marks a pill that serves games and navigation at once. It hears
 * whether to carry on listening when one of them goes.
 */
export function Docked({
  control,
  face,
  typed,
  what = 'move',
  both,
  children,
}: {
  control: Control | null;
  face: Face;
  typed: boolean;
  what?: 'move' | 'command';
  both?: (resume: boolean) => void;
  children?: ReactNode;
}) {
  const { prefs, turn } = useVoice();
  const [text, setText] = useState('');
  const games: Off = {
    name: 'voice control',
    short: 'Games',
    run(resume) {
      both?.(resume);
      turn(false);
    },
  };
  const pages: Off = {
    name: 'voice navigation',
    short: 'Navigation',
    run(resume) {
      both?.(resume);
      keepNavigating(null);
    },
  };
  const off = both ? [games, pages] : [what === 'move' ? games : pages];
  return (
    <>
      <div className="sr-only" role="status" aria-live="polite">
        {prefs.speak ? '' : announce(face)}
      </div>
      {children}
      <Refused />
      <div className="voice-hold">
        {control && <Pill face={face} control={control} typed={typed} what={what} off={off} />}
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
              placeholder={`Type a ${what}`}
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
    </>
  );
}

const WAITS = [
  { value: 1500, label: '1.5 s' },
  { value: 3000, label: '3 s' },
  { value: 0, label: 'Ask me' },
];

/** How voice behaves on this device, shown under its switch. */
export function Settings({ what = 'move' }: { what?: 'move' | 'command' }) {
  const { prefs } = useVoice();
  const r = useRecognizer();
  return (
    <>
      <Slot name="upgrade" props={{ action: 'voice.commands', as: 'meter' }} />
      <ChoiceRow
        label={`Before a ${what}`}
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
