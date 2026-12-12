import type { ClientBase, Pool } from 'pg';
import { withTransaction } from '../db/transaction.js';
import { EVENT_COLUMNS } from '../events/postgres-event.repository.js';
import type { WaitlistEntry, WaitlistJoin, WaitlistRepository } from './waitlist.repository.js';

export class PostgresWaitlistRepository implements WaitlistRepository {
  constructor(private readonly db: ClientBase | Pool) {}

  async list(userId: string): Promise<WaitlistEntry[]> {
    const { rows } = await this.db.query<WaitlistEntry>(
      `SELECT ${EVENT_COLUMNS}, w.joined_at AS "joinedAt"
       FROM event_waitlist w JOIN events e ON e.id = w.event_id
       WHERE w.user_id = $1 ORDER BY e.starts_at <= now(), e.starts_at, e.id`,
      [userId],
    );
    return rows;
  }

  join(userId: string, eventId: string): Promise<WaitlistJoin> {
    return withTransaction(this.db, async (tx) => {
      // Share locks let members join concurrently but serialize against inventory or event changes.
      const locked = await tx.query('SELECT 1 FROM events WHERE id = $1 FOR SHARE', [eventId]);
      if (!locked.rowCount) return 'missing';

      const inserted = await tx.query(
        `INSERT INTO event_waitlist (user_id, event_id)
         SELECT $1, id FROM events
         WHERE id = $2 AND seats_available = 0 AND starts_at > clock_timestamp()
         ON CONFLICT (user_id, event_id) DO NOTHING`,
        [userId, eventId],
      );
      if (inserted.rowCount) return 'joined';

      const { rows: [event] } = await tx.query<{ started: boolean; available: boolean }>(
        `SELECT starts_at <= clock_timestamp() AS started, seats_available > 0 AS available
         FROM events WHERE id = $1`, [eventId],
      );
      if (event?.started) return 'started';
      if (event?.available) return 'available';
      return 'already_joined';
    });
  }

  async leave(userId: string, eventId: string): Promise<void> {
    await this.db.query('DELETE FROM event_waitlist WHERE user_id = $1 AND event_id = $2', [userId, eventId]);
  }
}
