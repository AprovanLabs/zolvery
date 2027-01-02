import type { ComponentType } from 'react';
import { can, NAVIGATE_FLAG, suitsVoice, VOICE_FLAG, VOICE_READERS } from 'zolvery/platform';
import { useSession } from '../app/api';
import { offersUpgrade } from '../app/entitlements';
import { defineFeature, type GameSlot, type Slots } from '../app/features';
import { host } from '../app/host';
import { usePath } from '../app/router';
import { SHELL } from '../app/shell';
import { later } from '../app/ui';
import { useNavigating } from './navigate/kept';

/** Loads a part of voice control only for players who have it. */
const part = <P extends GameSlot>(
  load: (m: typeof import('./Voice')) => ComponentType<P>,
  offers = true,
) => {
  const Part = later<P>(() => import('./Voice').then(load), null);
  return (props: P) => {
    const { actor, flags } = useSession();
    const g = props.game;
    return flags?.includes(VOICE_FLAG) &&
      !host.chat &&
      suitsVoice(g.manifest) &&
      can(actor, 'game.voice', g) &&
      (can(actor, 'voice.play') || (offers && offersUpgrade(actor, 'voice.play'))) ? (
      <Part {...props} />
    ) : null;
  };
};

/** Whether this player may move around the app by voice, or with `offers` be offered that. */
function useNavigable(offers = false) {
  const { actor, flags } = useSession();
  return (
    !!flags?.includes(VOICE_FLAG) &&
    flags.includes(NAVIGATE_FLAG) &&
    !host.chat &&
    SHELL !== 'embed' &&
    can(actor, 'game.voice') &&
    (can(actor, 'voice.navigate') || (offers && offersUpgrade(actor, 'voice.navigate')))
  );
}
const NavigateSetting = later(() => import('./navigate/Navigate').then((m) => m.Setting), null);
const Navigator = later(() => import('./navigate/Navigate').then((m) => m.Navigator), null);

function Navigation() {
  const { actor } = useSession();
  const kept = useNavigating();
  const path = usePath();
  const may = useNavigable();
  return may && kept?.account === actor.id && !/^\/(widget|chat|embed|signin)(\/|$)/.test(path) ? (
    <Navigator key={kept.account} />
  ) : null;
}

const Budget = later(() => import('./Budget').then((m) => m.Budget), null);

function Privacy({
  voice,
  voiceTotals,
  voiceNavigation,
  voiceNavigationOnWeb,
}: Slots['privacy.section']) {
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
      {voiceNavigation && (
        <p>
          Voice navigation is a separate option in your account settings
          {voiceNavigationOnWeb && ', available only on the website for now'}. Once you agree to it
          on a device, it listens on every page there until you pause it or turn it off. Most of its
          commands are worked out on your device, including searches, which use only words from our
          catalog of games. For other commands we send the text of your command, the kind of page
          you are on, and the names of buttons, links, settings, and games shown there to{' '}
          {VOICE_READERS[voice]}. Labels that could hold your name or other players' names stay on
          your device. The same limits, counts, and promises above apply. Your device remembers that
          you turned voice navigation on.
        </p>
      )}
    </>
  );
}

export default defineFeature({
  moderation: [{ area: 'settings', order: 20, component: Budget }],
  slots: {
    'privacy.section': [{ order: 5, component: Privacy }],
    'app.overlay': [{ component: Navigation }],
    'account.choices': [
      { order: 10, component: () => (useNavigable(true) ? <NavigateSetting /> : null) },
    ],
    'game.preferences': [{ component: part((m) => m.Preference) }],
    'match.bar': [{ component: part((m) => m.Toggle) }],
    'match.dock': [{ component: part((m) => m.Dock, false) }],
  },
});
