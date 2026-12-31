const fs = require('fs');
const path = require('path');
const app = require('./app');
const env = require('./config/env');
const { pool, databaseTimezone } = require('./config/db');

/** Room posters ship in seed-assets/; put any that are missing into uploads/ (never overwrites). */
function restorePosters() {
  const from = path.join(__dirname, '..', 'seed-assets');
  const to = path.join(__dirname, '..', 'uploads', 'sleephometel');
  if (!fs.existsSync(from)) return;
  fs.mkdirSync(to, { recursive: true });
  for (const file of fs.readdirSync(from)) {
    if (!fs.existsSync(path.join(to, file))) fs.copyFileSync(path.join(from, file), path.join(to, file));
  }
}

async function start() {
  try { restorePosters(); } catch (e) { console.warn('Could not restore room photos:', e.message); }
  try {
    const tz = await databaseTimezone();
    if (tz !== env.timezone) console.warn(`Database time zone is ${tz}, not ${env.timezone}. Run: npm run db:upgrade`);
  } catch (e) {
    const where = new URL(env.databaseUrl).host;
    console.error(`Cannot reach the database at ${where} (${e.code || e.message}).`);
    console.error('Check DATABASE_URL in backend/.env, then run: npm run db:migrate && npm run db:seed');
    process.exit(1);
  }
  const server = app.listen(env.port, '0.0.0.0', () => {
    console.log(`API ready on http://localhost:${env.port}/api`);
  });
  // Finish in-flight requests, then close DB connections (hosting platforms send SIGTERM on redeploy)
  const stop = (sig) => {
    console.log(`${sig} received, shutting down…`);
    server.close(() => pool.end().finally(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
}

start();
