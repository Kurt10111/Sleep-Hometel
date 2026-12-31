// Copies the receipt reader (tesseract.js worker, engine and English data) into public/tesseract/
// so it is served from our own site: no outside service sees a guest's receipt.
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = join(dirname(fileURLToPath(import.meta.url)), '..');
const nm = join(web, 'node_modules');
const out = join(web, 'public', 'tesseract');
const FILES = [
  ['tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'],
  ['tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
  ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'eng.traineddata.gz'],
];

mkdirSync(out, { recursive: true });
for (const [from, to] of FILES) {
  const src = join(nm, from);
  if (!existsSync(src)) throw new Error(`Missing ${from}. Run npm install in web/.`);
  const dest = join(out, to);
  if (!existsSync(dest) || statSync(dest).size !== statSync(src).size) copyFileSync(src, dest);
}
console.log('Receipt reader ready in public/tesseract/');
