// Set plays that several capture scripts share.
import type { Page } from '@playwright/test';

/** Sixteen Four in a Row moves that leave a close, busy board. */
export const FOUR = [3, 3, 2, 4, 4, 2, 1, 5, 3, 2, 5, 1, 4, 6, 2, 3];
/** Where to tap to drop a token in a column of Four in a Row. */
export const column = (p: Page, col: number) => p.frameLocator('iframe').getByRole('button', { name: new RegExp(`^Column ${col + 1}, row 3,`) });
