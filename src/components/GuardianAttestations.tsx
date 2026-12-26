import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Copy,
  Plus,
  ShieldOff,
  UserCheck,
  Users,
} from 'lucide-react';
import type { WitnessRecord } from '../lib/crypto';
import type { GuardianAttestationItem } from '../lib/platform-types';
import { ALLOWED_GUARDIAN_ROLES, type GuardianRole } from '../lib/validation';

interface GuardianAttestationsProps {
  records: WitnessRecord[];
  attestations: GuardianAttestationItem[];
  isSignedIn: boolean;
  busy?: boolean;
  error?: string | null;
  onCreateAttestation: (input: {
    recordCode: string;
    commitmentHash: string;
    guardianLabel: string;
    guardianRole: GuardianRole;
    guardianContactHint?: string;
    expiresInDays: number;
  }) => Promise<boolean>;
  onAcknowledge: (id: string | number, note?: string) => Promise<void>;
  onRevoke: (id: string | number) => Promise<void>;
}

export function GuardianAttestations({
  records,
  attestations,
  isSignedIn,
  busy,
  error,
  onCreateAttestation,
  onAcknowledge,
  onRevoke,
}: GuardianAttestationsProps) {
  const [selectedRecordCode, setSelectedRecordCode] = useState<string>(records[0]?.id ?? '');
  const [guardianLabel, setGuardianLabel] = useState('');
  const [guardianRole, setGuardianRole] = useState<GuardianRole>('Teacher');
  const [contactHint, setContactHint] = useState('');
  const [expiresInDays, setExpiresInDays] = useState(14);
  const [ackNote, setAckNote] = useState<Record<string, string>>({});
  const [formNotice, setFormNotice] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | number | null>(null);

  const activeRecordCode =
    records.some((r) => r.id === selectedRecordCode) ? selectedRecordCode : records[0]?.id ?? '';
  const activeRecord = records.find((r) => r.id === activeRecordCode) ?? null;

  const recordAttestations = useMemo(
    () => attestations.filter((a) => !activeRecordCode || a.recordCode === activeRecordCode),
    [attestations, activeRecordCode]
  );

  const activeNonRevoked = recordAttestations.filter((a) => a.status !== 'revoked');
  const totalRequired = activeNonRevoked.length;
  const completedCount = activeNonRevoked.filter((a) => a.status === 'acknowledged').length;
  const pendingCount = activeNonRevoked.filter((a) => a.status === 'pending').length;
  const expiredCount = activeNonRevoked.filter((a) => a.status === 'expired').length;

  const finalStatus =
    totalRequired === 0
      ? 'No reviewers assigned yet'
      : completedCount === totalRequired
        ? 'All required participants acknowledged'
        : pendingCount > 0
          ? `Awaiting ${pendingCount} acknowledgement${pendingCount === 1 ? '' : 's'}`
          : 'Incomplete (expired invitation)';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormNotice(null);
    if (!activeRecord) {
      setFormNotice('Seal at least one record before assigning guardians.');
      return;
    }
    if (guardianLabel.trim().length < 2) {
      setFormNotice('Enter a participant name or label (at least 2 characters).');
      return;
    }
    const ok = await onCreateAttestation({
      recordCode: activeRecord.id,
      commitmentHash: activeRecord.sealedCommitmentHash,
      guardianLabel: guardianLabel.trim(),
      guardianRole,
      guardianContactHint: contactHint.trim() || undefined,
      expiresInDays,
    });
    if (ok) {
      setGuardianLabel('');
      setContactHint('');
      setFormNotice('Guardian acknowledgement invitation created.');
    }
  };

  const handleLoadLabPreset = async () => {
    if (!activeRecord) return;
    setFormNotice(null);
    const preset: Array<{ label: string; role: GuardianRole }> = [
      { label: 'M. Sharma', role: 'Teacher' },
      { label: 'R. Patel', role: 'Lab Assistant' },
      { label: 'S. Nair', role: 'Administrator' },
    ];
    let added = 0;
    for (const item of preset) {
      const exists = recordAttestations.some(
        (a) =>
          a.guardianLabel.toLowerCase() === item.label.toLowerCase() &&
          a.guardianRole === item.role
      );
      if (!exists) {
        const ok = await onCreateAttestation({
          recordCode: activeRecord.id,
          commitmentHash: activeRecord.sealedCommitmentHash,
          guardianLabel: item.label,
          guardianRole: item.role,
          expiresInDays: 14,
        });
        if (ok) added += 1;
      }
    }
    setFormNotice(
      added > 0
        ? `Added ${added} sample institutional reviewers (Teacher, Lab Assistant, Administrator).`
        : 'Sample reviewers are already assigned to this record.'
    );
  };

  const handleCopyInvite = async (item: GuardianAttestationItem) => {
    try {
      const url = `${window.location.origin}/?attest=${encodeURIComponent(item.inviteToken)}`;
      await navigator.clipboard.writeText(url);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <section
      id="attestations"
      className="border-t border-[#0f172a]/12 bg-[#ffffff] py-20 text-[#0f172a] lg:py-28"
    >
      <div className="mx-auto max-w-[1400px] px-6 lg:px-12">
        <div className="grid grid-cols-1 items-end gap-8 border-b border-[#0f172a]/12 pb-8 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#1d4ed8]">
              Multi-Guardian Attestation · Shared Record Acknowledgement
            </p>
            <h2 className="mt-3 font-serif text-[clamp(36px,4.8vw,64px)] font-normal leading-[0.98] tracking-[-0.03em]">
              Shared review, <em className="text-[#1d4ed8]">timestamped</em> per role.
            </h2>
            <p className="mt-3 max-w-2xl text-[14.5px] leading-relaxed text-[#475569]">
              Assign multiple reviewers—such as a Teacher, Lab Assistant, and Administrator—to
              independently acknowledge a sealed record commitment. Separate from 2-of-3
              cryptographic key recovery.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 lg:col-span-4 lg:justify-end">
            <button
              type="button"
              disabled={!activeRecord || busy}
              onClick={() => void handleLoadLabPreset()}
              className="inline-flex h-10 items-center gap-1.5 border border-[#1d4ed8]/55 px-4 text-[12.5px] text-[#1d4ed8] transition-colors hover:bg-[#1d4ed8] hover:text-white disabled:opacity-50 cursor-pointer"
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              Add sample 3-role review panel
            </button>
          </div>
        </div>

        {/* Conceptual & Epistemic Boundary Notice */}
        <div className="mt-6 flex items-start gap-3 border border-[#b45309]/30 bg-[#f8fafc]/80 px-4 py-3 text-[12.5px] text-[#475569]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#b45309]" aria-hidden="true" />
          <p>
            <strong className="font-medium text-[#0f172a]">Scope boundary:</strong> An
            acknowledgement proves only that the specified participant reviewed and acknowledged
            this cryptographic commitment at the recorded time—it does not independently prove the
            factual truth of the underlying document. Record attestation is separate from 2-of-3
            key recovery.
          </p>
        </div>

        {/* Summary Strip */}
        <div className="mt-8 grid grid-cols-2 gap-6 border-y border-[#0f172a]/12 py-6 md:grid-cols-4">
          <div>
            <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#64748b]">
              Required Guardians
            </p>
            <p className="mt-1 font-serif text-3xl text-[#0f172a] tabular-nums">{totalRequired}</p>
          </div>
          <div>
            <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#1d4ed8]">
              Completed
            </p>
            <p className="mt-1 font-serif text-3xl text-[#1d4ed8] tabular-nums">{completedCount}</p>
          </div>
          <div>
            <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#b45309]">
              Pending {expiredCount > 0 ? `/ ${expiredCount} Expired` : ''}
            </p>
            <p className="mt-1 font-serif text-3xl text-[#b45309] tabular-nums">{pendingCount}</p>
          </div>
          <div>
            <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#64748b]">
              Final Attestation Status
            </p>
            <p
              className={`mt-2 text-[14px] font-medium ${
                totalRequired > 0 && completedCount === totalRequired
                  ? 'text-[#1d4ed8]'
                  : 'text-[#0f172a]'
              }`}
            >
              {finalStatus}
            </p>
          </div>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Left: Invite / Assign Form */}
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="space-y-4 border border-[#0f172a]/14 bg-[#f8fafc] p-6 lg:col-span-5"
          >
            <h3 className="font-serif text-2xl font-normal text-[#0f172a]">
              Assign reviewer / guardian
            </h3>
            <p className="font-mono text-[11px] text-[#64748b]">
              {isSignedIn
                ? 'Saved to PostgreSQL with unique participant/role constraint & expiry.'
                : 'Guest Demo Mode · simulated locally in browser (no server writes).'}
            </p>

            <div>
              <label htmlFor="att-record" className="block font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#64748b]">
                Sealed Record
              </label>
              <select
                id="att-record"
                value={activeRecordCode}
                onChange={(e) => setSelectedRecordCode(e.target.value)}
                className="mt-1.5 h-10 w-full border border-[#0f172a]/20 bg-[#ffffff] px-3 font-mono text-[12px] text-[#0f172a] focus:border-[#1d4ed8] focus:outline-none"
              >
                {records.length === 0 && <option value="">No sealed records</option>}
                {records.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.id} · {r.title.slice(0, 38)}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="att-label" className="block font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#64748b]">
                  Participant Name / ID
                </label>
                <input
                  id="att-label"
                  type="text"
                  required
                  value={guardianLabel}
                  onChange={(e) => setGuardianLabel(e.target.value)}
                  placeholder="e.g. A. Verma"
                  className="mt-1.5 h-10 w-full border border-[#0f172a]/20 bg-[#ffffff] px-3 text-[13.5px] text-[#0f172a] placeholder:text-[#64748b] focus:border-[#1d4ed8] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="att-role" className="block font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#64748b]">
                  Reviewer Role
                </label>
                <select
                  id="att-role"
                  value={guardianRole}
                  onChange={(e) => setGuardianRole(e.target.value as GuardianRole)}
                  className="mt-1.5 h-10 w-full border border-[#0f172a]/20 bg-[#ffffff] px-3 text-[13px] text-[#0f172a] focus:border-[#1d4ed8] focus:outline-none"
                >
                  {ALLOWED_GUARDIAN_ROLES.map((role) => (
                    <option key={role} value={role}>
                      {role}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="att-contact" className="block font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#64748b]">
                  Department / Hint (optional)
                </label>
                <input
                  id="att-contact"
                  type="text"
                  value={contactHint}
                  onChange={(e) => setContactHint(e.target.value)}
                  placeholder="e.g. Physics Lab"
                  className="mt-1.5 h-10 w-full border border-[#0f172a]/20 bg-[#ffffff] px-3 text-[13px] text-[#0f172a] placeholder:text-[#64748b] focus:border-[#1d4ed8] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="att-expiry" className="block font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#64748b]">
                  Invitation Expiry (days)
                </label>
                <input
                  id="att-expiry"
                  type="number"
                  min={1}
                  max={90}
                  value={expiresInDays}
                  onChange={(e) => setExpiresInDays(Number(e.target.value) || 14)}
                  className="mt-1.5 h-10 w-full border border-[#0f172a]/20 bg-[#ffffff] px-3 font-mono text-[13px] text-[#0f172a] focus:border-[#1d4ed8] focus:outline-none"
                />
              </div>
            </div>

            {(formNotice || error) && (
              <p
                role="status"
                className={`font-mono text-[11px] ${error ? 'text-[#b45309]' : 'text-[#1d4ed8]'}`}
              >
                {error || formNotice}
              </p>
            )}

            <button
              type="submit"
              disabled={!activeRecord || busy}
              className="inline-flex h-10 w-full items-center justify-center gap-2 bg-[#1d4ed8] px-4 text-[13px] font-medium text-white hover:bg-[#0f172a] disabled:opacity-50 cursor-pointer"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Invite guardian to acknowledge
            </button>
          </form>

          {/* Right: Attestation Roster */}
          <div className="lg:col-span-7">
            {recordAttestations.length === 0 ? (
              <div className="flex h-full min-h-[260px] flex-col items-center justify-center border border-[#0f172a]/12 bg-[#f8fafc]/60 p-8 text-center">
                <UserCheck className="h-6 w-6 text-[#64748b]" aria-hidden="true" />
                <p className="mt-3 font-serif text-xl text-[#0f172a]">
                  No guardians assigned to {activeRecordCode || 'this record'}
                </p>
                <p className="mt-1 max-w-md text-[13px] text-[#64748b]">
                  Assign individual reviewers on the left or click &ldquo;Add sample 3-role review
                  panel&rdquo; to test multi-party acknowledgement.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#0f172a]/12 border border-[#0f172a]/14 bg-[#f8fafc]">
                {recordAttestations.map((item) => {
                  const key = String(item.id);
                  const isPending = item.status === 'pending';
                  const isAcked = item.status === 'acknowledged';
                  const isRevoked = item.status === 'revoked';
                  const isExpired = item.status === 'expired';

                  return (
                    <div key={key} className="p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-[15px] font-medium text-[#0f172a]">
                              {item.guardianLabel}
                            </p>
                            <span className="font-mono text-[11px] text-[#1d4ed8]">
                              · {item.guardianRole}
                            </span>
                            {item.guardianContactHint && (
                              <span className="font-mono text-[11px] text-[#64748b]">
                                ({item.guardianContactHint})
                              </span>
                            )}
                          </div>
                          <p className="mt-1 font-mono text-[11px] text-[#64748b] tabular-nums">
                            {item.recordCode} · commitment {item.commitmentHash.slice(0, 12)}… ·{' '}
                            <span className={item.source === 'simulated' ? 'text-[#b45309]' : 'text-[#1d4ed8]'}>
                              {item.source === 'simulated' ? 'DEMO SIMULATION' : 'VERIFIED'}
                            </span>
                          </p>
                        </div>

                        <div className="font-mono text-[11px] uppercase tracking-[0.08em]">
                          {isAcked && (
                            <span className="inline-flex items-center gap-1 text-[#1d4ed8]">
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              Acknowledged
                            </span>
                          )}
                          {isPending && (
                            <span className="inline-flex items-center gap-1 text-[#b45309]">
                              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                              Pending
                            </span>
                          )}
                          {isRevoked && (
                            <span className="inline-flex items-center gap-1 text-[#64748b]">
                              <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
                              Revoked
                            </span>
                          )}
                          {isExpired && (
                            <span className="text-[#b45309]">Expired</span>
                          )}
                        </div>
                      </div>

                      {isAcked && (
                        <div className="mt-3 border-t border-[#0f172a]/10 pt-2.5 text-[12.5px] text-[#475569]">
                          <p className="font-mono text-[11px] text-[#1d4ed8] tabular-nums">
                            Acknowledged at:{' '}
                            {item.acknowledgedAt
                              ? new Date(item.acknowledgedAt).toLocaleString('en-IN')
                              : 'Recorded'}
                          </p>
                          {item.note && <p className="mt-1">Note: &ldquo;{item.note}&rdquo;</p>}
                        </div>
                      )}

                      {isPending && (
                        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#0f172a]/10 pt-3">
                          {(item.source === 'simulated' || !isSignedIn) ? (
                            <>
                              <input
                                type="text"
                                value={ackNote[key] ?? ''}
                                onChange={(e) =>
                                  setAckNote((prev) => ({ ...prev, [key]: e.target.value }))
                                }
                                placeholder="Optional demo simulation note…"
                                className="h-9 min-w-[180px] flex-1 border border-[#0f172a]/20 bg-[#ffffff] px-2.5 text-[12.5px] text-[#0f172a] placeholder:text-[#64748b] focus:border-[#1d4ed8] focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void onAcknowledge(item.id, ackNote[key])}
                                className="inline-flex h-9 items-center gap-1.5 bg-[#b45309] px-3 text-[12px] font-medium text-white hover:bg-[#0f172a] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                Simulate acknowledgement
                              </button>
                            </>
                          ) : (
                            <p className="flex-1 text-[12px] text-[#475569]">
                              Awaiting independent guardian confirmation via single-use invite link — the guardian must sign in with a different verified email account (owner self-approval blocked).
                            </p>
                          )}
                          {isSignedIn && item.inviteToken && (
                            <button
                              type="button"
                              onClick={() => void handleCopyInvite(item)}
                              className="inline-flex h-9 items-center gap-1 border border-[#1d4ed8]/40 px-2.5 font-mono text-[11px] text-[#1d4ed8] hover:border-[#1d4ed8] hover:text-[#0f172a] cursor-pointer"
                            >
                              <Copy className="h-3 w-3" aria-hidden="true" />
                              {copiedId === item.id ? 'Copied' : 'Copy invite link'}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void onRevoke(item.id)}
                            className="inline-flex h-9 items-center border border-[#b45309]/40 px-2.5 font-mono text-[11px] text-[#b45309] hover:bg-[#b45309]/15 cursor-pointer"
                          >
                            Revoke
                          </button>
                        </div>
                      )}

                      {item.expiresAt && isPending && (
                        <p className="mt-2 font-mono text-[10.5px] text-[#64748b] tabular-nums">
                          Expires {new Date(item.expiresAt).toLocaleDateString('en-IN')}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

