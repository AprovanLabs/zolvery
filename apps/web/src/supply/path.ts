/** The page where moderators review and schedule puzzles. */
export const supplyPath = (slug?: string, day?: string) =>
  `/moderation/puzzles${slug ? `/${encodeURIComponent(slug)}` : ''}${day ? `?day=${day}` : ''}`;
