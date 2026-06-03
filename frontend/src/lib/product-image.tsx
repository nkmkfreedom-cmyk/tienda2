import { buildUrl } from '../api/client';

/** URL absoluta para rutas de media del API (/uploads/...) o URLs externas. */
export function productImageSrc(imageUrl: string | null | undefined): string | null {
  const raw = imageUrl?.trim();
  if (!raw) return null;
  if (/^(https?|blob):/i.test(raw)) return raw;
  return buildUrl(raw.startsWith('/') ? raw : `/${raw}`);
}

export function ProductThumb({
  imageUrl,
  alt,
  size = 'md',
  className = '',
}: {
  imageUrl: string | null | undefined;
  alt: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const src = productImageSrc(imageUrl);
  const dim =
    size === 'sm' ? 'h-10 w-10' : size === 'lg' ? 'h-16 w-16' : 'h-12 w-12';

  if (!src) {
    return (
      <div
        className={`${dim} flex shrink-0 items-center justify-center rounded border border-surface-border bg-surface text-[10px] text-slate-600 ${className}`}
        aria-hidden
      >
        Sin foto
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      className={`${dim} shrink-0 rounded border border-surface-border bg-surface object-cover ${className}`}
      loading="lazy"
    />
  );
}
