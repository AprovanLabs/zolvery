// The terms of use. Players accept them before sharing anything others see.

/**
 * Raise this whenever the terms change in a way players must agree to again.
 * Everyone who accepted an earlier version is asked to accept this one.
 */
export const TERMS_VERSION = 1;
export const TERMS_DATE = 'December 30, 2026';

/**
 * Facts only the owner of Zolvery can supply. Each one left null is left out
 * of the terms. See docs/terms-decisions.md.
 */
export const TERMS_FACTS: {
  /** The legal name of whoever provides Zolvery. */
  operator: string | null;
  /** The youngest age at which someone may have an account. */
  minimumAge: number | null;
  /** Whose law governs the terms, such as "the State of Example". */
  governingLaw: string | null;
} = { operator: null, minimumAge: null, governingLaw: null };

/** Set on an actor who has yet to accept the current terms. */
export interface TermsDue {
  /** The version to accept. */
  version: number;
  /** True when the player accepted an earlier version. */
  again?: true;
}

/** `POST /api/account/terms` accepts the version the player read. */
export interface AcceptTerms {
  version: number;
}

export const TERMS_PATH = '/terms';
export const TERMS_NEEDED = 'Accept the terms of use to continue';

/** A paragraph, or a list of points. Links are written `[text](/path)`. */
export type TermsBlock = string | readonly string[];

export interface TermsSection {
  title: string;
  body: readonly TermsBlock[];
}

export function termsText({ operator, minimumAge, governingLaw } = TERMS_FACTS) {
  const intro = operator
    ? `These terms apply when you use a Zolvery account. Zolvery is provided by ${operator} ("we").`
    : 'These terms apply when you use a Zolvery account. "We" means the people who run Zolvery.';
  const sections: TermsSection[] = [
    {
      title: "Objectionable content isn't allowed",
      body: [
        "Objectionable content is anything you share on Zolvery that harms, threatens, exploits, or degrades people, or that is illegal. This covers your display name, entries such as haiku, games you publish, and anything else other people can see. Don't share or do any of the following:",
        [
          'Child abuse or exploitation, including any sexual content involving minors.',
          'Threats, harassment, bullying, or encouraging others to target someone.',
          'Hate against people because of race, ethnicity, religion, disability, age, nationality, sexual orientation, gender, or gender identity.',
          'Sexual or sexually suggestive content.',
          'Graphic violence, or praise for violence, terrorism, suicide, or self-harm.',
          "Someone else's private information, such as an address or phone number.",
          'Pretending to be another person or organization.',
          'Spam, scams, malware, or anything illegal.',
          'Work that belongs to someone else, unless you have permission to use it.',
        ],
      ],
    },
    {
      title: 'Your account',
      body: [
        `${minimumAge ? `You must be at least ${minimumAge} to have an account. ` : ''}Keep your sign-in details to yourself. You're responsible for what happens on your account and for what you share.`,
      ],
    },
    {
      title: 'Play fairly',
      body: [
        "Don't cheat, fake scores or votes, or use extra accounts to get around limits or moderation. Don't attack Zolvery, overload it, or try to reach data that isn't yours.",
      ],
    },
    {
      title: 'What you share',
      body: [
        'You keep ownership of what you share. By sharing it on Zolvery, you give us permission to store it, show it to others, and moderate it. When you publish a game, you also let other makers copy and remix its code on Zolvery.',
      ],
    },
    {
      title: 'Reporting and moderation',
      body: [
        "You can report a player, result, entry, or community game from its options, and block players you don't want to see. Moderators review reports. We may hide content that breaks these terms and hide the accounts behind it, which turns off ranked and online play for them. We may also take away a maker's ability to publish.",
      ],
    },
    {
      title: 'AI help',
      body: [
        "Suggestions from AI help in the game editor can be wrong or offensive. Check them before you use them, and report any that are offensive. You're responsible for what you publish, including anything AI helped write.",
      ],
    },
    {
      title: 'Changes and leaving',
      body: [
        'If we change these terms, we ask you to accept the new version before you share anything else. You can stop using Zolvery and delete [your account](/account) at any time. Our [privacy page](/privacy) explains what we keep.',
        ...(governingLaw ? [`These terms are governed by the laws of ${governingLaw}.`] : []),
      ],
    },
  ];
  return { intro, sections };
}
