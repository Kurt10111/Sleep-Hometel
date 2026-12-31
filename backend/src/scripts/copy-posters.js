/**
 * Copy the bundled room posters (backend/seed-assets) into <dir>/uploads/sleephometel,
 * so a static host (Vercel) serves the /uploads/sleephometel/... URLs the seeded rooms use.
 *   node backend/src/scripts/copy-posters.js web/dist
 */
const fs = require('fs');
const path = require('path');

const from = path.join(__dirname, '..', '..', 'seed-assets');
const dest = process.argv[2];
if (!dest) { console.error('Usage: node copy-posters.js <output dir>'); process.exit(1); }
const to = path.join(path.resolve(dest), 'uploads', 'sleephometel');
fs.mkdirSync(to, { recursive: true });
const files = fs.readdirSync(from);
for (const f of files) fs.copyFileSync(path.join(from, f), path.join(to, f));
console.log(`Copied ${files.length} room posters to ${to}`);
