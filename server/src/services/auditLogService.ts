import type mongoose from 'mongoose';
import { type AccessEventType, AccessLogModel } from '../models/AccessLog.js';

export interface LogAccessEventInput {
  ownerId: string | mongoose.Types.ObjectId;
  shareId?: string | mongoose.Types.ObjectId;
  fileId?: string | mongoose.Types.ObjectId;
  actorUserId?: string | mongoose.Types.ObjectId;
  eventType: AccessEventType;
  result: 'success' | 'denied';
  reason?: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
}

export async function logAccessEvent(input: LogAccessEventInput): Promise<void> {
  await AccessLogModel.create({
    ownerId: input.ownerId,
    shareId: input.shareId,
    fileId: input.fileId,
    actorUserId: input.actorUserId,
    eventType: input.eventType,
    result: input.result,
    reason: input.reason,
    metadata: input.metadata,
    ipAddress: input.ipAddress,
    userAgent: input.userAgent,
  });
}

export interface AuditLogFilter {
  limit?: number;
  result?: 'success' | 'denied';
  eventType?: string;
}

export async function getUserAuditLogs(ownerId: string, filter: AuditLogFilter = {}) {
  const query: Record<string, unknown> = { ownerId };
  if (filter.result === 'success' || filter.result === 'denied') {
    query.result = filter.result;
  }
  if (filter.eventType) {
    query.eventType = filter.eventType;
  }

  const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
  const logs = await AccessLogModel.find(query)
    .sort({ timestamp: -1 })
    .limit(limit)
    .populate('fileId', 'originalFilename')
    .populate('shareId', 'securityLevel status')
    .populate('actorUserId', 'name email');

  return logs.map((doc) => doc.toJSON());
}
