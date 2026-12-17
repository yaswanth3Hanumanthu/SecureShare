import mongoose from 'mongoose';
import { AccessLogModel } from '../models/AccessLog.js';
import { FileModel } from '../models/File.js';
import { ShareModel } from '../models/Share.js';

export interface SecurityNotification {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  timestamp: string;
}

export async function getSecurityNotifications(userId: string): Promise<SecurityNotification[]> {
  const ownerObjectId = new mongoose.Types.ObjectId(userId);
  const now = new Date();
  const soonWindow = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const [lockedShares, expiringShares, alertLogs] = await Promise.all([
    ShareModel.find({
      ownerId: ownerObjectId,
      status: 'active',
      lockedUntil: { $gt: now },
    }).populate('fileId', 'originalFilename'),
    ShareModel.find({
      ownerId: ownerObjectId,
      status: 'active',
      expiresAt: { $gt: now, $lte: soonWindow },
      $or: [
        { maxDownloads: { $exists: false } },
        { maxDownloads: null },
        { $expr: { $lt: ['$downloadCount', '$maxDownloads'] } },
      ],
    })
      .limit(5)
      .populate('fileId', 'originalFilename'),
    AccessLogModel.find({
      ownerId: ownerObjectId,
      $or: [
        { result: 'denied' },
        { eventType: 'integrity_failed' },
        { eventType: 'share_brute_force_locked' },
      ],
    })
      .sort({ timestamp: -1 })
      .limit(8)
      .populate('fileId', 'originalFilename'),
  ]);

  const notifications: SecurityNotification[] = [];

  for (const share of lockedShares) {
    const fileName =
      (share.fileId as unknown as { originalFilename?: string } | null)?.originalFilename ??
      'Shared file';
    notifications.push({
      id: `lock-${share._id}`,
      severity: 'critical',
      title: 'Brute-force protection triggered',
      message: `Share for "${fileName}" (Level ${share.securityLevel}) is temporarily locked after repeated wrong passwords.`,
      timestamp: (share.lockedUntil ?? share.updatedAt).toISOString(),
    });
  }

  for (const share of expiringShares) {
    const fileName =
      (share.fileId as unknown as { originalFilename?: string } | null)?.originalFilename ??
      'Shared file';
    notifications.push({
      id: `exp-${share._id}`,
      severity: 'warning',
      title: 'Share expiring within 24 hours',
      message: `"${fileName}" (Level ${share.securityLevel}) will expire automatically soon.`,
      timestamp: share.expiresAt ? share.expiresAt.toISOString() : now.toISOString(),
    });
  }

  for (const log of alertLogs) {
    const fileName =
      (log.fileId as unknown as { originalFilename?: string } | null)?.originalFilename ?? 'File';
    notifications.push({
      id: `log-${log._id}`,
      severity:
        log.eventType === 'integrity_failed' || log.eventType === 'share_brute_force_locked'
          ? 'critical'
          : 'info',
      title: log.eventType.replace(/_/g, ' '),
      message: `${fileName}: ${log.reason ? log.reason.replace(/_/g, ' ') : 'access event recorded'}`,
      timestamp: log.timestamp.toISOString(),
    });
  }

  return notifications.slice(0, 12);
}

export async function getDashboardOverview(userId: string) {
  const ownerObjectId = new mongoose.Types.ObjectId(userId);
  const now = new Date();
  const soonWindow = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const notExhaustedClause = {
    $or: [
      { maxDownloads: { $exists: false } },
      { maxDownloads: null },
      { $expr: { $lt: ['$downloadCount', '$maxDownloads'] } },
    ],
  };

  const notExpiredClause = {
    $or: [{ expiresAt: { $exists: false } }, { expiresAt: null }, { expiresAt: { $gt: now } }],
  };

  const [
    totalFiles,
    encryptedFiles,
    activeShares,
    expiringShares,
    recentFiles,
    recentShares,
    recentEvents,
  ] = await Promise.all([
    FileModel.countDocuments({ ownerId: ownerObjectId }),
    FileModel.countDocuments({ ownerId: ownerObjectId, encryptionStatus: 'aes-256-gcm' }),
    ShareModel.countDocuments({
      ownerId: ownerObjectId,
      status: 'active',
      $and: [notExpiredClause, notExhaustedClause],
    }),
    ShareModel.countDocuments({
      ownerId: ownerObjectId,
      status: 'active',
      expiresAt: { $gt: now, $lte: soonWindow },
      ...notExhaustedClause,
    }),
    FileModel.find({ ownerId: ownerObjectId }).sort({ createdAt: -1 }).limit(5),
    ShareModel.find({ ownerId: ownerObjectId })
      .select('+passwordHash')
      .sort({ createdAt: -1 })
      .limit(5)
      .populate('fileId', 'originalFilename fileSize mimeType encryptionStatus'),
    AccessLogModel.find({ ownerId: ownerObjectId })
      .sort({ timestamp: -1 })
      .limit(8)
      .populate('fileId', 'originalFilename'),
  ]);

  return {
    stats: {
      totalFiles,
      activeShares,
      encryptedFiles,
      expiringShares,
    },
    recentFiles: recentFiles.map((f) => f.toJSON()),
    recentShares: recentShares.map((s) => {
      const json = s.toJSON() as Record<string, unknown>;
      const isTimeExpired =
        s.status === 'expired' || Boolean(s.expiresAt && s.expiresAt <= now);
      const isLimitReached = Boolean(s.maxDownloads && s.downloadCount >= s.maxDownloads);
      const isLocked = Boolean(s.lockedUntil && s.lockedUntil > now);
      const effectiveStatus =
        s.status === 'active' && (isTimeExpired || isLimitReached) ? 'expired' : s.status;
      return {
        ...json,
        hasPassword: Boolean(s.passwordHash),
        effectiveStatus,
        isLimitReached,
        isTimeExpired,
        isLocked,
      };
    }),
    recentEvents: recentEvents.map((e) => e.toJSON()),
  };
}
