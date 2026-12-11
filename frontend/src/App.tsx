import { Navigate, Outlet, Route, Routes } from 'react-router';
import { LoginPage } from './auth/LoginPage';
import { RegisterPage } from './auth/RegisterPage';
import { BookingsPage } from './bookings/BookingsPage';
import { EventsPage } from './events/EventsPage';
import { AppLayout } from './layout/AppLayout';
import { SessionProvider, useSession } from './session/session';

/** Signed-out visitors go to sign-in. */
function RequireSession() {
  const { signedIn } = useSession();
  return signedIn ? <Outlet /> : <Navigate to="/login" replace />;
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
            <Route path="/bookings" element={<BookingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/events" replace />} />
        </Route>
      </Routes>
    </SessionProvider>
  );
}
