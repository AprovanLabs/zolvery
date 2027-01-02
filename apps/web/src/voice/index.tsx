import type { ComponentType } from 'react';
import { can, suitsVoice, VOICE_FLAG, VOICE_READERS } from 'zolvery/platform';
import { useSession } from '../app/api';
import { defineFeature, type GameSlot, type Slots } from '../app/features';
import { host } from '../app/host';
import { later } from '../app/ui';

/** Loads a part of voice control only for players who have it. */
const part = <P extends GameSlot>(load: (m: typeof import('./Voice')) => ComponentType<P>) => {
  const Part = later<P>(() => import('./Voice').then(load), null);
  return (props: P) => {
    const { actor, flags } = useSession();
    const g = props.game;
    return flags?.includes(VOICE_FLAG) &&
      !host.chat &&
      suitsVoice(g.manifest) &&
      can(actor, 'game.voice', g) ? (
      <Part {...props} />
    ) : null;
  };
};

const Budget = later(() => import('./Budget').then((m) => m.Budget), null);

function Privacy({ voice, voiceTotals }: Slots['privacy.section']) {
  if (!voice) return null;
  return (
    <>
      <h3>Voice control</h3>
      <p>
        Voice control is optional. It listens only after you turn it on and agree on that device,
        and then in each game that offers it until you turn it off. Your browser or device turns
        what you say into text. Depending on which one you use, that happens on your device or
        through its maker's speech service, such as Google's in Chrome or Apple's in Safari and on
        iPhone, under that maker's privacy policy. Zolvery never receives or stores audio.
      </p>
      <p>
        To work out which move you mean, we send the text of your command, the game's name and
        rules, and a description of the position and moves you can see to {VOICE_READERS[voice]}.
        {voice !== 'own' && " We use only providers that don't keep that data or train on it."} Your
        name, email, and account identifier aren't included, and other players' names are replaced
        with seat numbers. Simple commands such as "cancel" and "yes" stay on your device. We don't
        store or log what you said. Moves you make by voice are kept like any other move.
      </p>
      <p>
        To prevent abuse we keep how many commands your account sent each day and what they cost,
        for about 90 days. We also keep with your account whether you have voice control on, so that
        it follows you to your other devices. Deleting your account deletes both.
        {voiceTotals &&
          ' Our server sends PostHog totals across all players, such as the number of commands and their cost, with nothing that identifies you.'}{' '}
        Your device remembers that you agreed to use voice control, which provider you agreed to,
        and how you chose to use it, such as how long a move waits. If the provider changes, we ask
        you again.
      </p>
    </>
  );
}

export default defineFeature({
  moderation: [{ area: 'settings', order: 20, component: Budget }],
  slots: {
    'privacy.section': [{ order: 5, component: Privacy }],
    'game.preferences': [{ component: part((m) => m.Preference) }],
    'match.bar': [{ component: part((m) => m.Toggle) }],
    'match.dock': [{ component: part((m) => m.Dock) }],
  },
});
