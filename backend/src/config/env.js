require('dotenv').config();

/**
 * Database: DATABASE_URL (Neon gives you this, e.g. postgresql://user:pass@ep-xxx.neon.tech/neondb?sslmode=require).
 * Without it the DB_* values build a local URL. DB_NAME, when set, picks another database on the same server
 * (the smoke tests use this to run against a separate test database).
 */
function databaseUrl() {
  let url = process.env.DATABASE_URL;
  if (!url) {
    const user = encodeURIComponent(process.env.DB_USER || 'postgres');
    const pass = encodeURIComponent(process.env.DB_PASSWORD || '');
    const host = process.env.DB_HOST || '127.0.0.1';
    const port = Number(process.env.DB_PORT) || 5432;
    url = `postgresql://${user}${pass ? `:${pass}` : ''}@${host}:${port}/bookease`;
  }
  if (process.env.DB_NAME) {
    const u = new URL(url);
    u.pathname = `/${process.env.DB_NAME}`;
    url = u.toString();
  }
  return url;
}

const env = {
  port: Number(process.env.PORT) || 4000,
  timezone: process.env.HOTEL_TIMEZONE || 'Asia/Manila',
  nodeEnv: process.env.NODE_ENV || 'development',
  // Dev: any origin. Production: none unless listed (the web app is same-origin).
  corsOrigins: process.env.CORS_ORIGINS || (process.env.NODE_ENV === 'production' ? '' : '*'),
  databaseUrl: databaseUrl(),
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret',
  jwtExpires: process.env.JWT_EXPIRES || '12h',
  jwtRememberExpires: process.env.JWT_REMEMBER_EXPIRES || '30d',
  webDist: process.env.WEB_DIST || '',
};

if (env.nodeEnv === 'production') {
  if (env.jwtSecret === 'dev-only-secret' || env.jwtSecret.startsWith('change-me') || env.jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be set to a long random string (32+ characters) in production');
  }
  if (!process.env.DATABASE_URL && !process.env.DB_PASSWORD) {
    console.warn('Warning: no DATABASE_URL and no DB_PASSWORD. Set DATABASE_URL to your Neon connection string.');
  }
}

module.exports = env;
