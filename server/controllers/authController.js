import crypto from 'crypto';
import { z } from 'zod';
import { HttpError } from '../middleware/errors.js';
import { signToken } from '../middleware/auth.js';
import { createUser, verifyCredentials, toUserDto, deleteUserCompletely, getUserRow } from '../services/userService.js';
import { seedDemoData } from '../services/demoSeedService.js';

export const passwordSchema = z.string()
  .min(8, { error: 'must be at least 8 characters' })
  .max(128, { error: 'must be at most 128 characters' })
  .regex(/[A-Za-z]/, { error: 'must contain a letter' })
  .regex(/\d/, { error: 'must contain a digit' });

export const registerSchema = z.object({
  name: z.string().trim().min(1, { error: 'is required' }).max(100),
  email: z.string().trim().toLowerCase().max(255).pipe(z.email({ error: 'must be a valid email address' })),
  password: passwordSchema,
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().min(1, { error: 'is required' }).max(255),
  password: z.string().min(1, { error: 'is required' }).max(128),
});

const session = row => ({ token: signToken(row), user: toUserDto(row) });

export async function register(req, res) {
  const row = await createUser(req.body);
  res.status(201).json(session(row));
}

export async function login(req, res) {
  const row = await verifyCredentials(req.body.email, req.body.password);
  if (!row) throw new HttpError(401, 'Incorrect email or password', { code: 'invalid_credentials' });
  res.json(session(row));
}

/** A fresh, isolated account filled with sample data. Its random password is never shown, so it lives on the token. */
export async function demo(req, res) {
  const row = await createUser({
    name: 'Demo Student',
    email: `demo+${crypto.randomBytes(6).toString('hex')}@studyos.local`,
    password: crypto.randomBytes(24).toString('base64url'),
  });
  try {
    await seedDemoData(row.id);
  } catch (err) {
    await deleteUserCompletely(row.id).catch(() => {});
    throw err;
  }
  res.status(201).json(session(await getUserRow(row.id)));
}
