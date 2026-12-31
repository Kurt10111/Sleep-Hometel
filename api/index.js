/**
 * Vercel serverless entry: every /api/* and /uploads/f/* request is handed to the Express app
 * (see vercel.json). The web app itself is served as static files from web/dist.
 */
module.exports = require('../backend/src/app');
