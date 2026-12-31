const multer = require('multer');
const { EXT } = require('../services/files');

/** Hosts like Vercel refuse request bodies over 4.5 MB; the web app shrinks photos well below this first. */
const MAX_BYTES = 4 * 1024 * 1024;

/** One JPG/PNG/WebP up to 4 MB, held in memory (req.file.buffer) so it can be stored in the database. */
const imageUpload = () => multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => cb(null, !!EXT[file.mimetype]),
});

module.exports = { imageUpload, MAX_BYTES };
