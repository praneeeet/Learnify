import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { aiLimiter } from '../middleware/rateLimit.js';
import * as c from '../controllers/resourcesController.js';

const router = Router();

router.get('/', aiLimiter, validate({ query: c.schemas.query }), c.list);
router.post('/add', validate({ body: c.schemas.add }), c.add);

export default router;
