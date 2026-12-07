import type { Photo } from "./photo.ts";

/**
 * An image shared from another app ("Send to" → Trackalizer), prepared on the share screen and
 * handed to the chosen screen (values from image, AI estimate, nutrition label). Kept in memory
 * only: base64 images are too large for route parameters.
 */
let pending: Photo | null = null;

export function setSharedPhoto(photo: Photo): void {
  pending = photo;
}

/** Returns the shared image once; null if there is none (e.g. the screen was opened normally). */
export function takeSharedPhoto(): Photo | null {
  const photo = pending;
  pending = null;
  return photo;
}
