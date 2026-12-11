import { NavLink, Outlet, useNavigate } from 'react-router';
import { useSession } from '../session/session';
import { Button } from '../ui';

const navClass = ({ isActive }: { isActive: boolean }) =>
  `rounded-sm px-1 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
    isActive ? 'text-slate-900 underline underline-offset-4' : 'text-slate-700 hover:text-slate-900'
  }`;

/** Shared frame. Signed-in pages get navigation and sign-out; others get the title only. */
export function AppLayout() {
  const { signedIn, role, signOut } = useSession();
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <header className="border-b border-slate-200">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <p className="text-lg font-semibold">Event Ticket Booking</p>
          {signedIn && (
            <nav aria-label="Main" className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <NavLink to="/events" className={navClass}>
                Events
              </NavLink>
              <NavLink to="/bookings" className={navClass}>
                My Bookings
              </NavLink>
              {role === 'admin' && (
                <NavLink to="/admin/events" className={navClass}>
                  Manage events
                </NavLink>
              )}
              <Button
                variant="secondary"
                onClick={() => {
                  signOut();
                  navigate('/login', { replace: true });
                }}
              >
                Sign out
              </Button>
            </nav>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">
        <Outlet />
      </main>
    </div>
  );
}
