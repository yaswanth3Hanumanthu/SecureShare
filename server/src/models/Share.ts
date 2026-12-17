import mongoose, { type Document, Schema } from 'mongoose';

export type SecurityLevel = 1 | 2 | 3 | 4 | 5;
export type ShareStatus = 'active' | 'revoked' | 'expired';

export interface IRecipientRestrictions {
  requireAuth: boolean;
  allowedEmails: string[];
}

export interface IShare extends Document {
  _id: mongoose.Types.ObjectId;
  fileId: mongoose.Types.ObjectId;
  ownerId: mongoose.Types.ObjectId;
  shareTokenHash: string;
  securityLevel: SecurityLevel;
  passwordHash?: string;
  recipientRestrictions: IRecipientRestrictions;
  expiresAt?: Date;
  maxDownloads?: number;
  downloadCount: number;
  failedPasswordAttempts: number;
  lockedUntil?: Date;
  status: ShareStatus;
  revokedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const shareSchema = new Schema<IShare>(
  {
    fileId: {
      type: Schema.Types.ObjectId,
      ref: 'File',
      required: true,
      index: true,
    },
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    shareTokenHash: {
      type: String,
      required: true,
      unique: true,
      index: true,
      select: false,
    },
    securityLevel: {
      type: Number,
      enum: [1, 2, 3, 4, 5],
      required: true,
      default: 1,
    },
    passwordHash: {
      type: String,
      select: false,
    },
    recipientRestrictions: {
      requireAuth: { type: Boolean, default: false },
      allowedEmails: { type: [String], default: [] },
    },
    expiresAt: {
      type: Date,
      index: true,
    },
    maxDownloads: {
      type: Number,
      min: 1,
    },
    downloadCount: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    failedPasswordAttempts: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    lockedUntil: {
      type: Date,
    },
    status: {
      type: String,
      enum: ['active', 'revoked', 'expired'],
      required: true,
      default: 'active',
      index: true,
    },
    revokedAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret) => {
        const obj = ret as Record<string, unknown>;
        obj.id = String(obj._id);
        delete obj._id;
        delete obj.__v;
        delete obj.shareTokenHash;
        delete obj.passwordHash;
        return obj;
      },
    },
  },
);

shareSchema.index({ ownerId: 1, status: 1, createdAt: -1 });

export const ShareModel = mongoose.model<IShare>('Share', shareSchema);
