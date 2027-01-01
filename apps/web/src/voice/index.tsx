import { can, suitsVoice, VOICE_FLAG, VOICE_READERS } from 'zolvery/platform';
import { useSession } from '../app/api';
import { defineFeature, type MatchSlot, type Slots } from '../app/features';
import { host } from '../app/host';
import { later } from '../app/ui';

/** Loads a part of voice control only for players who have it. */
const part = (name: 'Toggle' | 'Dock' | 'Settings') => {
  const Part = later<MatchSlot>(() => import('./Voice').then((m) => m[name]), null);
  return (props: MatchSlot) => {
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
        Voice control is optional and listens only after you turn it on. Your browser or device
        turns what you say into text. Depending on which one you use, that happens on your device or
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
        for about 90 days. Deleting your account deletes that record.
        {voiceTotals &&
          ' Our server sends PostHog totals across all players, such as the number of commands and their cost, with nothing that identifies you.'}{' '}
        Your device remembers that you agreed to use voice control and the settings you chose for
        it.
      </p>
    </>
  );
}

export default defineFeature({
  moderation: [{ area: 'settings', order: 20, component: Budget }],
  slots: {
    'privacy.section': [{ order: 5, component: Privacy }],
    'match.bar': [{ component: part('Toggle') }],
    'match.dock': [{ component: part('Dock') }],
    'match.settings': [{ component: part('Settings') }],
  },
});
