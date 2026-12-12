import type { Event } from '../events/event.service.js';

export type WaitlistEntry = Event & { joinedAt: Date };
export type WaitlistJoin = 'joined' | 'already_joined' | 'missing' | 'started' | 'available';

export interface WaitlistRepository {
  list(userId: string): Promise<WaitlistEntry[]>;
  join(userId: string, eventId: string): Promise<WaitlistJoin>;
  leave(userId: string, eventId: string): Promise<void>;
}
