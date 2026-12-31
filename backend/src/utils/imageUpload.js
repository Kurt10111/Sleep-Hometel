const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

/** JPG/PNG/WebP up to 5 MB, saved under `dir` with a random name (the guest's file name is never used). */
const imageUpload = (dir) => multer({
  storage: multer.diskStorage({
    destination: dir,
    filename: (_req, file, cb) => cb(null, `${crypto.randomUUID()}${EXT[file.mimetype] || '.img'}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => cb(null, !!EXT[file.mimetype]),
});

module.exports = { imageUpload };
