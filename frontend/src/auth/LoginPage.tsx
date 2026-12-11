import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { messageFor } from '../api/client';
import { useSession } from '../session/session';
import { Button, ErrorMessage, Field, StatusMessage, linkClass } from '../ui';

/** Set by the registration page when the account exists but automatic sign-in failed. */
export interface LoginLocationState {
  accountCreatedFor?: string;
}

export function LoginPage() {
  const { api, signedIn, expired, signIn } = useSession();
  const navigate = useNavigate();
  const accountCreatedFor = (useLocation().state as LoginLocationState | null)?.accountCreatedFor;
  const [email, setEmail] = useState(accountCreatedFor ?? '');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (signedIn) return <Navigate to="/events" replace />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      signIn(await api.login({ email, password }));
      navigate('/events', { replace: true });
    } catch (failure) {
      setError(messageFor(failure));
      setPending(false);
    }
  }

  return (
    <section className="mx-auto flex w-full max-w-md flex-col gap-6">
      <h1 className="text-2xl font-semibold text-slate-900">Sign in</h1>
      {expired && <StatusMessage>Your session expired. Sign in again.</StatusMessage>}
      {accountCreatedFor && !expired && <StatusMessage>Account created. Sign in to continue.</StatusMessage>}
      {error && <ErrorMessage>{error}</ErrorMessage>}
      <form onSubmit={submit} className="flex flex-col gap-4">
        <fieldset disabled={pending} className="flex flex-col gap-4">
          <Field label="Email" name="email" type="email" autoComplete="email" required value={email}
            onChange={(event) => setEmail(event.target.value)} />
          <Field label="Password" name="password" type="password" autoComplete="current-password" required
            value={password} onChange={(event) => setPassword(event.target.value)} />
          <Button type="submit">{pending ? 'Signing in…' : 'Sign in'}</Button>
        </fieldset>
      </form>
      <p className="text-slate-700">
        New here? <Link to="/register" className={linkClass}>Create an account</Link>
      </p>
    </section>
  );
}
