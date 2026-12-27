import { Hourglass, List, LogOut, ScanLine, Settings2, Ticket, Volume2, VolumeX, type LucideIcon } from 'lucide-react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { useSession } from '../session/session';
import { Button, Wordmark, focusRing } from '../ui';
import { SoundProvider, useSound } from './sound';

/**
 * One navigation landmark at every width. On phones the same <nav> is fixed to the bottom of
 * the screen as a tab bar; there is no second, duplicated menu.
 */
function NavItem({ to, icon: Icon, children }: { to: string; icon: LucideIcon; children: string }) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        `flex min-h-[52px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-[10px] px-1 text-center text-[13px] leading-tight font-semibold md:min-h-11 md:flex-none md:flex-row md:gap-2 md:px-3.5 md:text-base ${focusRing} ${
          isActive
            ? 'bg-page text-ink-900 shadow-[inset_0_3px_0_var(--color-marigold-400)] md:shadow-[inset_0_-3px_0_var(--color-marigold-400)]'
            : 'text-ink-600 hover:bg-page hover:text-ink-900'
        }`
      }
    >
      <Icon aria-hidden="true" className="size-[18px]" />
      {children}
    </NavLink>
  );
}

/** Shared frame. Signed-in pages get the header and navigation; sign-in pages draw their own. */
export function AppLayout() {
  const { signedIn, role, signOut } = useSession();
  const navigate = useNavigate();

  if (!signedIn) {
    return (
      <main id="main" className="min-h-dvh bg-paper">
        <Outlet />
      </main>
    );
  }

  const layout = (
    <div className="min-h-dvh pb-24 md:pb-0">
      <a
        href="#main"
        className={`sr-only z-20 rounded-[10px] bg-ink-900 px-4 py-3 font-semibold text-paper focus:not-sr-only focus:fixed focus:top-2 focus:left-2 ${focusRing}`}
      >
        Skip to content
      </a>
      <header className="border-b border-line bg-paper">
        <div className="mx-auto flex h-[60px] max-w-[1280px] items-center gap-2 px-4 md:h-[68px] md:gap-4 md:px-8">
          <Link to="/events" aria-label="Rangarang, upcoming events" className={`rounded-md ${focusRing}`}>
            <Wordmark />
          </Link>
          <nav
            aria-label="Main"
            className="fixed inset-x-0 bottom-0 z-10 flex gap-1 border-t border-line bg-paper px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] md:static md:flex-1 md:border-0 md:p-0"
          >
            <NavItem to="/events" icon={Ticket}>
              Events
            </NavItem>
            <NavItem to="/bookings" icon={List}>
              My Bookings
            </NavItem>
            <NavItem to="/waitlist" icon={Hourglass}>My Waitlist</NavItem>
            {role === 'admin' && (
              <>
                <NavItem to="/admin/events" icon={Settings2}>Manage events</NavItem>
                <NavItem to="/admin/check-in" icon={ScanLine}>Check-in</NavItem>
              </>
            )}
          </nav>
          <SoundToggle />
          <Button
            variant="secondary"
            className="border-line px-3 md:px-4"
            onClick={() => {
              signOut();
              navigate('/login', { replace: true });
            }}
          >
            <LogOut aria-hidden="true" className="hidden size-[18px] min-[400px]:block" />
            Sign out
          </Button>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto max-w-[1280px] px-4 pb-16 focus:outline-none md:px-8">
        <Outlet />
      </main>
    </div>
  );
  return <SoundProvider>{layout}</SoundProvider>;
}

function SoundToggle() {
  const sound = useSound();
  const Icon = sound.enabled ? Volume2 : VolumeX;
  return (
    <Button type="button" variant="secondary" aria-pressed={sound.enabled} onClick={sound.toggle}
      className="ml-auto min-w-11 gap-1 border-line px-2 aria-pressed:bg-page md:px-3">
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      <span className="sr-only min-[400px]:not-sr-only">Sound</span>
    </Button>
  );
}
