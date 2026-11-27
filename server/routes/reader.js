import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { aiLimiter } from '../middleware/rateLimit.js';
import * as c from '../controllers/readerController.js';

const router = Router();

router.delete('/highlights/:id', validate({ params: c.schemas.idParams }), c.deleteHighlight);
router.post('/explain', aiLimiter, validate({ body: c.schemas.selection }), c.explain);
router.post('/flashcard', aiLimiter, validate({ body: c.schemas.selection }), c.flashcard);
router.post('/clip', validate({ body: c.schemas.clip }), c.clip);

export default router;
