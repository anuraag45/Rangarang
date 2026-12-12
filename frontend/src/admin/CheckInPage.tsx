import { ScanLine } from 'lucide-react';
import { lazy, Suspense, useCallback, useRef, useState, type FormEvent } from 'react';
import { isOutcomeUnknown, messageFor } from '../api/client';
import type { CheckInTicket } from '../api/types';
import { ticketsLabel } from '../bookings/eligibility';
import { formatDateTime } from '../format';
import { useSession } from '../session/session';
import { Button, ErrorMessage, Field, StatusMessage } from '../ui';

const CheckInScanner = lazy(() => import('./CheckInScanner'));

interface TicketView {
  ticket: CheckInTicket;
  admitted: boolean;
}

export function CheckInPage() {
  const { api } = useSession();
  const [reference, setReference] = useState('');
  const [view, setView] = useState<TicketView | null>(null);
  const [busy, setBusy] = useState<'lookup' | 'confirm' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const inFlight = useRef(false);

  const lookup = useCallback(async (identifier: string) => {
    const value = identifier.trim();
    if (!value || inFlight.current) return;
    inFlight.current = true;
    setBusy('lookup');
    setError(null);
    setView(null);
    try {
      const ticket = await api.lookupCheckIn(value);
      setReference(ticket.reference);
      setView({ ticket, admitted: false });
    } catch (failure) {
      setError(messageFor(failure));
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }, [api]);

  function submit(form: FormEvent) {
    form.preventDefault();
    setScannerOpen(false);
    void lookup(reference);
  }

  const scanned = useCallback((identifier: string) => {
    setScannerOpen(false);
    void lookup(identifier);
  }, [lookup]);

  const canAdmit = view?.ticket.bookingStatus === 'confirmed' && !view.ticket.attendance;

  async function confirm() {
    if (!view || !canAdmit || inFlight.current) return;
    inFlight.current = true;
    setBusy('confirm');
    try {
      const result = await api.confirmCheckIn(view.ticket.reference);
      setView({ ticket: result.ticket, admitted: result.outcome === 'checked_in' });
    } catch (failure) {
      setView(null);
      setError(isOutcomeUnknown(failure)
        ? 'Could not confirm check-in. Look up this booking again before admitting the group.'
        : messageFor(failure));
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  return (
    <section className="mx-auto flex max-w-[1000px] flex-col gap-4 pt-5 md:gap-7 md:pt-10">
      <h1 className="type-display text-[38px] md:text-[54px]">Organizer check-in</h1>
      <div className="grid items-start gap-4 md:grid-cols-[minmax(0,.9fr)_minmax(0,1.2fr)] md:gap-6">
        <section aria-labelledby="find-check-in" className="min-w-0 rounded-2xl border border-line bg-paper p-4 md:p-6">
          <h2 id="find-check-in" className="type-title mb-3 text-2xl md:mb-4">Find a ticket</h2>
          <form onSubmit={submit}>
            <fieldset disabled={busy !== null} className="flex min-w-0 flex-col gap-3">
              <Field label="Booking reference" name="reference" placeholder="RR-12345" value={reference}
                maxLength={64} required autoComplete="off" spellCheck={false} onChange={(change) => {
                  setReference(change.target.value);
                  setView(null);
                  setError(null);
                }} />
              <Button type="submit" variant="ink" className="min-h-12">Look up ticket</Button>
            </fieldset>
          </form>
          <div className="mt-3 flex flex-col gap-3 border-t border-line pt-3 md:mt-4 md:pt-4">
            <Button type="button" variant="secondary" className="min-h-12" disabled={busy !== null}
              aria-expanded={scannerOpen} aria-controls="check-in-scanner" onClick={() => {
                if (!scannerOpen) {
                  setView(null);
                  setError(null);
                }
                setScannerOpen(!scannerOpen);
              }}>
              <ScanLine aria-hidden="true" className="size-5" /> {scannerOpen ? 'Close scanner' : 'Scan QR code'}
            </Button>
            <div id="check-in-scanner" hidden={!scannerOpen}>
              {scannerOpen && (
                <Suspense fallback={<p role="status" className="py-2">Opening scanner…</p>}>
                  <CheckInScanner onScan={scanned} />
                </Suspense>
              )}
            </div>
          </div>
        </section>

        {busy === 'lookup' && <StatusMessage>Looking up ticket…</StatusMessage>}
        {error && <ErrorMessage>{error}</ErrorMessage>}
        {view && (
          <CheckInResultCard view={view} canAdmit={canAdmit} confirming={busy === 'confirm'} onConfirm={confirm} />
        )}
      </div>
    </section>
  );
}

function CheckInResultCard({ view: { ticket, admitted }, canAdmit, confirming, onConfirm }: {
  view: TicketView;
  canAdmit: boolean;
  confirming: boolean;
  onConfirm(): void;
}) {
  const cancelled = ticket.bookingStatus === 'cancelled';
  const outcome = admitted ? 'Successfully checked in' : ticket.attendance ? 'Already checked in' : 'Valid ticket';
  return (
    <article aria-labelledby="check-in-event" className="flex min-w-0 flex-col gap-3 rounded-2xl border border-line bg-paper p-4 [overflow-wrap:anywhere] md:gap-4 md:p-6">
      {cancelled ? <ErrorMessage>Cancelled ticket</ErrorMessage> : <StatusMessage tone="success">{outcome}</StatusMessage>}
      <h2 id="check-in-event" className="type-title text-[28px] md:text-[34px]">{ticket.event.name}</h2>
      <dl className="grid grid-cols-2 gap-3">
        <div><dt className="text-sm text-ink-600">Reference</dt><dd className="font-semibold">{ticket.reference}</dd></div>
        <div><dt className="text-sm text-ink-600">Group size</dt><dd className="font-semibold">{ticketsLabel(ticket.tickets)}</dd></div>
        <div><dt className="text-sm text-ink-600">Venue</dt><dd>{ticket.event.venue}</dd></div>
        <div><dt className="text-sm text-ink-600">Date and time</dt><dd>
          <time dateTime={ticket.event.startsAt}>{formatDateTime(ticket.event.startsAt)}</time>
        </dd></div>
      </dl>
      {ticket.attendance && (
        <div className="border-t border-line pt-3">
          {cancelled && <p className="font-semibold text-sindoor-700">Checked in before cancellation.</p>}
          <p className="text-ink-600">
            Checked in <time dateTime={ticket.attendance.checkedInAt}>{formatDateTime(ticket.attendance.checkedInAt)}</time>
            {' by admin #'}{ticket.attendance.checkedInBy}.
          </p>
        </div>
      )}
      {canAdmit && (
        <div className="flex flex-col gap-2 border-t border-line pt-3">
          <p className="text-ink-600">Admit everyone on this booking together.</p>
          <Button type="button" className="min-h-12" disabled={confirming} onClick={onConfirm}>
            {confirming ? 'Checking in…' : 'Confirm check-in'}
          </Button>
        </div>
      )}
    </article>
  );
}
