import { lazy, Suspense } from 'react';
import { Link, Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { AdminEventsPage } from './admin/AdminEventsPage';
import { CheckInPage } from './admin/CheckInPage';
import { CreateEventPage, EditEventPage } from './admin/EventFormPages';
import { LoginPage } from './auth/LoginPage';
import { RegisterPage } from './auth/RegisterPage';
import { authPath } from './auth/event-return';
import { BookingsPage } from './bookings/BookingsPage';
import { EventsPage } from './events/EventsPage';
import { EventDetailsPage } from './events/EventDetailsPage';
import { AppLayout } from './layout/AppLayout';
import { SessionProvider, useSession } from './session/session';
import { buttonClass } from './ui';
import { WaitlistPage } from './waitlist/WaitlistPage';

const TicketPage = lazy(() => import('./bookings/TicketPage'));

/** Signed-out visitors go to sign-in. */
function RequireSession() {
  const { signedIn } = useSession();
  const { pathname } = useLocation();
  return signedIn ? <Outlet /> : <Navigate to={authPath('/login', pathname)} replace />;
}

/**
 * Only admins see the management screens. This guard runs before they mount, so a
 * regular user's browser sends no admin request; the server still enforces the role.
 */
function RequireAdmin() {
  const { role } = useSession();
  if (role === 'admin') return <Outlet />;
  return (
    <section className="mt-10 flex max-w-xl flex-col items-start gap-4 rounded-2xl border border-line bg-paper p-6">
      <h1 className="type-display text-[38px]">Access denied</h1>
      <p className="text-ink-600">You don&apos;t have access to this page.</p>
      <Link to="/events" className={buttonClass('secondary')}>
        Back to events
      </Link>
    </section>
  );
}

export function App() {
  return (
    <SessionProvider>
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route element={<RequireSession />}>
            <Route path="/events" element={<EventsPage />} />
            <Route path="/events/:id" element={<EventDetailsPage />} />
            <Route path="/bookings" element={<BookingsPage />} />
            <Route path="/waitlist" element={<WaitlistPage />} />
            <Route path="/bookings/:id/ticket" element={
              <Suspense fallback={<p role="status" className="py-8">Loading ticket…</p>}><TicketPage /></Suspense>
            } />
            <Route path="/admin" element={<RequireAdmin />}>
              <Route path="check-in" element={<CheckInPage />} />
              <Route path="events" element={<AdminEventsPage />} />
              <Route path="events/new" element={<CreateEventPage />} />
              <Route path="events/:id/edit" element={<EditEventPage />} />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/events" replace />} />
        </Route>
      </Routes>
    </SessionProvider>
  );
}
