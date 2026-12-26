import { Request, Response, type Express } from 'express';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import { appendTimelineEventForUid, getRecordByCodeForUid, listTimelineEventsForUid } from '../../db/users.ts';
import { isValidRecordCode, validateTimelineEventInput } from '../../lib/validation.ts';

export function registerTimelineRoutes(app: Express): void {
  /* =========================== FEATURE 1: TRUST TIMELINE (APPEND-ONLY) =========================== */
  app.get('/api/timeline', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user!.uid;
      const recordCode =
        typeof req.query.recordCode === 'string' && isValidRecordCode(req.query.recordCode)
          ? req.query.recordCode
          : undefined;
      const events = await listTimelineEventsForUid(uid, recordCode);
      res.json({ events });
    } catch {
      res.status(500).json({ error: 'Unable to load trust timeline right now.' });
    }
  });

  app.post('/api/timeline', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const validation = validateTimelineEventInput(req.body);
      if (!validation.ok || !validation.data) {
        res.status(400).json({
          error: 'Invalid timeline event.',
          fieldErrors: validation.errors,
        });
        return;
      }
      const d = validation.data;
      const ownsRecord = await getRecordByCodeForUid(uid, d.recordCode);
      if (!ownsRecord) {
        res.status(404).json({ error: 'Record not found in your vault.' });
        return;
      }
      // AMA-17: Never allow clients to forge server-verified timeline entries directly
      const event = await appendTimelineEventForUid(uid, email, {
        ...d,
        source: 'simulated',
        status: d.status === 'verified' ? 'recorded' : d.status,
      });
      res.status(201).json({ event });
    } catch {
      res.status(500).json({ error: 'Unable to append timeline event right now.' });
    }
  });

  // Explicitly block mutations/deletions of historical timeline entries
  app.all('/api/timeline/:id', requireAuth, (_req: Request, res: Response) => {
    res.status(405).json({
      error: 'Trust timeline is append-only. Historical events cannot be modified or deleted.',
    });
  });
}
