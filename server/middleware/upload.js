import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { config } from '../config/env.js';
import { HttpError } from './errors.js';

export const UPLOADS_ROOT = path.resolve(config.uploadsDir);
fs.mkdirSync(UPLOADS_ROOT, { recursive: true });

const DOC_EXT = /\.(pdf|docx|pptx|txt|md|markdown|csv|tsv|tex|py|js|jsx|ts|tsx|java|cpp|c|cs|go|rs|rb|php|sql|sh|json|html?)$/i;
const IMG_EXT = /\.(png|jpe?g|webp|heic|heif)$/i;

const storage = multer.diskStorage({
  destination(req, file, cb) {
    const dir = path.join(UPLOADS_ROOT, String(req.userId || 'anon'));
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename(req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase().slice(0, 10);
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
  },
});

function filter(allowed) {
  return (req, file, cb) => {
    if (allowed.test(file.originalname)) return cb(null, true);
    cb(new HttpError(400, `Unsupported file type: ${path.extname(file.originalname) || file.mimetype}`));
  };
}

/** Course documents (PDF, Office, text, code). Field name: "file". */
export const uploadDocument = multer({ storage, fileFilter: filter(DOC_EXT), limits: { fileSize: config.maxUploadMb * 1024 * 1024 } });
/** Photos of handwritten answers. Field name: "image". */
export const uploadImage = multer({ storage, fileFilter: filter(IMG_EXT), limits: { fileSize: 15 * 1024 * 1024 } });

/** Path stored in the DB (relative to uploads root, forward slashes). */
export const toStoredPath = absPath => path.relative(UPLOADS_ROOT, absPath).split(path.sep).join('/');
/** Absolute path for a stored relative path; refuses paths that escape the uploads root. */
export function resolveStoredPath(stored) {
  if (!stored) return null;
  const abs = path.resolve(UPLOADS_ROOT, stored);
  if (!abs.startsWith(UPLOADS_ROOT + path.sep)) return null;
  return abs;
}
