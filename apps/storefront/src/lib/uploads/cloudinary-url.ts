/**
 * Asks Cloudinary for a resized, auto-quality, auto-format copy of an uploaded image. Cloudinary does the
 * resizing, so a small thumbnail is not a shrunken full-size file. URLs that are not Cloudinary uploads
 * are returned unchanged.
 */
export function cloudinarySized(url: string, width: number, height = width): string {
  const marker = "/image/upload/";
  if (!url.includes(marker)) return url;
  return url.replace(marker, `${marker}c_fill,w_${width * 2},h_${height * 2},q_auto,f_auto/`);
}
