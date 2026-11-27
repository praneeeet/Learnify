export class HttpError extends Error {
  constructor(status, message, { code, details } = {}) {
    super(message);
    this.status = status;
    this.code = code || (status === 404 ? 'not_found' : status === 401 ? 'unauthorized' : status === 403 ? 'forbidden' : status === 429 ? 'rate_limited' : status === 503 ? 'unavailable' : status >= 500 ? 'server_error' : 'bad_request');
    this.details = details;
  }
}

export const badRequest = (msg, details) => new HttpError(400, msg, { details });
export const notFound = (what = 'Resource') => new HttpError(404, `${what} not found`);

/** Wrap an async route handler so rejections reach the error middleware. */
export const asyncHandler = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function notFoundHandler(req, res) {
  res.status(404).json({ error: { message: `No route for ${req.method} ${req.originalUrl}`, code: 'not_found' } });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (err?.name === 'MulterError') {
    const msg = err.code === 'LIMIT_FILE_SIZE' ? 'File is too large' : err.message;
    return res.status(400).json({ error: { message: msg, code: 'upload_error' } });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: { message: 'Request body too large', code: 'too_large' } });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { message: 'Invalid JSON body', code: 'bad_json' } });
  }
  const status = err instanceof HttpError ? err.status : 500;
  if (status >= 500) console.error(`[error] ${req.method} ${req.originalUrl}:`, err);
  res.status(status).json({
    error: {
      message: status >= 500 && process.env.NODE_ENV === 'production' ? 'Something went wrong' : err.message,
      code: err.code || 'server_error',
      ...(err.details ? { details: err.details } : {}),
    },
  });
}
