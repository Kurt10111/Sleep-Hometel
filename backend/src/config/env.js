require('dotenv').config();

const env = {
  port: Number(process.env.PORT) || 4000,
  timezone: process.env.HOTEL_TIMEZONE || 'Asia/Manila',
  nodeEnv: process.env.NODE_ENV || 'development',
  // Dev: any origin. Production: none unless listed (the web app is same-origin).
  corsOrigins: process.env.CORS_ORIGINS || (process.env.NODE_ENV === 'production' ? '' : '*'),
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'bookease',
  },
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret',
  jwtExpires: process.env.JWT_EXPIRES || '12h',
  jwtRememberExpires: process.env.JWT_REMEMBER_EXPIRES || '30d',
  webDist: process.env.WEB_DIST || '',
};

if (env.nodeEnv === 'production') {
  if (env.jwtSecret === 'dev-only-secret' || env.jwtSecret.startsWith('change-me') || env.jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be set to a long random string (32+ characters) in production');
  }
  if (!process.env.DB_PASSWORD) console.warn('Warning: DB_PASSWORD is empty. Use a MySQL user with a password in production.');
}

module.exports = env;
