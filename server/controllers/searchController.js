import { z } from 'zod';
import { asyncHandler } from '../middleware/errors.js';
import { searchAll } from '../services/searchService.js';

export const schemas = {
  query: z.object({ q: z.string().trim().min(2).max(200) }),
};

export const search = asyncHandler(async (req, res) => {
  res.json(await searchAll({ userId: req.userId, q: req.valid.query.q }));
});
