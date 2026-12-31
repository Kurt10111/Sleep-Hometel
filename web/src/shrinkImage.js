/**
 * Phone photos are often 3-12 MB, but the server (and Vercel) accept at most 4 MB per upload.
 * Big images are redrawn smaller as JPEG in the browser before they are sent; small ones go as-is.
 */
export const UPLOAD_LIMIT = 4 * 1024 * 1024;
const KEEP_UNDER = 1.5 * 1024 * 1024;
const MAX_SIDE = 2000; // long side in pixels: receipt text and QR codes stay sharp

/** Width/height scaled down so the longer side is at most `max` (never scaled up). */
export function fitSize(width, height, max = MAX_SIDE) {
  const long = Math.max(width, height);
  if (!long || long <= max) return { width, height };
  const k = max / long;
  return { width: Math.round(width * k), height: Math.round(height * k) };
}

/** Name for the smaller copy: same base name, .jpg ending. */
export const jpgName = (name) => `${String(name || 'photo').replace(/\.[^.]+$/, '') || 'photo'}.jpg`;

/** Returns `file` itself when it is already small, else a smaller JPEG copy (or `file` if the browser can't redraw it). */
export async function shrinkImage(file, { maxSide = MAX_SIDE, quality = 0.85 } = {}) {
  if (!file || file.size <= KEEP_UNDER) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const { width, height } = fitSize(bitmap.width, bitmap.height, maxSide);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // transparent PNG areas become white, not black
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], jpgName(file.name), { type: 'image/jpeg', lastModified: Date.now() });
  } catch {
    return file;
  }
}
