const ALLOWED_IMAGE_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

const MAX_DATA_URL_LENGTH = 350000;
const MAX_DIMENSION_PX = 1080;

export function isValidQuestionImageUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 400000) return false;
  if (/^https:\/\/[^\s]+$/i.test(trimmed)) return true;
  return /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed);
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal memuat gambar. Pastikan file gambar valid.'));
    img.src = src;
  });
}

function renderCompressedCanvas(
  img: HTMLImageElement,
  preferPng: boolean
): string {
  const naturalW = img.naturalWidth || img.width || 1;
  const naturalH = img.naturalHeight || img.height || 1;
  const scale = Math.min(1, MAX_DIMENSION_PX / Math.max(naturalW, naturalH));
  const targetW = Math.max(1, Math.round(naturalW * scale));
  const targetH = Math.max(1, Math.round(naturalH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser tidak mendukung pemrosesan gambar.');
  }

  if (!preferPng) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
  }
  ctx.drawImage(img, 0, 0, targetW, targetH);

  // Try WebP first (supports transparency & compact size)
  const webp82 = canvas.toDataURL('image/webp', 0.82);
  if (webp82.startsWith('data:image/webp') && webp82.length <= MAX_DATA_URL_LENGTH) {
    return webp82;
  }

  const webp68 = canvas.toDataURL('image/webp', 0.68);
  if (webp68.startsWith('data:image/webp') && webp68.length <= MAX_DATA_URL_LENGTH) {
    return webp68;
  }

  // Fallback to JPEG at adaptive quality
  for (const quality of [0.82, 0.7, 0.56]) {
    const jpg = canvas.toDataURL('image/jpeg', quality);
    if (jpg.length <= MAX_DATA_URL_LENGTH) {
      return jpg;
    }
  }

  // Last resort: downscale by 60% and encode JPEG
  const smallCanvas = document.createElement('canvas');
  smallCanvas.width = Math.max(1, Math.round(targetW * 0.6));
  smallCanvas.height = Math.max(1, Math.round(targetH * 0.6));
  const sCtx = smallCanvas.getContext('2d');
  if (sCtx) {
    sCtx.fillStyle = '#FFFFFF';
    sCtx.fillRect(0, 0, smallCanvas.width, smallCanvas.height);
    sCtx.drawImage(img, 0, 0, smallCanvas.width, smallCanvas.height);
    const smallJpg = smallCanvas.toDataURL('image/jpeg', 0.65);
    if (smallJpg.length <= MAX_DATA_URL_LENGTH) {
      return smallJpg;
    }
  }

  throw new Error('Ukuran gambar terlalu besar setelah dikompresi. Gunakan gambar dengan resolusi lebih kecil.');
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Gagal membaca file gambar.'));
      }
    };
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });
}

export async function compressImageFile(file: File): Promise<string> {
  if (!ALLOWED_IMAGE_MIME.has(file.type.toLowerCase())) {
    throw new Error('Format gambar harus PNG, JPG, WebP, atau GIF.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Ukuran file gambar maksimal 10 MB.');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  if (file.type === 'image/gif' && rawDataUrl.length <= MAX_DATA_URL_LENGTH) {
    return rawDataUrl;
  }

  const img = await loadImageElement(rawDataUrl);
  if (
    rawDataUrl.length <= 140000 &&
    Math.max(img.naturalWidth, img.naturalHeight) <= MAX_DIMENSION_PX &&
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(rawDataUrl)
  ) {
    return rawDataUrl;
  }

  return renderCompressedCanvas(img, file.type === 'image/png' || file.type === 'image/webp');
}

export async function optimizeExtractedImageUrl(src: string): Promise<string | undefined> {
  const trimmed = src.trim();
  if (!trimmed) return undefined;

  if (/^https:\/\/[^\s]+$/i.test(trimmed)) {
    return trimmed.length <= 400000 ? trimmed : undefined;
  }

  if (!trimmed.startsWith('data:image/')) return undefined;

  const isStandardMime = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(
    trimmed
  );
  if (isStandardMime && trimmed.length <= 160000) {
    return trimmed;
  }

  try {
    const img = await loadImageElement(trimmed);
    return renderCompressedCanvas(img, trimmed.includes('image/png') || trimmed.includes('image/webp'));
  } catch {
    return isStandardMime && trimmed.length <= 390000 ? trimmed : undefined;
  }
}
