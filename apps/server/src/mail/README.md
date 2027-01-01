# Email

The server sends email through Amazon SES. Only [report alerts](../moderation/README.md#email-alerts) and the suspension alerts sent with them use it. Sign-in codes come from Cognito and don't pass through here.

## Turn it on

1. Prepare a domain with `node apps/server/src/auth/provision.ts --origin https://zolvery.com --ses zolvery.com --yes`. See [Email through Amazon SES](../auth/README.md#email-through-amazon-ses). The server can send as soon as SES has verified the domain, whether or not the pool has switched. Without SES production access, the receiving address must be verified in SES too.
2. Allow the IAM user behind `AWS_ACCESS_KEY_ID` to send from that one address:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Action": "ses:SendEmail",
         "Resource": "arn:aws:ses:us-east-2:<account>:identity/zolvery.com",
         "Condition": { "StringEquals": { "ses:FromAddress": "no-reply@zolvery.com" } }
       }
     ]
   }
   ```

   To limit recipients as well, add a `ForAllValues:StringEquals` condition on `ses:Recipients`. In the SES sandbox, add the receiving address's identity to `Resource`. If the identity has a default configuration set, add that too.
3. Set `ZOLVERY_MAIL_FROM=no-reply@zolvery.com` and `ZOLVERY_REPORT_EMAIL`, then restart. The region comes from `COGNITO_POOL_ID`. The server needs outbound HTTPS to `email.<region>.amazonaws.com`.

Without `ZOLVERY_MAIL_FROM`, email is off. When the address is invalid or the AWS key or `COGNITO_POOL_ID` is missing, as can happen after a move to local storage, the server logs a warning and starts with email off. A refused email is logged and never stops the server. In development, emails are written to the log.

## Use it from another feature

Look up `app.services.find(MAIL)` from `service.ts` in `onStart` or later. It is absent while email is off. `send({ to, subject, text })` throws when SES doesn't accept the email. Limit how often you send, and keep players' data out of the text, since deleting an account can't reach a mailbox.
