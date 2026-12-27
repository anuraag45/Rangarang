import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { messageFor } from '../api/client';
import { useSession } from '../session/session';
import { Button, ErrorMessage, Field, StatusMessage, linkClass } from '../ui';
import { AuthShell } from './AuthShell';
import { authPath, eventReturnPath } from './event-return';

/** Set by the registration page when the account exists but automatic sign-in failed. */
export interface LoginLocationState {
  accountCreatedFor?: string;
}

export function LoginPage() {
  const { api, signedIn, expired, signIn } = useSession();
  const navigate = useNavigate();
  const { search, state } = useLocation();
  const destination = eventReturnPath(search);
  const accountCreatedFor = (state as LoginLocationState | null)?.accountCreatedFor;
  const [email, setEmail] = useState(accountCreatedFor ?? '');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (signedIn) return <Navigate to={destination} replace />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      signIn(await api.login({ email, password }));
      navigate(destination, { replace: true });
    } catch (failure) {
      setError(messageFor(failure));
      setPending(false);
    }
  }

  return (
    <AuthShell>
      <h1 className="type-display text-[38px] min-[900px]:text-[44px]">Sign in</h1>
      {expired && <StatusMessage>Your session expired. Sign in again.</StatusMessage>}
      {accountCreatedFor && !expired && <StatusMessage tone="success">Account created. Sign in to continue.</StatusMessage>}
      {error && <ErrorMessage>{error}</ErrorMessage>}
      <form onSubmit={submit} className="flex flex-col gap-4">
        <fieldset disabled={pending} className="flex flex-col gap-4">
          <Field label="Email" name="email" type="email" autoComplete="email" spellCheck={false} required value={email}
            onChange={(event) => setEmail(event.target.value)} />
          <Field label="Password" name="password" type="password" autoComplete="current-password" required
            value={password} onChange={(event) => setPassword(event.target.value)} />
          <Button type="submit" variant="ink" className="min-h-12 text-[17px]">
            {pending ? 'Signing in…' : 'Sign in'}
          </Button>
        </fieldset>
      </form>
      <p className="text-ink-600">
        New here? <Link to={authPath('/register', destination)} className={linkClass}>Create an account</Link>
      </p>
    </AuthShell>
  );
}
