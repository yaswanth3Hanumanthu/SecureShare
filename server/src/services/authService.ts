import { UserModel } from '../models/User.js';
import { hashPassword, signAuthJwt, verifyPassword } from '../utils/crypto.js';
import { Errors } from '../utils/errors.js';
import { logAccessEvent } from './auditLogService.js';

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface RequestContext {
  ipAddress?: string;
  userAgent?: string;
}

export async function registerUser(input: RegisterInput, ctx: RequestContext) {
  const normalizedEmail = input.email.trim().toLowerCase();
  const existing = await UserModel.findOne({ email: normalizedEmail });
  if (existing) {
    throw Errors.conflict('An account with this email already exists');
  }

  const passwordHash = await hashPassword(input.password);
  const user = await UserModel.create({
    name: input.name.trim(),
    email: normalizedEmail,
    passwordHash,
  });

  await logAccessEvent({
    ownerId: user._id,
    actorUserId: user._id,
    eventType: 'auth_register',
    result: 'success',
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
  });

  const token = signAuthJwt({
    sub: user._id.toString(),
    email: user.email,
    name: user.name,
  });

  return {
    token,
    user: user.toJSON(),
  };
}

export async function loginUser(input: LoginInput, ctx: RequestContext) {
  const normalizedEmail = input.email.trim().toLowerCase();
  const user = await UserModel.findOne({ email: normalizedEmail }).select('+passwordHash');

  if (!user) {
    throw Errors.unauthorized('Invalid email or password');
  }

  const valid = await verifyPassword(user.passwordHash, input.password);
  if (!valid) {
    await logAccessEvent({
      ownerId: user._id,
      actorUserId: user._id,
      eventType: 'auth_login',
      result: 'denied',
      reason: 'invalid_password',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });
    throw Errors.unauthorized('Invalid email or password');
  }

  await logAccessEvent({
    ownerId: user._id,
    actorUserId: user._id,
    eventType: 'auth_login',
    result: 'success',
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
  });

  const token = signAuthJwt({
    sub: user._id.toString(),
    email: user.email,
    name: user.name,
  });

  return {
    token,
    user: user.toJSON(),
  };
}

export async function getUserById(userId: string) {
  const user = await UserModel.findById(userId);
  if (!user) {
    throw Errors.notFound('User account not found');
  }
  return user.toJSON();
}

export async function updateUserProfile(
  userId: string,
  updates: { name?: string; defaultSecurityLevel?: 1 | 2 | 3 | 4 | 5 },
) {
  const user = await UserModel.findByIdAndUpdate(
    userId,
    {
      ...(updates.name ? { name: updates.name.trim() } : {}),
      ...(updates.defaultSecurityLevel
        ? { defaultSecurityLevel: updates.defaultSecurityLevel }
        : {}),
    },
    { new: true, runValidators: true },
  );

  if (!user) {
    throw Errors.notFound('User account not found');
  }
  return user.toJSON();
}

export async function changeUserPassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
) {
  const user = await UserModel.findById(userId).select('+passwordHash');
  if (!user) {
    throw Errors.notFound('User account not found');
  }

  const valid = await verifyPassword(user.passwordHash, currentPassword);
  if (!valid) {
    throw Errors.unauthorized('Current password is incorrect');
  }

  user.passwordHash = await hashPassword(newPassword);
  await user.save();
}
