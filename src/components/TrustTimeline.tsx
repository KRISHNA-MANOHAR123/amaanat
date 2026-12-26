import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  FilePlus2,
  History,
  Lock,
  QrCode,
  RefreshCw,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import type { WitnessRecord } from '../lib/crypto';
import type { TimelineEventItem } from '../lib/platform-types';
import type { TimelineEventType } from '../lib/validation';

interface TrustTimelineProps {
  records: WitnessRecord[];
  events: TimelineEventItem[];
  isSignedIn: boolean;
  loading?: boolean;
  onRefresh?: () => void;
}

const EVENT_LABELS: Record<TimelineEventType, string> = {
  record_created: 'Record created',
  record_sealed: 'Record sealed',
  proof_generated: 'Proof generated',
  record_verified: 'Record verified',
  new_version_submitted: 'New version submitted',
  guardian_acknowledgement_received: 'Guardian acknowledgement received',
  guardian_invitation_revoked: 'Guardian invitation revoked',
  verification_failed: 'Verification failed',
  offline_synced: 'Offline record synchronised',
};

function EventIcon({ type }: { type: TimelineEventType }) {
  switch (type) {
    case 'record_created':
      return <FilePlus2 className="h-3.5 w-3.5 text-[#475569]" aria-hidden="true" />;
    case 'record_sealed':
      return <Lock className="h-3.5 w-3.5 text-[#1d4ed8]" aria-hidden="true" />;
    case 'proof_generated':
      return <QrCode className="h-3.5 w-3.5 text-[#1d4ed8]" aria-hidden="true" />;
    case 'record_verified':
      return <CheckCircle2 className="h-3.5 w-3.5 text-[#1d4ed8]" aria-hidden="true" />;
    case 'guardian_acknowledgement_received':
      return <UserCheck className="h-3.5 w-3.5 text-[#1d4ed8]" aria-hidden="true" />;
    case 'verification_failed':
      return <ShieldAlert className="h-3.5 w-3.5 text-[#b45309]" aria-hidden="true" />;
    case 'new_version_submitted':
    case 'offline_synced':
    default:
      return <History className="h-3.5 w-3.5 text-[#475569]" aria-hidden="true" />;
  }
}

export function TrustTimeline({
  records,
  events,
  isSignedIn,
  loading,
  onRefresh,
}: TrustTimelineProps) {
  const [selectedRecord, setSelectedRecord] = useState<string>('ALL');
  const [selectedType, setSelectedType] = useState<string>('ALL');

  const filtered = useMemo(() => {
    return events.filter((ev) => {
      if (selectedRecord !== 'ALL' && ev.recordCode !== selectedRecord) return false;
      if (selectedType !== 'ALL' && ev.eventType !== selectedType) return false;
      return true;
    });
  }, [events, selectedRecord, selectedType]);

  const verifiedCount = filtered.filter((e) => e.source === 'verified').length;
  const simulatedCount = filtered.filter((e) => e.source === 'simulated').length;

  return (
    <section
      id="timeline"
      className="border-t border-[#0f172a]/12 bg-[#f8fafc] py-20 text-[#0f172a] lg:py-28"
    >
      <div className="mx-auto max-w-[1400px] px-6 lg:px-12">
        <div className="grid grid-cols-1 items-end gap-8 border-b border-[#0f172a]/12 pb-8 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#1d4ed8]">
              Trust Timeline · Append-Only Audit History
            </p>
            <h2 className="mt-3 font-serif text-[clamp(36px,4.8vw,64px)] font-normal leading-[0.98] tracking-[-0.03em] text-[#0f172a]">
              Every seal, check, and <em className="text-[#1d4ed8]">acknowledgement</em> in order.
            </h2>
            <p className="mt-3 max-w-2xl text-[14.5px] leading-relaxed text-[#475569]">
              Chronological lifecycle history for sealed records. Historical entries are append-only
              and cannot be edited or erased by regular users. Verified events are clearly separated
              from local demo simulations.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 lg:col-span-4 lg:justify-end">
            <div className="font-mono text-[11px] text-[#64748b] tabular-nums">
              <span className="text-[#1d4ed8]">{verifiedCount} verified</span>
              <span className="mx-2 text-[#0f172a]/25">·</span>
              <span className="text-[#b45309]">{simulatedCount} simulated</span>
            </div>
            {isSignedIn && onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                className="inline-flex h-9 items-center gap-1.5 border border-[#0f172a]/22 px-3 text-[12px] text-[#475569] transition-colors hover:border-[#1d4ed8] hover:text-[#0f172a] disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                Refresh
              </button>
            )}
          </div>
        </div>

        {/* Filters */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-b border-[#0f172a]/10 pb-5">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 font-mono text-[11px] text-[#64748b]">
              Record
              <select
                value={selectedRecord}
                onChange={(e) => setSelectedRecord(e.target.value)}
                className="h-9 border border-[#0f172a]/20 bg-[#ffffff] px-2.5 font-mono text-[11.5px] text-[#0f172a] focus:border-[#1d4ed8] focus:outline-none"
              >
                <option value="ALL">All records ({records.length})</option>
                {records.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.id} · {r.title.slice(0, 32)}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-2 font-mono text-[11px] text-[#64748b]">
              Event
              <select
                value={selectedType}
                onChange={(e) => setSelectedType(e.target.value)}
                className="h-9 border border-[#0f172a]/20 bg-[#ffffff] px-2.5 font-mono text-[11.5px] text-[#0f172a] focus:border-[#1d4ed8] focus:outline-none"
              >
                <option value="ALL">All event types</option>
                {(Object.keys(EVENT_LABELS) as TimelineEventType[]).map((key) => (
                  <option key={key} value={key}>
                    {EVENT_LABELS[key]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <p className="font-mono text-[11px] text-[#64748b]">
            {isSignedIn
              ? 'Persisted in append-only PostgreSQL timeline'
              : 'Guest Demo Mode · browser-only local timeline'}
          </p>
        </div>

        {/* Chronological Hairline List */}
        {filtered.length === 0 ? (
          <div className="mt-10 border border-[#0f172a]/12 bg-[#ffffff]/60 px-6 py-12 text-center">
            <Clock className="mx-auto h-6 w-6 text-[#64748b]" aria-hidden="true" />
            <p className="mt-3 font-serif text-xl text-[#0f172a]">No timeline events match this filter</p>
            <p className="mt-1 text-[13px] text-[#64748b]">
              Seal a record, generate a QR proof, verify integrity, or collect a guardian
              acknowledgement to populate the audit trail.
            </p>
          </div>
        ) : (
          <ol className="relative mt-8 space-y-0 border-l border-[#0f172a]/15 pl-6">
            {filtered.map((event) => {
              const isFailed = event.status === 'failed' || event.eventType === 'verification_failed';
              const isSimulated = event.source === 'simulated';
              const dt = new Date(event.createdAt);
              const formattedTime = Number.isNaN(dt.getTime())
                ? event.createdAt
                : dt.toLocaleString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  });

              return (
                <li
                  key={String(event.id)}
                  className="relative border-b border-[#0f172a]/10 py-5 last:border-b-0"
                >
                  <span
                    aria-hidden="true"
                    className={`absolute -left-[29px] top-6 h-2 w-2 ${
                      isFailed
                        ? 'bg-[#b45309]'
                        : isSimulated
                          ? 'bg-[#64748b]'
                          : 'bg-[#1d4ed8]'
                    }`}
                  />

                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <EventIcon type={event.eventType} />
                      <span className="font-mono text-[11.5px] font-medium text-[#0f172a] tabular-nums">
                        {event.recordCode}
                      </span>
                      <span className="text-[14.5px] font-medium text-[#0f172a]">
                        {EVENT_LABELS[event.eventType] ?? event.eventType}
                      </span>
                      <span
                        className={`font-mono text-[10.5px] uppercase tracking-[0.08em] ${
                          isFailed
                            ? 'text-[#b45309]'
                            : event.status === 'verified'
                              ? 'text-[#1d4ed8]'
                              : 'text-[#475569]'
                        }`}
                      >
                        · {event.status}
                      </span>
                      <span
                        className={`font-mono text-[10px] uppercase tracking-[0.08em] ${
                          isSimulated ? 'text-[#b45309]' : 'text-[#1d4ed8]'
                        }`}
                      >
                        [{isSimulated ? 'SIMULATED' : 'VERIFIED SOURCE'}]
                      </span>
                    </div>

                    <time
                      dateTime={event.createdAt}
                      className="font-mono text-[11px] text-[#64748b] tabular-nums"
                    >
                      {formattedTime}
                    </time>
                  </div>

                  <p className="mt-1.5 text-[13.5px] text-[#475569]">{event.detail}</p>
                  <p className="mt-1 font-mono text-[10.5px] text-[#64748b]">
                    Actor / Role: <span className="text-[#475569]">{event.actorRole}</span>
                  </p>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}

