// An ask in the `state` and `questions` form that hosted decision models take.
import { isVoiceIcon, VOICE_ICONS, type VoiceAsk, type VoiceScores } from './decide';

const NONE =
  'None of these. The words are not a command for this game (chatter, a question, thinking aloud), ask for a move that is not in the list, or ask the game to choose a good move for the player.';
const WHICH =
  'A player controls this game by speaking. `heard` is what they said. Each option is an action they can take now. Players speak casually and may name an option by its name, place, size, contents, or effect, or state their choice as an opinion. Which option are they choosing? Do exactly what they say, even if it is a bad move.';

const NOWHERE =
  'None of these. The words are not a command for this app (chatter, a question, thinking aloud), or ask for something that is not in the list.';
const WHERE =
  'A person moves around this app by speaking. `heard` is what they said. Each option is a button, link, or setting they can use now. People speak casually and may name an option by its label, purpose, or effect. Which option are they choosing?';

export function questionsFor({ heard, game, rules, situation, choices, app }: VoiceAsk) {
  const criteria: Record<string, string> = {};
  choices.forEach((c, i) => {
    criteria[`m${i}`] = c;
  });
  criteria.none = app ? NOWHERE : NONE;
  return {
    state: {
      game,
      ...(rules ? { rules } : {}),
      ...(situation ? { situation } : {}),
      heard,
    },
    questions: {
      move: { type: 'choice', instructions: app ? WHERE : WHICH, criteria },
      sure: {
        type: 'noul',
        instructions: `Does \`heard\` clearly single out exactly one of the available actions? Available: ${choices.join(' / ')}`,
      },
      // The app's own controls know their icons.
      ...(app
        ? {}
        : {
            icon: {
              type: 'choice',
              instructions: 'Which icon best shows the action the player asked for in `heard`?',
              criteria: VOICE_ICONS,
            },
          }),
    },
  };
}

const share = (v: unknown) => (typeof v === 'number' && v > 0 ? Math.min(1, v) : 0);

/** Scores from the `answers` to `questionsFor()`, or null without one for the move. */
export function scoresFrom(answers: any, n: number): VoiceScores | null {
  const move = answers?.move;
  if (typeof move !== 'object' || move === null) return null;
  const probs: Record<string, unknown> =
    typeof move.probabilities === 'object' && move.probabilities !== null
      ? move.probabilities
      : typeof move.choice === 'string'
        ? { [move.choice]: move.confidence ?? 1 }
        : {};
  const choices = Array.from({ length: n }, (_, i) => share(probs[`m${i}`]));
  const none = share(probs.none);
  if (!none && !choices.some(Boolean)) return null;
  const sure = answers.sure?.noul;
  const icon = answers.icon?.choice;
  return {
    choices,
    none,
    ...(typeof sure === 'number' && Number.isFinite(sure) ? { sure: share(sure) } : {}),
    ...(isVoiceIcon(icon) ? { icon } : {}),
  };
}
