import { z } from 'zod';
import { notFound } from '../middleware/errors.js';
import { generateDaily, listNotifications, markRead, markAllRead } from '../services/notificationService.js';

export const idParam = z.object({ id: z.coerce.number().int().positive() });

export async function list(req, res) {
  await generateDaily(req.userId);
  res.json(await listNotifications(req.userId));
}

export async function read(req, res) {
  if (!(await markRead(req.userId, req.valid.params.id))) throw notFound('Notification');
  res.json({ ok: true });
}

export async function readAll(req, res) {
  await markAllRead(req.userId);
  res.json({ ok: true });
}
