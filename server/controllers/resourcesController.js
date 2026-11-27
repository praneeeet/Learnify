import { z } from 'zod';
import { asyncHandler } from '../middleware/errors.js';
import { resourcesForConcept, addResource } from '../services/resourceService.js';
import { loadMaterial, materialDto } from '../services/ingestService.js';
import { isYouTubeUrl, youtubeId } from '../services/extractors.js';

export const schemas = {
  query: z.object({ conceptId: z.coerce.number().int().positive() }),
  add: z.object({
    url: z.string().trim().url().max(2000).refine(u => /^https?:\/\//i.test(u), 'must start with http:// or https://'),
    title: z.string().trim().max(255).optional(),
    conceptId: z.number().int().positive().nullable().optional(),
  }),
};

export const list = asyncHandler(async (req, res) => {
  res.json(await resourcesForConcept({ userId: req.userId, conceptId: req.valid.query.conceptId }));
});

export const add = asyncHandler(async (req, res) => {
  const { url, title, conceptId } = req.body;
  const clean = isYouTubeUrl(url) ? `https://www.youtube.com/watch?v=${youtubeId(url)}` : url;
  const { materialId, task } = await addResource({ userId: req.userId, url: clean, title, conceptId: conceptId ?? null });
  res.status(201).json({ material: materialDto(await loadMaterial(req.userId, materialId)), task });
});
