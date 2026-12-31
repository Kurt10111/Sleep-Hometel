/**
 * Reads the text on a receipt image in the guest's browser (tesseract.js, served from our own
 * /tesseract/ folder). Loaded only when a guest picks a receipt, so the page stays light.
 */
import { findReference } from './refno';

export async function readReference(file, onProgress) {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    workerPath: '/tesseract/worker.min.js',
    corePath: '/tesseract',
    langPath: '/tesseract',
    workerBlobURL: false,
    logger: (m) => { if (onProgress && m.status === 'recognizing text') onProgress(Math.round(m.progress * 100)); },
  });
  try {
    const { data } = await worker.recognize(file);
    return findReference(data.text);
  } finally {
    await worker.terminate();
  }
}
