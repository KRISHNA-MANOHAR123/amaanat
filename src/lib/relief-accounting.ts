/**
 * Pure accounting reconciliation helper for the Relief Transparency Dashboard.
 * Matches AmaanatReliefEscrow.getAccountingSummary():
 *   contractBalance = max(0, totalDonations - totalClaimed - totalRefunded)
 *   claimWindowOpen = disasterTriggered !== false && (claimDeadline == null || claimDeadline <= 0 || nowUnix < claimDeadline)
 *   outstandingReserved = claimWindowOpen ? max(0, totalReserved - totalClaimed) : 0
 *   availableBalance = max(0, contractBalance - outstandingReserved)
 */
export function computeReliefAccounting(params: {
  totalDonations: number;
  totalReserved: number;
  totalClaimed: number;
  totalRefunded: number;
  disasterTriggered?: boolean;
  claimDeadline?: number;
  nowUnix?: number;
}) {
  const contractBalance = Math.max(
    0,
    params.totalDonations - params.totalClaimed - params.totalRefunded
  );
  const nowSec = params.nowUnix ?? Math.floor(Date.now() / 1000);
  const claimWindowOpen =
    params.disasterTriggered !== false &&
    (!params.claimDeadline || params.claimDeadline <= 0 || nowSec < params.claimDeadline);
  const outstandingReserved = claimWindowOpen
    ? Math.max(0, params.totalReserved - params.totalClaimed)
    : 0;
  const availableBalance = Math.max(0, contractBalance - outstandingReserved);
  return {
    totalDonations: params.totalDonations,
    totalReserved: params.totalReserved,
    totalClaimed: params.totalClaimed,
    totalRefunded: params.totalRefunded,
    contractBalance,
    outstandingReserved,
    availableBalance,
  };
}

