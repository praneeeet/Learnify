import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import * as c from '../controllers/searchController.js';

const router = Router();

router.get('/', validate({ query: c.schemas.query }), c.search);

export default router;
