import { and, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { timelineEvents, users } from './schema.ts';
import { type TimelineEventRow } from './shared.ts';
import { getOrCreateUser } from './records.ts';

export async function listTimelineEventsForUid(
  uid: string,
  recordCode?: string,
  limit = 150
): Promise<TimelineEventRow[]> {
  try {
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.uid, uid));
    if (!user) return [];

    const condition = recordCode
      ? and(eq(timelineEvents.userId, user.id), eq(timelineEvents.recordCode, recordCode))
      : eq(timelineEvents.userId, user.id);

    const rows = await db
      .select()
      .from(timelineEvents)
      .where(condition)
      .orderBy(desc(timelineEvents.createdAt), desc(timelineEvents.id))
      .limit(Math.min(Math.max(1, limit), 250));

    return rows.map((r) => ({
      id: r.id,
      recordCode: r.recordCode,
      eventType: r.eventType,
      status: r.status,
      actorRole: r.actorRole,
      source: r.source === 'simulated' ? 'simulated' : 'verified',
      detail: r.detail,
      createdAt: r.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error('Database list timeline failed.');
    throw new Error('Could not load trust timeline right now.', { cause: error });
  }
}

export async function appendTimelineEventForUid(
  uid: string,
  email: string,
  input: {
    recordCode: string;
    eventType: string;
    status: string;
    actorRole: string;
    source: 'verified' | 'simulated';
    detail: string;
  }
): Promise<TimelineEventRow> {
  try {
    const user = await getOrCreateUser(uid, email);
    const [inserted] = await db
      .insert(timelineEvents)
      .values({
        userId: user.id,
        recordCode: input.recordCode,
        eventType: input.eventType,
        status: input.status,
        actorRole: input.actorRole,
        source: input.source,
        detail: input.detail,
      })
      .returning();

    return {
      id: inserted.id,
      recordCode: inserted.recordCode,
      eventType: inserted.eventType,
      status: inserted.status,
      actorRole: inserted.actorRole,
      source: inserted.source === 'simulated' ? 'simulated' : 'verified',
      detail: inserted.detail,
      createdAt: inserted.createdAt.toISOString(),
    };
  } catch (error) {
    console.error('Database append timeline event failed.');
    throw new Error('Could not append timeline event.', { cause: error });
  }
}

/* =========================== QR PROOF VERIFICATION TOKENS =========================== */

export class QrProofRootMismatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QrProofRootMismatchError';
  }
}
