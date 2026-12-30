# Terms of use: open decisions

The terms at `/terms` are a draft written for Google Play's user-generated content policy. Nobody has given them legal review. The text and its version are in `packages/kit/src/platform/terms.ts`.

## Fill in

Set these in `TERMS_FACTS`. Each one left `null` is left out of the page.

| Field          | Question                                                                    | While unset                            |
| -------------- | --------------------------------------------------------------------------- | -------------------------------------- |
| `operator`     | What is the legal name of whoever provides Zolvery?                         | "We" means the people who run Zolvery. |
| `minimumAge`   | What is the youngest age for an account? It should match the store listing. | No age limit is stated.                |
| `governingLaw` | Whose law governs the terms?                                                | No governing law is stated.            |

Set `PRIVACY_CONTACT` on the server too. It is the contact on `/terms`, `/privacy`, and the signed-out `/account` page, where players who can't sign in are told to use it to ask for deletion.

## Confirm

- **Content rules.** The list prohibits all sexual or sexually suggestive content and all graphic violence. Check that this fits the games you want makers to publish.
- **License.** Players keep ownership and let Zolvery store, show, and moderate what they share. Published games may be remixed on Zolvery. The terms don't say how long that permission lasts or whether it reaches beyond Zolvery.
- **Enforcement.** Moderators can hide content and accounts and remove maker access. There is no way to terminate another player's account, no stated review time, and no appeals process.
- **Guests.** Only account holders accept the terms. Guests share nothing.
- **Missing clauses.** There is no warranty disclaimer, limitation of liability, indemnity, dispute resolution, or copyright notice procedure. Ask a lawyer whether you need them.
- **Date.** Update `TERMS_DATE` to the day the terms go live.

## Changing the terms

Edit the text, raise `TERMS_VERSION`, and record the new hash in `apps/server/src/auth/terms.test.ts`. Before the first release you can keep version 1 and replace its hash. Afterward, a new version asks every player to accept again before they share anything.
