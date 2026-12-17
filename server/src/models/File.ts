import mongoose, { type Document, Schema } from 'mongoose';

export type EncryptionStatus = 'none' | 'aes-256-gcm';
export type StorageProviderType = 'local' | 's3' | 'gcs';

export interface IEncryptionMetadata {
  algorithm?: string;
  iv?: string;
  authTag?: string;
  keyId?: string;
  wrappedDek?: string;
}

export interface IFile extends Document {
  _id: mongoose.Types.ObjectId;
  ownerId: mongoose.Types.ObjectId;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  storageKey: string;
  storageProvider: StorageProviderType;
  encryptionStatus: EncryptionStatus;
  encryptionMetadata?: IEncryptionMetadata;
  integrityHash: string;
  createdAt: Date;
  updatedAt: Date;
}

const fileSchema = new Schema<IFile>(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    originalFilename: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    mimeType: {
      type: String,
      required: true,
      default: 'application/octet-stream',
    },
    fileSize: {
      type: Number,
      required: true,
      min: 0,
    },
    storageKey: {
      type: String,
      required: true,
      unique: true,
      select: false,
    },
    storageProvider: {
      type: String,
      enum: ['local', 's3', 'gcs'],
      required: true,
      default: 'local',
    },
    encryptionStatus: {
      type: String,
      enum: ['none', 'aes-256-gcm'],
      required: true,
      default: 'none',
    },
    encryptionMetadata: {
      algorithm: String,
      iv: String,
      authTag: String,
      keyId: String,
      wrappedDek: String,
    },
    integrityHash: {
      type: String,
      required: true,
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
        delete obj.storageKey;
        return obj;
      },
    },
  },
);

fileSchema.index({ ownerId: 1, createdAt: -1 });

export const FileModel = mongoose.model<IFile>('File', fileSchema);
