import { join } from 'path';
import { existsSync, mkdirSync, readdirSync, unlinkSync } from 'fs';

const UPLOADS_ROOT = join(process.cwd(), 'uploads', 'products');

const MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

export const PRODUCT_IMAGE_MAX_BYTES = 2 * 1024 * 1024;

export function productUploadsDir(): string {
  if (!existsSync(UPLOADS_ROOT)) {
    mkdirSync(UPLOADS_ROOT, { recursive: true });
  }
  return UPLOADS_ROOT;
}

export function extForImageMime(mime: string): string | null {
  return MIME_EXT[mime] ?? null;
}

export function publicProductImagePath(productId: string, ext: string): string {
  return `/uploads/products/${productId}${ext}`;
}

export function deleteProductImageFiles(productId: string): void {
  const dir = productUploadsDir();
  if (!existsSync(dir)) return;
  const prefix = `${productId}.`;
  for (const name of readdirSync(dir)) {
    if (name.startsWith(prefix)) {
      try {
        unlinkSync(join(dir, name));
      } catch {
        /* ignore */
      }
    }
  }
}

export function isAllowedImageMime(mime: string): boolean {
  return mime in MIME_EXT;
}
