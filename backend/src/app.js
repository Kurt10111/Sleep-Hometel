const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const env = require('./config/env');
const { notFound, errorHandler } = require('./middleware/error');
const { pool } = require('./config/db');

const prod = env.nodeEnv === 'production';
// Built web app (npm run build in web/). Served by this same server in production.
const WEB_DIST = env.webDist || path.join(__dirname, '..', '..', 'web', 'dist');
const serveWeb = prod && fs.existsSync(path.join(WEB_DIST, 'index.html'));

const app = express();
app.set('trust proxy', 1);
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'wasm-unsafe-eval'"], // the receipt reader runs WebAssembly
      workerSrc: ["'self'", 'blob:'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
      connectSrc: ["'self'"],
      frameSrc: ['https://www.google.com', 'https://maps.google.com'],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'self'"],
      upgradeInsecureRequests: null, // the HTTPS proxy in front handles this; plain-HTTP LAN use keeps working
    },
  },
}));
app.use(cors({ origin: env.corsOrigins === '*' ? true : env.corsOrigins.split(',').map((s) => s.trim()).filter(Boolean) }));
app.use(express.json({ limit: '1mb' }));
if (env.nodeEnv !== 'test') app.use(morgan(prod ? 'combined' : 'dev'));

// Room photos and QR codes stored in the database; the folder holds the bundled room posters
app.get('/uploads/f/:id', require('./utils/http').ah(require('./services/files').servePublic));
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads'), { maxAge: '7d' }));

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, db: 'up', time: new Date().toISOString() });
  } catch {
    res.status(503).json({ ok: false, db: 'down', time: new Date().toISOString() });
  }
});
app.use('/api/auth', require('./routes/auth.routes'));
app.use('/api/public', require('./routes/public.routes'));
app.use('/api/users', require('./routes/users.routes'));
app.use('/api/rooms', require('./routes/rooms.routes'));
app.use('/api/bookings', require('./routes/bookings.routes'));
app.use('/api/expenses', require('./routes/expenses.routes'));
app.use('/api/commissions', require('./routes/commissions.routes'));
app.use('/api/rates', require('./routes/rates.routes'));
app.use('/api/reports', require('./routes/reports.routes'));
app.use('/api/inquiries', require('./routes/inquiries.routes'));
app.use('/api/admin', require('./routes/admin.routes'));

if (serveWeb) {
  // Hashed assets never change: cache for a year. index.html is always re-checked so updates show at once.
  app.use(express.static(WEB_DIST, {
    index: false,
    setHeaders: (res, file) => {
      if (file.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      else res.setHeader('Cache-Control', 'no-cache');
    },
  }));
  // Client-side routes (/login, /app/bookings, …) all load the app shell
  app.get(/^\/(?!api\/|api$|uploads\/).*/, (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(WEB_DIST, 'index.html'));
  });
}

app.use(notFound);
app.use(errorHandler);

module.exports = app;
