import { ShareModel } from '../models/Share.js';

/**
 * Background maintenance task to mark time-expired shares as 'expired'.
 * Note: Authorization in the Policy Engine checks expiresAt on every request
 * and never relies on this sweep having executed.
 */
export async function sweepExpiredShares(now = new Date()): Promise<number> {
  const result = await ShareModel.updateMany(
    {
      status: 'active',
      expiresAt: { $lte: now },
    },
    {
      $set: { status: 'expired' },
    },
  );
  return result.modifiedCount ?? 0;
}

export function startExpiryCleanupJob(intervalMs = 60_000): NodeJS.Timeout {
  const timer = setInterval(() => {
    void sweepExpiredShares().catch((err) => {
      console.error('[ExpiryCleanup] Sweep failed:', err);
    });
  }, intervalMs);
  timer.unref();
  return timer;
}
