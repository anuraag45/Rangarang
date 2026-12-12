import type pg from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { lockEventRow, waitForSessionsWaitingBehind, waitUntil } from '../support/lock-waits.js';
import { buildTestApp } from '../support/test-app.js';
import { connectToTestDatabase, createTestPool } from '../support/test-database.js';
import { insertEvent, readInventory } from '../support/test-events.js';
import { newUserSession } from '../support/test-sessions.js';

describe('waitlist entry under PostgreSQL contention', () => {
  let pool: pg.Pool;
  let locker: pg.Client;
  let observer: pg.Client;
  const eventIds: string[] = [];
  const userIds: string[] = [];
  const pending: Promise<unknown>[] = [];

  beforeAll(async () => {
    [pool, locker, observer] = await Promise.all([createTestPool(), connectToTestDatabase(), connectToTestDatabase()]);
  });

  afterEach(async () => {
    await locker.query('ROLLBACK');
    await Promise.allSettled(pending.splice(0));
    for (const id of eventIds.splice(0)) await observer.query('DELETE FROM events WHERE id = $1', [id]);
    for (const id of userIds.splice(0)) await observer.query('DELETE FROM users WHERE id = $1', [id]);
  });

  afterAll(async () => {
    await Promise.all([pool.end(), locker.end(), observer.end()]);
  });

  async function fixture() {
    const app = buildTestApp(pool);
    const user = await newUserSession(app);
    userIds.push(user.id);
    const event = await insertEvent(observer, { startsAt: new Date(Date.now() + 86_400_000), seatsAvailable: 0 });
    eventIds.push(event.id);
    const path = '/api/waitlist';
    const bearer = { type: 'bearer' } as const;
    const list = () => request(app).get(path).auth(user.accessToken, bearer);
    expect((await list()).status).toBe(200);
    const join = () => request(app).post(`${path}/${event.id}`).auth(user.accessToken, bearer).then((result) => result);
    return { event, list, join };
  }

  it('stores one membership when both requests reach the same event concurrently', async () => {
    const { event, list, join } = await fixture();
    const pid = await lockEventRow(locker, event.id);
    const attempts = [join(), join()];
    pending.push(...attempts);
    await waitForSessionsWaitingBehind(observer, pid, 2);
    await locker.query('COMMIT');
    expect((await Promise.all(attempts)).map((result) => result.status).sort()).toEqual([200, 201]);
    expect((await list()).body).toEqual([expect.objectContaining({ id: event.id, seatsAvailable: 0 })]);
    expect(await readInventory(observer, event.id)).toEqual({ capacity: 0, seatsAvailable: 0 });
  });

  it('rejects a join that waits on the event row past its start', async () => {
    const { event, list, join } = await fixture();
    await observer.query("UPDATE events SET starts_at = clock_timestamp() + interval '1 second' WHERE id = $1", [event.id]);
    const pid = await lockEventRow(locker, event.id);
    const attempt = join();
    pending.push(attempt);
    await waitForSessionsWaitingBehind(observer, pid, 1);
    await waitUntil(async () => {
      const { rows } = await observer.query('SELECT starts_at <= clock_timestamp() AS started FROM events WHERE id = $1', [event.id]);
      return rows[0]?.started === true;
    }, 2_000, 'the event to start');
    await locker.query('COMMIT');
    const rejected = await attempt;
    expect(rejected.status).toBe(409);
    expect(rejected.body.error.code).toBe('EVENT_ALREADY_STARTED');
    expect((await list()).body).toEqual([]);
  });
});
