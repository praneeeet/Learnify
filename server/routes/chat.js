import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { aiLimiter } from '../middleware/rateLimit.js';
import * as c from '../controllers/chatController.js';

const router = Router();

router.get('/history', validate({ query: c.schemas.historyQuery }), c.history);
router.delete('/history', validate({ query: c.schemas.clearQuery }), c.clear);
router.post('/', aiLimiter, validate({ body: c.schemas.message }), c.send);
router.post('/stream', aiLimiter, validate({ body: c.schemas.message }), c.stream);

export default router;
