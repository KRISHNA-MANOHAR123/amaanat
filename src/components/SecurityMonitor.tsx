import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { authFetch } from '../lib/firebase';
import { ScrollReveal } from './ScrollReveal';
import { SplitHeading } from './SplitHeading';

type EventType =
  | 'all'
  | 'auth_failure'
  | 'unauthorized_access'
  | 'rate_limited'
  | 'suspicious_upload'
  | 'invalid_proof'
  | 'integrity_failure'
  | 'waf_blocked'
  | 'admin_action';

interface SecurityEventRow {
  id: string;
  timestamp: string;
  type: Exclude<EventType, 'all'>;
  severity: 'low' | 'medium' | 'high';
  route: string;
  summary: string;
  actorRef: string;
  source: 'live' | 'simulated';
}

interface SecuritySummary {
  total: number;
  byType: Record<Exclude<EventType, 'all'>, number>;
  liveCount: number;
  simulatedCount: number;
  lastEventAt: string | null;
  storageMode: string;
}

const EVENT_LABELS: Record<Exclude<EventType, 'all'>, string> = {
  auth_failure: 'Failed auth',
  unauthorized_access: 'Unauthorized access',
  rate_limited: 'Rate limited',
  suspicious_upload: 'Suspicious upload',
  invalid_proof: 'Invalid proof',
  integrity_failure: 'Integrity mismatch',
  waf_blocked: 'Input filter blocked',
  admin_action: 'Admin action',
};

interface SecurityMonitorProps {
  userEmail: string | null;
}

export function SecurityMonitor({ userEmail }: SecurityMonitorProps) {
  const [summary, setSummary] = useState<SecuritySummary | null>(null);
  const [events, setEvents] = useState<SecurityEventRow[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminStatus, setAdminStatus] = useState<'idle' | 'loaded' | 'denied'>('idle');
  const [typeFilter, setTypeFilter] = useState<EventType>('all');
  const [dateFilter, setDateFilter] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const sumRes = await fetch('/api/security-events/summary', { cache: 'no-store' });
      if (sumRes.ok) {
        const data = (await sumRes.json()) as SecuritySummary;
        setSummary(data);
      }

      if (userEmail) {
        const params = new URLSearchParams();
        if (typeFilter !== 'all') params.set('type', typeFilter);
        if (dateFilter) params.set('from', `${dateFilter}T00:00:00.000Z`);
        params.set('limit', '40');
        const adminRes = await authFetch(`/api/admin/security-events?${params.toString()}`);
        if (adminRes.ok) {
          const payload = (await adminRes.json()) as {
            summary: SecuritySummary;
            events: SecurityEventRow[];
          };
          setSummary(payload.summary);
          setEvents(payload.events);
          setIsAdmin(true);
          setAdminStatus('loaded');
        } else if (adminRes.status === 403 || adminRes.status === 401) {
          setIsAdmin(false);
          setEvents([]);
          setAdminStatus('denied');
        }
      } else {
        setIsAdmin(false);
        setEvents([]);
        setAdminStatus('idle');
      }
    } catch {
      setError('Could not fetch live security telemetry right now.');
    } finally {
      setLoading(false);
    }
  }, [userEmail, typeFilter, dateFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const cards: Array<{ key: Exclude<EventType, 'all'>; label: string }> = [
    { key: 'auth_failure', label: 'Failed auth' },
    { key: 'unauthorized_access', label: 'Unauthorized access' },
    { key: 'rate_limited', label: 'Rate limited' },
    { key: 'suspicious_upload', label: 'Suspicious uploads' },
    { key: 'invalid_proof', label: 'Invalid proofs' },
    { key: 'integrity_failure', label: 'Integrity failures' },
    { key: 'waf_blocked', label: 'Input filter blocks' },
    { key: 'admin_action', label: 'Admin actions' },
  ];

  return (
    <section
      id="monitoring"
      aria-label="Security monitoring dashboard"
      className="border-t border-[#0f172a]/12 bg-[#ffffff] text-[#0f172a]"
    >
      <div className="mx-auto max-w-[1400px] px-6 py-20 lg:px-12 lg:py-28">
        <div className="grid grid-cols-1 items-end gap-8 border-b border-[#0f172a]/12 pb-12 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <p className="font-mono text-[11px] tracking-[0.1em] text-[#1d4ed8]">
              Security operations
            </p>
            <SplitHeading
              as="h2"
              className="mt-4 font-serif text-[clamp(44px,6vw,92px)] font-normal leading-[0.94] tracking-[-0.035em] text-[#0f172a]"
              lines={[
                { text: 'Live backend' },
                { text: 'audit trail.', italic: true, className: 'text-[#1d4ed8]' },
              ]}
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 lg:col-span-4 lg:justify-end">
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="inline-flex h-10 items-center gap-2 border border-[#0f172a]/22 px-4 font-mono text-[11px] uppercase tracking-[0.06em] text-[#0f172a] transition-colors hover:border-[#1d4ed8] disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Refresh
            </button>
          </div>
        </div>

        {/* Public aggregate counters — zero PII, zero IPs */}
        <ScrollReveal variant="up" className="mt-10 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {cards.map((c) => {
            const count = summary?.byType[c.key] ?? 0;
            const alert = count > 0 && c.key !== 'admin_action';
            return (
              <div
                key={c.key}
                className="border border-[#0f172a]/12 bg-[#f8fafc] p-5"
              >
                <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#64748b]">
                  {c.label}
                </p>
                <p
                  className={`mt-2 font-serif text-4xl font-normal tabular-nums ${
                    alert ? 'text-[#b45309]' : 'text-[#0f172a]'
                  }`}
                >
                  {count}
                </p>
              </div>
            );
          })}
        </ScrollReveal>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-b border-[#0f172a]/12 pb-6 font-mono text-[11px] text-[#64748b]">
          <span>
            Live events: {summary?.liveCount ?? 0} · Simulated tests: {summary?.simulatedCount ?? 0}
          </span>
          <span>
            Storage: bounded process ring buffer (no raw IPs, emails, or tokens stored)
          </span>
        </div>

        {error && (
          <p role="alert" className="mt-4 font-mono text-[11px] text-[#b45309]">
            {error}
          </p>
        )}

        {/* Admin-restricted detailed event log */}
        <div className="mt-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              {isAdmin ? (
                <ShieldCheck className="h-4 w-4 text-[#1d4ed8]" aria-hidden="true" />
              ) : (
                <ShieldAlert className="h-4 w-4 text-[#64748b]" aria-hidden="true" />
              )}
              <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#475569]">
                {isAdmin
                  ? 'Administrator event log'
                  : 'Detailed logs require administrator authorization'}
              </p>
            </div>

            {isAdmin && (
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value as EventType)}
                  aria-label="Filter security events by type"
                  className="h-9 border border-[#0f172a]/20 bg-[#f8fafc] px-3 font-mono text-[11px] text-[#0f172a] focus:border-[#1d4ed8] focus:outline-none"
                >
                  <option value="all">All event types</option>
                  {Object.entries(EVENT_LABELS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value)}
                  aria-label="Filter events from date"
                  className="h-9 border border-[#0f172a]/20 bg-[#f8fafc] px-3 font-mono text-[11px] text-[#0f172a] focus:border-[#1d4ed8] focus:outline-none"
                />
              </div>
            )}
          </div>

          {!isAdmin ? (
            <div className="mt-4 border border-[#0f172a]/12 bg-[#f8fafc] p-6 text-[13.5px] leading-[1.65] text-[#475569]">
              {adminStatus === 'denied'
                ? 'Your signed-in account does not have administrator privileges. Aggregate counts above remain visible with zero user data exposed.'
                : 'Sign in with an account holding the server-side admin claim or listed in ADMIN_EMAILS to inspect timestamped event logs and filter by type or date.'}
            </div>
          ) : events.length === 0 ? (
            <div className="mt-4 border border-[#0f172a]/12 bg-[#f8fafc] p-6 font-mono text-[11px] text-[#64748b]">
              No matching security events recorded for the selected filters.
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto border border-[#0f172a]/12 bg-[#f8fafc]">
              <table className="w-full min-w-[700px] border-collapse text-left text-[12.5px]">
                <thead>
                  <tr className="border-b border-[#0f172a]/12 font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#64748b]">
                    <th className="px-4 py-3 font-normal">Timestamp (UTC)</th>
                    <th className="px-4 py-3 font-normal">Event</th>
                    <th className="px-4 py-3 font-normal">Source</th>
                    <th className="px-4 py-3 font-normal">Route</th>
                    <th className="px-4 py-3 font-normal">Summary</th>
                    <th className="px-4 py-3 font-normal">Ref</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#0f172a]/10">
                  {events.map((ev) => (
                    <tr key={ev.id}>
                      <td className="px-4 py-3 font-mono text-[11px] text-[#475569] whitespace-nowrap tabular-nums">
                        {ev.timestamp.replace('T', ' ').slice(0, 19)}
                      </td>
                      <td
                        className={`px-4 py-3 font-mono text-[11px] whitespace-nowrap ${
                          ev.severity === 'high' ? 'text-[#b45309]' : 'text-[#1d4ed8]'
                        }`}
                      >
                        {EVENT_LABELS[ev.type]}
                      </td>
                      <td className="px-4 py-3 font-mono text-[10.5px] text-[#64748b]">
                        {ev.source === 'simulated' ? 'Simulated' : 'Live'}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-[#475569]">
                        {ev.route}
                      </td>
                      <td className="px-4 py-3 text-[#0f172a]">{ev.summary}</td>
                      <td className="px-4 py-3 font-mono text-[10.5px] text-[#64748b] tabular-nums">
                        {ev.actorRef}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

