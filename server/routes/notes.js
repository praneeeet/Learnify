import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { aiLimiter } from '../middleware/rateLimit.js';
import * as c from '../controllers/notesController.js';

const router = Router();
const id = { params: c.schemas.idParams };
const block = { params: c.schemas.blockParams };

router.get('/', validate({ query: c.schemas.listQuery }), c.list);
router.post('/', validate({ body: c.schemas.create }), c.create);
router.get('/:id', validate(id), c.get);
router.patch('/:id', validate({ ...id, body: c.schemas.patch }), c.update);
router.delete('/:id', validate(id), c.remove);
router.post('/:id/blocks', validate({ ...id, body: c.schemas.addBlock }), c.addBlock);
// Must come before /:id/blocks/:blockId so "order" is not parsed as a block id
router.put('/:id/blocks/order', validate({ ...id, body: c.schemas.reorder }), c.reorder);
router.patch('/:id/blocks/:blockId', validate({ ...block, body: c.schemas.patchBlock }), c.updateBlock);
router.delete('/:id/blocks/:blockId', validate(block), c.removeBlock);
router.post('/:id/summarize', aiLimiter, validate(id), c.summarize);
router.post('/:id/flashcards', aiLimiter, validate(id), c.flashcards);

export default router;
