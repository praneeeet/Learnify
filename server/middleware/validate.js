import { HttpError } from './errors.js';

/**
 * validate({ body?, query?, params? }) with zod schemas. Parsed values replace req.body / req.valid.query / req.valid.params.
 * (Express 4 req.query is a getter-backed object, so parsed query/params go to req.valid.)
 */
export function validate(schemas) {
  return (req, res, next) => {
    req.valid = req.valid || {};
    for (const key of ['params', 'query', 'body']) {
      if (!schemas[key]) continue;
      const result = schemas[key].safeParse(req[key] ?? {});
      if (!result.success) {
        const details = result.error.issues.map(i => ({ path: i.path.join('.'), message: i.message }));
        return next(new HttpError(400, `Invalid ${key}: ${details.map(d => `${d.path || key} ${d.message}`).join('; ')}`, { code: 'validation_error', details }));
      }
      if (key === 'body') req.body = result.data;
      req.valid[key] = result.data;
    }
    next();
  };
}
