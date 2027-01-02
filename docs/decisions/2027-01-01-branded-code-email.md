# Sign-in codes arrive in a branded email

- **Status**: accepted
- **Date**: 2027-01-01

## Context

Cognito sent codes as one bare line of text. It sends the same verification email for sign-up, password reset, and a changed address, and it accepts HTML of up to 20,000 characters once the pool sends through Amazon SES.

## Decision

`provision.ts --branded-email` puts an HTML email on an existing pool that sends through SES. The email shows the logo and the code in large type, with a few sentences that fit every use and name no expiry, since codes for sign-up and for a reset last different times.

The run changes only the verification template and stops before the sign-in domain and clients. Cognito repeats the template in two older fields, so the script sends the same values in both. `--plain-email` and `--no-ses` bring back the one-line email.

The logo is the installable app's 192px icon, served by the site named in `--origin`. `pnpm icons` keeps its address current in the script.

## Alternatives

- A custom message trigger with separate wording for each use: a failing trigger would stop every code.
- A custom sender trigger: it needs a paid KMS key and code that handles the codes themselves.
- A fixed address for the logo: it would add a second copy of the icon and need a deploy first.
- Applying the email whenever the script runs: merging would then change live email on an unrelated run.

## Consequences

- After the logo is redrawn and deployed, `--branded-email` must run again, or the email shows the name without the logo.
- Cognito sends the email as HTML only, as it did before.
- Apple Mail and Outlook.com get chosen dark colors. Gmail darkens the email its own way, and the email stays readable because each text color sits on a stated background.
