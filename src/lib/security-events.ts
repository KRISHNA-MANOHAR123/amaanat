import crypto from 'crypto';

export type SecurityEventType =
  | 'auth_failure'
  | 'unauthorized_access'
  | 'rate_limited'
  | 'suspicious_upload'
  | 'invalid_proof'
  | 'integrity_failure'
  | 'waf_blocked'
  | 'admin_action';

export type SecurityEventSeverity = 'low' | 'medium' | 'high';

export interface SecurityEvent {
  id: string;
  timestamp: string;
  type: SecurityEventType;
  severity: SecurityEventSeverity;
  route: string;
  summary: string;
  /** Non-sensitive hashed actor/client reference (never raw IP, token, or email). */
  actorRef: string;
  source: 'live' | 'simulated';
}

const MAX_EVENTS = 1000;
const events: SecurityEvent[] = [];

function hashRef(raw: string): string {
  if (!raw) return 'anonymous';
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 10);
}

/**
 * Records a sanitized security event in a bounded process-local ring buffer.
 * Never store passwords, full tokens, encryption keys, record contents, or raw PII.
 */
export function logSecurityEvent(input: {
  type: SecurityEventType;
  severity: SecurityEventSeverity;
  route: string;
  summary: string;
  actorHint?: string;
  source?: 'live' | 'simulated';
}): SecurityEvent {
  const safeRoute = input.route.replace(/[^a-zA-Z0-9/_:-]/g, '').slice(0, 80) || '/';
  const safeSummary = input.summary.replace(/[\r\n\t]+/g, ' ').slice(0, 220);
  const entry: SecurityEvent = {
    id: `SEC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    timestamp: new Date().toISOString(),
    type: input.type,
    severity: input.severity,
    route: safeRoute,
    summary: safeSummary,
    actorRef: hashRef(input.actorHint ?? ''),
    source: input.source ?? 'live',
  };

  events.unshift(entry);
  if (events.length > MAX_EVENTS) {
    events.length = MAX_EVENTS;
  }
  return entry;
}

export function querySecurityEvents(filters?: {
  type?: SecurityEventType | 'all';
  fromIso?: string;
  toIso?: string;
  limit?: number;
}): SecurityEvent[] {
  const fromMs = filters?.fromIso ? Date.parse(filters.fromIso) : NaN;
  const toMs = filters?.toIso ? Date.parse(filters.toIso) : NaN;
  const limit = Math.min(200, Math.max(1, filters?.limit ?? 50));

  return events
    .filter((ev) => {
      if (filters?.type && filters.type !== 'all' && ev.type !== filters.type) {
        return false;
      }
      const ts = Date.parse(ev.timestamp);
      if (Number.isFinite(fromMs) && ts < fromMs) return false;
      if (Number.isFinite(toMs) && ts > toMs) return false;
      return true;
    })
    .slice(0, limit);
}

export function getSecurityEventSummary(): {
  total: number;
  byType: Record<SecurityEventType, number>;
  liveCount: number;
  simulatedCount: number;
  lastEventAt: string | null;
  storageMode: 'process-memory-ring-buffer';
} {
  const byType: Record<SecurityEventType, number> = {
    auth_failure: 0,
    unauthorized_access: 0,
    rate_limited: 0,
    suspicious_upload: 0,
    invalid_proof: 0,
    integrity_failure: 0,
    waf_blocked: 0,
    admin_action: 0,
  };
  let liveCount = 0;
  let simulatedCount = 0;

  for (const ev of events) {
    byType[ev.type] = (byType[ev.type] ?? 0) + 1;
    if (ev.source === 'simulated') simulatedCount += 1;
    else liveCount += 1;
  }

  return {
    total: events.length,
    byType,
    liveCount,
    simulatedCount,
    lastEventAt: events[0]?.timestamp ?? null,
    storageMode: 'process-memory-ring-buffer',
  };
}

export function clearSecurityEventsForTests(): void {
  events.length = 0;
}

