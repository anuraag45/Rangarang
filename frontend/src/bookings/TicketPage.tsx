import { ArrowLeft, Download, Printer } from 'lucide-react';
import qrcode from 'qrcode-generator';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError, messageFor } from '../api/client';
import type { DigitalTicket } from '../api/types';
import { formatDateTime, formatPaise } from '../format';
import { useSession } from '../session/session';
import { BrandMark, Button, ErrorMessage, linkClass } from '../ui';
import { ticketsLabel } from './eligibility';
import ticketStyles from './ticket.css?inline';
import './ticket.css';

const TICKET_PAYLOAD = /^rangarang:ticket:v1:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const QUIET_ZONE = 4;

function encodeTicketQr(payload: string | null) {
  if (!payload || !TICKET_PAYLOAD.test(payload)) return null;
  try {
    const code = qrcode(0, 'M');
    code.addData(payload, 'Byte');
    code.make();
    const size = code.getModuleCount();
    const modules: string[] = [];
    for (let row = 0; row < size; row++) {
      for (let column = 0; column < size; column++) {
        if (code.isDark(row, column)) modules.push(`M${column + QUIET_ZONE},${row + QUIET_ZONE}h1v1h-1z`);
      }
    }
    return { size: size + QUIET_ZONE * 2, path: modules.join('') };
  } catch {
    return null;
  }
}

function downloadTicket(article: HTMLElement, reference: string) {
  const copy = document.implementation.createHTMLDocument(`Rangarang ticket ${reference}`);
  copy.documentElement.lang = 'en';
  const charset = copy.createElement('meta');
  charset.setAttribute('charset', 'utf-8');
  const viewport = copy.createElement('meta');
  viewport.name = 'viewport';
  viewport.content = 'width=device-width, initial-scale=1';
  const policy = copy.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
  const styles = copy.createElement('style');
  styles.textContent = ticketStyles;
  copy.head.append(charset, viewport, policy, styles);
  copy.body.className = 'digital-ticket-download';
  // Event metadata is already rendered as text. Cloning retains that escaping in the saved copy.
  copy.body.append(copy.importNode(article, true));

  const url = URL.createObjectURL(new Blob(['<!doctype html>', copy.documentElement.outerHTML], { type: 'text/html;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `Rangarang-${reference}.html`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(URL.revokeObjectURL.bind(URL, url), 1000);
}

type Load =
  | { state: 'loading' | 'missing' }
  | { state: 'failed'; message: string }
  | { state: 'loaded'; ticket: DigitalTicket; qr: ReturnType<typeof encodeTicketQr> };

export default function TicketPage() {
  const { id = '' } = useParams();
  return <TicketContent key={id} id={id} />;
}

function TicketContent({ id }: { id: string }) {
  const { api } = useSession();
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const article = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api.getTicket(id, { signal }).then(
      (ticket) => {
        if (signal.aborted) return;
        const qr = ticket.status === 'confirmed' ? encodeTicketQr(ticket.qrPayload) : null;
        setLoad({ state: 'loaded', ticket, qr });
      },
      (failure: unknown) => {
        if (signal.aborted) return;
        setLoad(failure instanceof ApiError && failure.status === 404
          ? { state: 'missing' }
          : { state: 'failed', message: messageFor(failure) });
      },
    );
    return () => controller.abort();
  }, [api, id, attempt]);

  function retry() {
    setLoad({ state: 'loading' });
    setAttempt((current) => current + 1);
  }

  return (
    <section className="ticket-page mx-auto flex max-w-[820px] flex-col gap-4 pt-5 md:gap-5 md:pt-8">
      <Link to="/bookings" className={`${linkClass} inline-flex min-h-11 items-center gap-2 self-start`}>
        <ArrowLeft aria-hidden="true" className="size-4" /> Back to My Bookings
      </Link>
      <h1 ref={heading} tabIndex={-1} className="type-display text-[38px] focus:outline-none md:text-[52px]">Digital ticket</h1>

      {load.state === 'loading' && <p role="status" className="py-4 text-ink-600">Loading ticket…</p>}
      {load.state === 'missing' && <ErrorMessage>Ticket not found.</ErrorMessage>}
      {load.state === 'failed' && (
        <div className="flex flex-col items-start gap-3">
          <ErrorMessage>{load.message}</ErrorMessage>
          <Button variant="secondary" onClick={retry}>Retry</Button>
        </div>
      )}

      {load.state === 'loaded' && (
        <>
          <article ref={article} className="digital-ticket" aria-labelledby="digital-ticket-event">
            <header className="digital-ticket-header">
              <div className="digital-ticket-brand"><BrandMark inverse /> Rangarang</div>
              <span className="digital-ticket-status" data-status={load.ticket.status}>
                {load.ticket.status === 'confirmed' ? 'Confirmed' : 'Cancelled'}
              </span>
            </header>
            <div className="digital-ticket-body">
              <div className="digital-ticket-details">
                <h2 id="digital-ticket-event">{load.ticket.event.name}</h2>
                <dl>
                  <div><dt>Booking reference</dt><dd className="digital-ticket-reference">{load.ticket.reference}</dd></div>
                  <div><dt>Date and time</dt><dd><time dateTime={load.ticket.event.startsAt}>{formatDateTime(load.ticket.event.startsAt)}</time></dd></div>
                  <div><dt>Venue</dt><dd>{load.ticket.event.venue}</dd></div>
                  <div><dt>Tickets</dt><dd>{ticketsLabel(load.ticket.tickets)}</dd></div>
                  <div><dt>Original booking total</dt><dd>{formatPaise(load.ticket.totalPricePaise)}</dd></div>
                </dl>
              </div>
              <div className="digital-ticket-stub">
                {load.qr ? (
                  <>
                    <svg role="img" aria-label="Admission QR code" xmlns="http://www.w3.org/2000/svg"
                      viewBox={`0 0 ${load.qr.size} ${load.qr.size}`} shapeRendering="crispEdges">
                      <rect width={load.qr.size} height={load.qr.size} fill="#fff" />
                      <path d={load.qr.path} fill="#000" />
                    </svg>
                    <p>One code for {ticketsLabel(load.ticket.tickets)}.</p>
                    <p>Check-in must verify the live booking.</p>
                  </>
                ) : load.ticket.status === 'cancelled' ? (
                  <p className="digital-ticket-invalid">This ticket is invalid.</p>
                ) : <p>QR code unavailable.</p>}
              </div>
            </div>
          </article>
          {load.qr && (
            <div className="flex flex-wrap gap-3 sm:justify-end">
              <Button className="max-sm:flex-1" onClick={() => {
                if (article.current) downloadTicket(article.current, load.ticket.reference);
              }}><Download aria-hidden="true" className="size-4" /> Download ticket</Button>
              <Button variant="secondary" className="max-sm:flex-1" onClick={() => window.print()}>
                <Printer aria-hidden="true" className="size-4" /> Print ticket
              </Button>
            </div>
          )}
          {!load.qr && load.ticket.status === 'confirmed' && (
            <div className="flex flex-col items-start gap-3">
              <ErrorMessage>Could not prepare the QR code.</ErrorMessage>
              <Button variant="secondary" onClick={retry}>Retry</Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
