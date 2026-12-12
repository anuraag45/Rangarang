import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ApiError, messageFor } from '../api/client';
import { useSession } from '../session/session';
import { Button, ErrorMessage, linkClass } from '../ui';

export function WaitlistJoin({ eventId, onEventChanged }: { eventId: string; onEventChanged(): void }) {
  const { api } = useSession();
  const [membership, setMembership] = useState<'loading' | 'eligible' | 'joined'>('loading');
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api.listWaitlist({ signal }).then(
      (entries) => {
        if (!signal.aborted) setMembership(entries.some((entry) => entry.id === eventId) ? 'joined' : 'eligible');
      },
      () => {
        // Joining is idempotent, so it is still safe if the membership read failed.
        if (!signal.aborted) setMembership('eligible');
      },
    );
    return () => controller.abort();
  }, [api, eventId]);

  async function join() {
    if (sending.current) return;
    sending.current = true;
    setJoining(true);
    setError(null);
    try {
      await api.joinWaitlist(eventId);
      setMembership('joined');
    } catch (failure) {
      setError(messageFor(failure));
      if (failure instanceof ApiError && ['EVENT_HAS_AVAILABLE_SEATS', 'EVENT_ALREADY_STARTED', 'EVENT_NOT_FOUND'].includes(failure.code)) {
        onEventChanged();
      }
    } finally {
      sending.current = false;
      setJoining(false);
    }
  }

  return (
    <div className="mt-2 flex flex-col gap-2 border-t border-line pt-3">
      <p className="text-sm text-ink-600">Joining the waitlist does not guarantee tickets.</p>
      {membership === 'loading' && <p role="status" className="text-sm text-ink-600">Checking waitlist…</p>}
      {membership === 'eligible' && (
        <Button variant="secondary" className="min-h-12" disabled={joining} onClick={() => void join()}>
          {joining ? 'Joining…' : 'Join waitlist'}
        </Button>
      )}
      {membership === 'joined' && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="status" className="font-semibold text-leaf-700">On your waitlist</p>
          <Link to="/waitlist" className={linkClass}>View My Waitlist</Link>
        </div>
      )}
      {error && <ErrorMessage>{error}</ErrorMessage>}
    </div>
  );
}
