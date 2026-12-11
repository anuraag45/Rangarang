import type { ClientBase } from 'pg';

export async function waitUntil(condition: () => Promise<boolean>, timeoutMs: number, what: string) {
  const deadline = Date.now() + timeoutMs;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

/** Opens a transaction on `locker` that locks one row without changing it. Returns its pid. */
async function lockRow(locker: ClientBase, table: 'events' | 'bookings', id: string): Promise<number> {
  await locker.query('BEGIN');
  await locker.query(`SELECT id FROM ${table} WHERE id = $1 FOR UPDATE`, [id]);
  const { rows } = await locker.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
  return rows[0]!.pid;
}

export function lockEventRow(locker: ClientBase, eventId: string): Promise<number> {
  return lockRow(locker, 'events', eventId);
}

export function lockBookingRow(locker: ClientBase, bookingId: string): Promise<number> {
  return lockRow(locker, 'bookings', bookingId);
}

export interface WaitingSession {
  pid: number;
  query: string;
}

/**
 * Sessions waiting, directly or through a chain, on locks held by `holderPid`.
 * A second waiter on the same row queues behind the first waiter rather than the
 * holder, so the chain is followed instead of checking only direct blockers.
 */
export async function sessionsWaitingBehind(
  observer: ClientBase,
  holderPid: number,
): Promise<WaitingSession[]> {
  const { rows } = await observer.query<WaitingSession>(
    `WITH RECURSIVE waiting(pid) AS (
       SELECT pid FROM pg_stat_activity WHERE $1::int = ANY (pg_blocking_pids(pid))
       UNION
       SELECT activity.pid
       FROM pg_stat_activity activity
       JOIN waiting ON waiting.pid = ANY (pg_blocking_pids(activity.pid))
     )
     SELECT activity.pid, activity.query
     FROM waiting JOIN pg_stat_activity activity USING (pid)
     ORDER BY activity.pid`,
    [holderPid],
  );
  return rows;
}

/** Waits until at least `count` sessions are queued behind `holderPid`, then returns them. */
export async function waitForSessionsWaitingBehind(
  observer: ClientBase,
  holderPid: number,
  count: number,
): Promise<WaitingSession[]> {
  let sessions: WaitingSession[] = [];
  await waitUntil(
    async () => {
      sessions = await sessionsWaitingBehind(observer, holderPid);
      return sessions.length >= count;
    },
    2_000,
    `${count} session(s) to queue behind the fixture lock`,
  );
  return sessions;
}
