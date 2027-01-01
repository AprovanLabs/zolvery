import { providerNames } from 'zolvery/platform';
import { useSession } from '../app/api';

/** The privacy page's section on signing in with outside accounts. */
export function ProvidersPrivacy() {
  const { providers } = useSession();
  if (!providers?.length) return null;
  const names = providerNames(providers);
  const apple = providers.includes('apple');
  const google = providers.includes('google');
  return (
    <>
      <h3>Signing in with {names}</h3>
      <p>
        If you choose to sign in with {names}, that company shares your email address, whether it
        has verified that address, and an identifier for your account there with Amazon Cognito. We
        don't ask for your name or picture. {names} learns that you signed in to Zolvery. If you
        already have a Zolvery account with the same email, we connect the two so you keep one
        account.
        {apple &&
          ' If you choose Hide My Email, Apple gives us a forwarding address, which gets a separate account.'}
      </p>
      <p>
        Deleting your Zolvery account removes that identifier from Cognito.
        {apple &&
          ' If your account is connected to Apple, we ask you to confirm with Apple and then tell Apple to end the connection. We use the token Apple gives us for that once and never store it.'}
        {google && ' Your Google account is untouched.'}
      </p>
    </>
  );
}
