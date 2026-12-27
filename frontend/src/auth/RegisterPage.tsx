import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { ApiError, messageFor } from '../api/client';
import { useSession } from '../session/session';
import { Button, ErrorMessage, Field, linkClass } from '../ui';
import { AuthShell } from './AuthShell';
import { authPath, eventReturnPath } from './event-return';
import type { LoginLocationState } from './LoginPage';

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_BYTES = 72;

export function RegisterPage() {
  const { api, signedIn, signIn } = useSession();
  const navigate = useNavigate();
  const destination = eventReturnPath(useLocation().search);
  const loginPath = authPath('/login', destination);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ message: string; emailTaken: boolean } | null>(null);

  if (signedIn) return <Navigate to={destination} replace />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES) {
      setError({ message: `Password must be at most ${MAX_PASSWORD_BYTES} bytes in UTF-8.`, emailTaken: false });
      return;
    }
    setPending(true);
    setError(null);
    try {
      await api.register({ name, email, password });
    } catch (failure) {
      const emailTaken = failure instanceof ApiError && failure.code === 'EMAIL_ALREADY_REGISTERED';
      setError({ message: emailTaken ? 'An account already uses this email.' : messageFor(failure), emailTaken });
      setPending(false);
      return;
    }

    try {
      signIn(await api.login({ email, password }));
      navigate(destination, { replace: true });
    } catch {
      // The account exists; only the automatic sign-in failed.
      const state: LoginLocationState = { accountCreatedFor: email };
      navigate(loginPath, { replace: true, state });
    }
  }

  return (
    <AuthShell>
      <h1 className="type-display text-[38px] min-[900px]:text-[44px]">Create an account</h1>
      {error && (
        <ErrorMessage>
          {error.message}{' '}
          {error.emailTaken && <Link to={loginPath} className={linkClass}>Sign in instead</Link>}
        </ErrorMessage>
      )}
      <form onSubmit={submit} className="flex flex-col gap-4">
        <fieldset disabled={pending} className="flex flex-col gap-4">
          <Field label="Name" name="name" autoComplete="name" required value={name}
            onChange={(event) => setName(event.target.value)} />
          <Field label="Email" name="email" type="email" autoComplete="email" spellCheck={false} required value={email}
            onChange={(event) => setEmail(event.target.value)} />
          <Field label="Password" name="password" type="password" autoComplete="new-password" required
            minLength={MIN_PASSWORD_LENGTH} hint={`At least ${MIN_PASSWORD_LENGTH} characters and at most ${MAX_PASSWORD_BYTES} bytes in UTF-8`} value={password}
            onChange={(event) => setPassword(event.target.value)} />
          <Button type="submit" variant="ink" className="min-h-12 text-[17px]">
            {pending ? 'Creating account…' : 'Create account'}
          </Button>
        </fieldset>
      </form>
      <p className="text-ink-600">
        Already have an account? <Link to={loginPath} className={linkClass}>Sign in</Link>
      </p>
    </AuthShell>
  );
}
