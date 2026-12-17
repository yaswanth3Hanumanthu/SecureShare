import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { authRateLimiter } from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';
import {
  changeUserPassword,
  getUserById,
  loginUser,
  registerUser,
  updateUserProfile,
} from '../services/authService.js';

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().email('Please provide a valid email address'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password cannot exceed 128 characters'),
});

const loginSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  defaultSecurityLevel: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]).optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

export const authRouter = Router();

authRouter.post(
  '/register',
  authRateLimiter,
  validateBody(registerSchema),
  async (req, res, next) => {
    try {
      const result = await registerUser(req.body, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  },
);

authRouter.post('/login', authRateLimiter, validateBody(loginSchema), async (req, res, next) => {
  try {
    const result = await loginUser(req.body, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await getUserById(req.user!.id);
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

authRouter.patch('/me', requireAuth, validateBody(updateProfileSchema), async (req, res, next) => {
  try {
    const user = await updateUserProfile(req.user!.id, req.body);
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

authRouter.post(
  '/change-password',
  requireAuth,
  validateBody(changePasswordSchema),
  async (req, res, next) => {
    try {
      await changeUserPassword(req.user!.id, req.body.currentPassword, req.body.newPassword);
      res.json({ message: 'Password updated successfully' });
    } catch (err) {
      next(err);
    }
  },
);
