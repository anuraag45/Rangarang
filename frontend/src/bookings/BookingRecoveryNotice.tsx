import { Link } from 'react-router';
import { Button, linkClass } from '../ui';

export function BookingRecoveryNotice({ checked, onAcknowledge, className = '' }: {
  checked: boolean;
  onAcknowledge(): void;
  className?: string;
}) {
  return (
    <div className={`flex flex-col items-start gap-2 ${className}`}>
      <p className="text-haldi-800">Your booking may have gone through. Check My Bookings before booking again.</p>
      <Link to="/bookings" className={linkClass}>View My Bookings</Link>
      {checked && <Button type="button" variant="secondary" onClick={onAcknowledge}>I checked My Bookings</Button>}
    </div>
  );
}
