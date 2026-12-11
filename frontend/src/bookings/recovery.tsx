import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';

interface BookingRecovery {
  pending: ReadonlyMap<string, number>;
  checkedThrough: number;
  flag(eventId: string): void;
  beginHistoryLoad(): () => void;
  acknowledge(eventId: string): void;
}

const RecoveryContext = createContext<BookingRecovery | null>(null);

export function BookingRecoveryProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState(() => new Map<string, number>());
  const [checkedThrough, setCheckedThrough] = useState(0);
  const revision = useRef(0);

  function flag(eventId: string) {
    const current = ++revision.current;
    setPending((previous) => new Map(previous).set(eventId, current));
  }

  // A history request that started before an uncertain booking may show older data.
  const beginHistoryLoad = useCallback(() => {
    const atStart = revision.current;
    return () => setCheckedThrough((previous) => Math.max(previous, atStart));
  }, []);

  const acknowledge = useCallback((eventId: string) => {
    setPending((previous) => {
      const flaggedAt = previous.get(eventId);
      if (flaggedAt === undefined || flaggedAt > checkedThrough) return previous;
      const next = new Map(previous);
      next.delete(eventId);
      return next;
    });
  }, [checkedThrough]);

  return <RecoveryContext.Provider value={{ pending, checkedThrough, flag, beginHistoryLoad, acknowledge }}>
    {children}
  </RecoveryContext.Provider>;
}

export function useBookingRecovery() {
  const recovery = useContext(RecoveryContext);
  if (!recovery) throw new Error('useBookingRecovery must be used inside BookingRecoveryProvider');
  return recovery;
}
