import mongoose, { type Document, Schema } from 'mongoose';

export type AccessEventType =
  | 'auth_register'
  | 'auth_login'
  | 'file_uploaded'
  | 'file_encrypted'
  | 'file_deleted'
  | 'integrity_verified'
  | 'integrity_failed'
  | 'share_created'
  | 'share_metadata_viewed'
  | 'share_password_verified'
  | 'share_brute_force_locked'
  | 'share_lock_reset'
  | 'share_download_success'
  | 'share_access_denied'
  | 'share_expired'
  | 'share_revoked';

export interface IAccessLog extends Document {
  _id: mongoose.Types.ObjectId;
  shareId?: mongoose.Types.ObjectId;
  fileId?: mongoose.Types.ObjectId;
  ownerId: mongoose.Types.ObjectId;
  actorUserId?: mongoose.Types.ObjectId;
  eventType: AccessEventType;
  result: 'success' | 'denied';
  reason?: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
  timestamp: Date;
}

const accessLogSchema = new Schema<IAccessLog>(
  {
    shareId: {
      type: Schema.Types.ObjectId,
      ref: 'Share',
      index: true,
    },
    fileId: {
      type: Schema.Types.ObjectId,
      ref: 'File',
      index: true,
    },
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    actorUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    eventType: {
      type: String,
      required: true,
      index: true,
    },
    result: {
      type: String,
      enum: ['success', 'denied'],
      required: true,
    },
    reason: {
      type: String,
      maxlength: 255,
    },
    metadata: {
      type: Schema.Types.Mixed,
    },
    ipAddress: String,
    userAgent: String,
    timestamp: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  {
    versionKey: false,
    toJSON: {
      transform: (_doc, ret) => {
        const obj = ret as Record<string, unknown>;
        obj.id = String(obj._id);
        delete obj._id;
        return obj;
      },
    },
  },
);

accessLogSchema.index({ ownerId: 1, timestamp: -1 });

export const AccessLogModel = mongoose.model<IAccessLog>('AccessLog', accessLogSchema);
