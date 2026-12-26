import React, { useEffect } from 'react';
import { X, Scale, Shield, FileText } from 'lucide-react';

export type LegalTab = 'legal' | 'privacy' | 'terms';

interface LegalPagesModalProps {
  open: boolean;
  activeTab: LegalTab;
  onTabChange: (tab: LegalTab) => void;
  onClose: () => void;
}

export const LegalPagesModal: React.FC<LegalPagesModalProps> = ({
  open,
  activeTab,
  onTabChange,
  onClose,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const tabs: { id: LegalTab; label: string; icon: React.ReactNode }[] = [
    { id: 'legal', label: 'Legal notice', icon: <Scale className="w-4 h-4" /> },
    { id: 'privacy', label: 'Privacy Policy', icon: <Shield className="w-4 h-4" /> },
    { id: 'terms', label: 'Terms of Use', icon: <FileText className="w-4 h-4" /> },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Legal notice, Privacy Policy, and Terms of Use"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[85vh] overflow-hidden rounded-xl border border-[#0f172a]/15 bg-[#ffffff] text-[#0f172a] shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#0f172a]/10 px-6 py-4">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#1d4ed8]">
              Public Demo Policies
            </p>
            <h2 className="font-display text-2xl font-normal text-[#0f172a] mt-0.5">
              {activeTab === 'legal'
                ? 'Legal notice'
                : activeTab === 'privacy'
                  ? 'Privacy Policy'
                  : 'Terms of Use'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close legal dialog"
            className="p-2 rounded-lg text-[#0f172a]/65 hover:text-[#0f172a] hover:bg-[#f1f5f9] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex gap-1 border-b border-[#0f172a]/10 px-6 py-2 bg-[#f8fafc]/60 overflow-x-auto">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm transition-colors whitespace-nowrap ${
                activeTab === tab.id
                  ? 'bg-[#f1f5f9] text-[#0f172a] border border-[#1d4ed8]/35'
                  : 'text-[#0f172a]/65 hover:text-[#0f172a] border border-transparent'
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>

        <div className="overflow-y-auto px-6 py-6 space-y-5 text-sm leading-relaxed text-[#0f172a]/80">
          {activeTab === 'legal' && (
            <>
              <div className="rounded-lg border border-[#b45309]/35 bg-[#b45309]/10 p-4 text-[#0f172a]">
                Amaanat is a hackathon technology demonstration running on fictional sample data and
                public testnets. Do not upload real identity documents, wills, financial records,
                or legal contracts.
              </div>
              <section className="space-y-2">
                <h3 className="font-display text-lg text-[#0f172a]">What Amaanat does</h3>
                <p>
                  Amaanat creates a tamper-evident cryptographic fingerprint (a salted SHA-256
                  commitment) of a record. It can help show that the record existed at a given time
                  and was not modified afterward. It may serve as supporting evidence alongside
                  official records.
                </p>
              </section>
              <section className="space-y-2">
                <h3 className="font-display text-lg text-[#0f172a]">What Amaanat is NOT</h3>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>It is <strong>not</strong> a notarization service or government registry.</li>
                  <li>It does <strong>not</strong> replace a registered property deed, stamped agreement, or legal will.</li>
                  <li>It does <strong>not</strong> provide legal advice, identity verification, or an insurance product.</li>
                  <li>The relief escrow demonstration uses no real money and runs only with simulated or testnet funds.</li>
                </ul>
              </section>
              <section className="space-y-2">
                <h3 className="font-display text-lg text-[#0f172a]">No warranties</h3>
                <p>
                  This demonstration is provided “as is” for educational and evaluation purposes.
                  Smart contracts shown in the repository are experimental and have not undergone a
                  formal independent security audit.
                </p>
              </section>
            </>
          )}

          {activeTab === 'privacy' && (
            <>
              <p className="text-xs font-mono uppercase tracking-[0.16em] text-[#1d4ed8]">
                Aligned with the Digital Personal Data Protection (DPDP) Act, 2023 principles
              </p>
              <section className="space-y-2">
                <h3 className="font-display text-lg text-[#0f172a]">1. Who runs this demo</h3>
                <p>
                  This hackathon demo is maintained by the Amaanat project team. For privacy
                  requests, deletion inquiries, or security reports, contact:{' '}
                  <span className="font-mono text-[#b45309]">krishnamanohar5708@gmail.com</span>.
                </p>
              </section>
              <section className="space-y-2">
                <h3 className="font-display text-lg text-[#0f172a]">2. What we collect</h3>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>
                    <strong>Guest demo mode:</strong> Nothing is sent to our server. Sample records
                    are stored unencrypted in your browser&apos;s localStorage/IndexedDB for local
                    demonstration only—do not enter real sensitive information on shared devices.
                  </li>
                  <li>
                    <strong>Google sign-in (optional):</strong> Your basic account identifier
                    (Firebase UID and email) is used only to authenticate your private demo vault
                    session.
                  </li>
                  <li>
                    <strong>Sealed sample records (signed in):</strong> Record fields (title,
                    district, summary, initials, and salt) are encrypted at rest in PostgreSQL with
                    a <strong>server-managed AES-256-GCM key</strong> (AAD-bound to your account and
                    record code). Because the server holds the encryption key, this is
                    operator-decryptable encryption at rest—not end-to-end client-held encryption.
                    Raw attached files are hashed locally in your browser and never uploaded. Only
                    the salted SHA-256 commitment hash is ever prepared for optional testnet
                    anchoring—never raw text, salt, or file names.
                  </li>
                  <li>
                    <strong>Voice/video notes:</strong> Recording stays strictly on your device in
                    browser memory and is never uploaded.
                  </li>
                </ul>
              </section>
              <section className="space-y-2">
                <h3 className="font-display text-lg text-[#0f172a]">3. Why we process it & consent</h3>
                <p>
                  We process sign-in and sample record data solely to run this interactive demo
                  after you explicitly confirm “I understand how my data is used.” You must be 18
                  years or older to sign in or submit data.
                </p>
              </section>
              <section className="space-y-2">
                <h3 className="font-display text-lg text-[#0f172a]">4. Retention & your right to delete</h3>
                <p>
                  Signed-in users can permanently delete all account-linked records from our
                  database at any time using the <strong>“Delete my data”</strong> button inside
                  the vault account controls. Please note that if you explicitly send a salted
                  SHA-256 commitment to a public blockchain testnet, that on-chain commitment cannot
                  be erased—however, it contains no personal text, no salt, and no file name.
                </p>
              </section>
              <section className="space-y-2">
                <h3 className="font-display text-lg text-[#0f172a]">5. Security & grievance contact</h3>
                <p>
                  We do not log request bodies, authentication tokens, decrypted records, or file
                  names. To exercise DPDP Act data rights or report a concern, email{' '}
                  <span className="font-mono text-[#b45309]">krishnamanohar5708@gmail.com</span>.
                </p>
              </section>
            </>
          )}

          {activeTab === 'terms' && (
            <>
              <section className="space-y-2">
                <h3 className="font-display text-lg text-[#0f172a]">1. Demo-only purpose</h3>
                <p>
                  Amaanat is an open-source hackathon prototype demonstrating cryptographic hashing,
                  Merkle proofs, guardian quorum diagrams, and testnet escrow logic.
                </p>
              </section>
              <section className="space-y-2">
                <h3 className="font-display text-lg text-[#0f172a]">2. Age requirement (18+)</h3>
                <p>
                  You confirm that you are at least 18 years old before signing in with Google,
                  connecting a wallet, or recording browser-only audio/video notes.
                </p>
              </section>
              <section className="space-y-2">
                <h3 className="font-display text-lg text-[#0f172a]">3. Acceptable use</h3>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>Do not upload real government IDs, Aadhaar numbers, legal wills, contracts, bank details, or private personal data.</li>
                  <li>Use only fictional titles such as “Sample record 001”.</li>
                  <li>Do not send real funds to any demonstration contract address.</li>
                </ul>
              </section>
              <section className="space-y-2">
                <h3 className="font-display text-lg text-[#0f172a]">4. Testnet immutability & liability</h3>
                <p>
                  Transactions you sign in your wallet go directly to a public testnet and cannot be
                  reversed by us. The authors provide no guarantee of uptime, accuracy, legal
                  enforceability, or security audit clearance, and accept no liability for misuse of
                  real personal data or funds in this demo.
                </p>
              </section>
            </>
          )}
        </div>

        <div className="border-t border-[#0f172a]/10 px-6 py-3 flex items-center justify-between bg-[#f8fafc]/60">
          <span className="font-mono text-[11px] text-[#0f172a]/50">
            Contact: krishnamanohar5708@gmail.com · Demo on testnet
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-[#0f172a] text-[#f8fafc] text-sm font-medium hover:bg-[#b45309] transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

