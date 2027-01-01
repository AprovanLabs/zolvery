// The terms of use. Players accept them before sharing anything others see.

/**
 * Raise this whenever the terms change in a way players must agree to again.
 * Everyone who accepted an earlier version is asked to accept this one.
 */
export const TERMS_VERSION = 5;
export const TERMS_DATE = 'January 1, 2027';

/** Who runs Zolvery, as the terms and the privacy page name them. */
export const OPERATOR = 'Jacob Sampson';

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
export const SUPPORT_PATH = '/support';
export const TERMS_NEEDED = 'Accept the terms of use to continue';

/** A paragraph, or a list of points. Links are written `[text](/path)`. */
export type TermsBlock = string | readonly string[];

export interface TermsSection {
  title: string;
  body: readonly TermsBlock[];
}

export const TERMS: { intro: string; sections: readonly TermsSection[] } = {
  intro: `These terms apply when you use a Zolvery account or play as a guest at an online table or in a private game, whether on the Zolvery website or in the Zolvery app. "We" means ${OPERATOR}, who runs Zolvery.`,
  sections: [
    {
      title: "Objectionable content isn't allowed",
      body: [
        "Objectionable content is anything you share on Zolvery that harms, threatens, exploits, or degrades people, or that is illegal. This covers your display name, profile picture, entries such as haiku, games you publish, whether privately or publicly, and anything else other people can see. Don't share or do any of the following:",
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
        "You must be at least 13 to have an account or to play as a guest. Keep your sign-in details to yourself. You're responsible for what happens on your account and for what you share.",
        "As a guest you can play at casual tables, open casual tables where each turn can take days, and play private games you're invited to. Opening other tables and ranked play need an account. A guest lasts 7 days, or 30 days after their last move and at most 90 days in all, unless you create an account. Then we delete the guest's name and results.",
      ],
    },
    {
      title: 'Play fairly',
      body: [
        "Don't cheat, fake scores or votes, or use extra accounts or guest names to get around limits, blocks, or moderation. Don't attack Zolvery, overload it, or try to reach data that isn't yours.",
      ],
    },
    {
      title: 'What you share',
      body: [
        'You keep ownership of what you share. By sharing it on Zolvery, you give us permission to store it, show it to others, and moderate it. When one of your games is listed in the public catalog, you also let other makers copy and remix its code on Zolvery. Remixes made while it was listed stay with their makers.',
      ],
    },
    {
      title: 'Private games and review',
      body: [
        'A game you publish starts private. Only you, the people you invite, and moderators can open it. Anyone with its invite link can join until you turn the link off or the game is full, and people you invite may copy what they see. These terms apply to private games too.',
        "We haven't reviewed private games, so join only those from people you trust. You can report a private game or leave it at any time.",
        'To list a game publicly, submit it for review. Reviewers play it and read its code, daily content, and any match you recorded. We decide what to list, and we may ask for changes, decline a game, or remove one from the catalog. Updates to a listed game, including new daily content, need review too. You can unlist your game at any time.',
      ],
    },
    {
      title: 'Reporting and moderation',
      body: [
        "You can report a player, profile picture, result, entry, or community game from its options, and block players you don't want to see. Moderators review reports. We may refuse a display name, hide content that breaks these terms, and hide the accounts or guests behind it, which turns off ranked and online play for them. The host of a table may remove a guest from it. We may also take away a maker's ability to publish.",
        `Our [support page](${SUPPORT_PATH}) explains how to report or block a player and how to reach us.`,
      ],
    },
    {
      title: 'The Zolvery app',
      body: [
        'The Zolvery app offers a selection of our own games. Some games and features described here, such as making and publishing games, are available only on the Zolvery website. We decide which games the app offers and may add or remove them.',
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
        'If we change these terms, we ask you to accept the new version before you share anything else. You can stop using Zolvery and delete [your account](/account) or your guest data at any time. Our [privacy page](/privacy) explains what we keep.',
      ],
    },
  ],
};
