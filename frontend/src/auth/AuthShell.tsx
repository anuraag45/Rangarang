import type { ReactNode } from 'react';
import { EventArtwork } from '../artwork';
import { Wordmark } from '../ui';

/** Artwork-only sample tickets for the poster: no event names, dates or prices are implied. */
const POSTER_TICKETS = [
  { category: 'concert', seed: 'POSTER-A', className: 'left-[4%] top-[2%] -rotate-[10deg]' },
  { category: 'theatre', seed: 'POSTER-B', className: 'left-[36%] top-[20%] rotate-[6deg]' },
  { category: 'sports', seed: 'POSTER-C', className: 'left-[10%] top-[50%] -rotate-[4deg]' },
  { category: 'comedy', seed: 'POSTER-D', className: 'left-[52%] top-[4%] rotate-[12deg]' },
];

/**
 * The signed-out frame for sign-in and registration. Desktop: an ink poster beside the form.
 * Phones: a short artwork band, then the form straight away.
 */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr] min-[900px]:grid-cols-[7fr_5fr] min-[900px]:grid-rows-1">
      <aside className="relative overflow-hidden bg-ink-900 text-paper min-[900px]:grid min-[900px]:grid-rows-[auto_1fr_auto] min-[900px]:px-12 min-[900px]:py-10">
        <div className="absolute inset-0 min-[900px]:hidden">
          <EventArtwork category="concert" seed="POSTER-A" />
        </div>
        <div className="relative flex h-[92px] items-start p-4 min-[900px]:h-auto min-[900px]:p-0">
          <span className="grid gap-1 rounded-[10px] bg-ink-900 py-1.5 pr-3 pl-1.5 min-[900px]:p-0">
            <Wordmark inverse />
            <span className="hidden pl-[42px] text-sm font-medium text-[#cfcbea] min-[900px]:block">Event Ticket Booking</span>
          </span>
        </div>
        <div aria-hidden="true" className="relative hidden min-h-[380px] self-center min-[900px]:block">
          {POSTER_TICKETS.map((ticket) => (
            <div
              key={ticket.seed}
              className={`absolute h-[180px] w-[300px] max-w-[60%] overflow-hidden rounded-[14px] shadow-[0_0_0_6px_var(--color-ink-900)] ${ticket.className}`}
            >
              <EventArtwork category={ticket.category} seed={ticket.seed} />
              <span className="absolute inset-y-0 right-[72px] border-l-2 border-dashed border-white/55" />
            </div>
          ))}
        </div>
        <div className="relative hidden min-[900px]:block">
          <p className="type-display max-w-[14ch] text-[52px]">Concerts, matches, plays and talks.</p>
          <p className="mt-3 max-w-[46ch] text-[#cfcbea]">Find what&apos;s on, book your seats, and keep every booking in one place.</p>
        </div>
      </aside>
      <section className="grid content-start px-4 pt-6 pb-10 min-[900px]:content-center min-[900px]:p-12">
        <div className="mx-auto flex w-full max-w-[400px] flex-col gap-5">{children}</div>
      </section>
    </div>
  );
}
