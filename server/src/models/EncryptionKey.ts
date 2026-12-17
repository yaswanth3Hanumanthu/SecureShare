import mongoose, { type Document, Schema } from 'mongoose';

export type KmsProviderType = 'local-master' | 'aws-kms' | 'gcp-kms';

export interface IEncryptionKey extends Document {
  _id: mongoose.Types.ObjectId;
  ownerId: mongoose.Types.ObjectId;
  fileId?: mongoose.Types.ObjectId;
  kmsProvider: KmsProviderType;
  algorithm: 'aes-256-gcm';
  wrappedDek: string;
  wrapIv: string;
  wrapAuthTag: string;
  createdAt: Date;
  updatedAt: Date;
}

const encryptionKeySchema = new Schema<IEncryptionKey>(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    fileId: {
      type: Schema.Types.ObjectId,
      ref: 'File',
      index: true,
    },
    kmsProvider: {
      type: String,
      enum: ['local-master', 'aws-kms', 'gcp-kms'],
      required: true,
      default: 'local-master',
    },
    algorithm: {
      type: String,
      enum: ['aes-256-gcm'],
      required: true,
      default: 'aes-256-gcm',
    },
    wrappedDek: {
      type: String,
      required: true,
      select: false,
    },
    wrapIv: {
      type: String,
      required: true,
      select: false,
    },
    wrapAuthTag: {
      type: String,
      required: true,
      select: false,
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
        delete obj.wrappedDek;
        delete obj.wrapIv;
        delete obj.wrapAuthTag;
        return obj;
      },
    },
  },
);

export const EncryptionKeyModel = mongoose.model<IEncryptionKey>(
  'EncryptionKey',
  encryptionKeySchema,
);
