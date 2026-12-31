// Screens display names before other players see them. Reports cover what this misses.
import { cleanName, hasLink, hasPhone, nameProblem, offensive } from 'zolvery/platform';

/** Why the server won't accept a display name, or null when it will. */
export function refuseName(raw: unknown): string | null {
  const problem = nameProblem(raw);
  if (problem) return problem;
  const name = cleanName(raw as string);
  if (hasLink(name)) return "Names can't contain links";
  if (hasPhone(name)) return "Names can't contain phone numbers";
  if (offensive(name)) return 'Choose a different name';
  return null;
}
