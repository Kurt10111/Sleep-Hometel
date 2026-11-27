const app = require('./app');
const env = require('./config/env');
const { pool } = require('./config/db');

async function start() {
  try {
    await pool.query('SELECT 1');
  } catch (e) {
    console.error(`Cannot reach MySQL at ${env.db.host}:${env.db.port} (${e.code || e.message}).`);
    console.error('Check backend/.env, then run: npm run db:migrate && npm run db:seed');
    process.exit(1);
  }
  app.listen(env.port, '0.0.0.0', () => {
    console.log(`API ready on http://localhost:${env.port}/api`);
  });
}

start();
