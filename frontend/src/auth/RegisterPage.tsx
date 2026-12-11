import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { ApiError, messageFor } from '../api/client';
import { useSession } from '../session/session';
import { Button, ErrorMessage, Field, linkClass } from '../ui';
import type { LoginLocationState } from './LoginPage';

const MIN_PASSWORD_LENGTH = 8;

export function RegisterPage() {
  const { api, signedIn, signIn } = useSession();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ message: string; emailTaken: boolean } | null>(null);

  if (signedIn) return <Navigate to="/events" replace />;

  async function submit(event: FormEvent) {
    event.preventDefault();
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
      navigate('/events', { replace: true });
    } catch {
      // The account exists; only the automatic sign-in failed.
      const state: LoginLocationState = { accountCreatedFor: email };
      navigate('/login', { replace: true, state });
    }
  }

  return (
    <section className="mx-auto flex w-full max-w-md flex-col gap-6">
      <h1 className="text-2xl font-semibold text-slate-900">Create an account</h1>
      {error && (
        <ErrorMessage>
          {error.message}{' '}
          {error.emailTaken && <Link to="/login" className={linkClass}>Sign in instead</Link>}
        </ErrorMessage>
      )}
      <form onSubmit={submit} className="flex flex-col gap-4">
        <fieldset disabled={pending} className="flex flex-col gap-4">
          <Field label="Name" name="name" autoComplete="name" required value={name}
            onChange={(event) => setName(event.target.value)} />
          <Field label="Email" name="email" type="email" autoComplete="email" required value={email}
            onChange={(event) => setEmail(event.target.value)} />
          <div className="flex flex-col gap-1">
            <Field label="Password" name="password" type="password" autoComplete="new-password" required
              minLength={MIN_PASSWORD_LENGTH} aria-describedby="password-rule" value={password}
              onChange={(event) => setPassword(event.target.value)} />
            <p id="password-rule" className="text-sm text-slate-600">
              At least {MIN_PASSWORD_LENGTH} characters
            </p>
          </div>
          <Button type="submit">{pending ? 'Creating account…' : 'Create account'}</Button>
        </fieldset>
      </form>
      <p className="text-slate-700">
        Already have an account? <Link to="/login" className={linkClass}>Sign in</Link>
      </p>
    </section>
  );
}
