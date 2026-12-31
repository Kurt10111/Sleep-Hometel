import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitSize, jpgName, shrinkImage, UPLOAD_LIMIT } from '../src/shrinkImage.js';

test('long side is capped at 2000px, keeping the shape', () => {
  assert.deepEqual(fitSize(4000, 3000), { width: 2000, height: 1500 });
  assert.deepEqual(fitSize(1080, 2400), { width: 900, height: 2000 });
});

test('small images are never scaled up', () => {
  assert.deepEqual(fitSize(800, 600), { width: 800, height: 600 });
  assert.deepEqual(fitSize(2000, 10), { width: 2000, height: 10 });
});

test('the smaller copy is named .jpg', () => {
  assert.equal(jpgName('IMG_2041.PNG'), 'IMG_2041.jpg');
  assert.equal(jpgName('receipt'), 'receipt.jpg');
  assert.equal(jpgName(''), 'photo.jpg');
});

test('a small file is sent unchanged', async () => {
  const small = { size: 200 * 1024, name: 'r.png', type: 'image/png' };
  assert.equal(await shrinkImage(small), small);
});

test('upload limit matches the server (4 MB)', () => {
  assert.equal(UPLOAD_LIMIT, 4 * 1024 * 1024);
});
