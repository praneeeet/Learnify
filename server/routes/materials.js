import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { aiLimiter } from '../middleware/rateLimit.js';
import { uploadDocument } from '../middleware/upload.js';
import * as c from '../controllers/materialsController.js';

const router = Router();
const id = { params: c.schemas.idParams };

router.get('/', validate({ query: c.schemas.listQuery }), c.list);
router.post('/upload', uploadDocument.single('file'), c.upload);
router.post('/link', validate({ body: c.schemas.link }), c.addLink);
router.get('/:id', validate(id), c.get);
router.patch('/:id', validate({ ...id, body: c.schemas.patch }), c.update);
router.delete('/:id', validate(id), c.remove);
router.post('/:id/reingest', validate(id), c.reingest);
router.get('/:id/file', validate(id), c.file);
router.get('/:id/content', validate(id), c.content);
router.get('/:id/highlights', validate(id), c.listHighlights);
router.post('/:id/highlights', validate({ ...id, body: c.schemas.highlight }), c.addHighlight);
router.post('/:id/reading', validate({ ...id, body: c.schemas.reading }), c.trackReading);
router.get('/:id/reading', validate(id), c.getReading);
router.post('/:id/checkpoint', aiLimiter, validate({ ...id, body: c.schemas.checkpoint }), c.checkpoint);

export default router;
