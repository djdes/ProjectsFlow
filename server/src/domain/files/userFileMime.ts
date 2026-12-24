// MIME types of files uploaded by users. The app serves them from its own origin, so only passive
// media may be shown inline: raster images here, MP4 in the task attachment route. Everything else
// is stored and served as a download; SVG in particular never renders, because it can carry script.

const INLINE_IMAGE_MIME: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/bmp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'image/apng',
  'image/heic',
  'image/heif',
  'image/tiff',
]);

const ALIASES: Readonly<Record<string, string>> = {
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
};

const MIME_TOKEN = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;
// Width of the mime_type columns (task and chat attachments).
const MAX_MIME_LENGTH = 100;

/** The declared type reduced to lowercase `type/subtype`; '' when it is not a valid MIME type. */
export function baseMimeType(raw: string): string {
  const base = (raw.split(';', 1)[0] ?? '').trim().toLowerCase();
  if (base.length > MAX_MIME_LENGTH || !MIME_TOKEN.test(base)) return '';
  return ALIASES[base] ?? base;
}

/** The exact image type to render inline, or null when the file must be downloaded. */
export function inlineImageType(raw: string): string | null {
  const base = baseMimeType(raw);
  return INLINE_IMAGE_MIME.has(base) ? base : null;
}

/**
 * The type saved for an upload. Parameters are dropped, and an image type outside the allowlist
 * becomes a plain file so no screen tries to display it.
 */
export function storedMimeType(raw: string): string {
  const base = baseMimeType(raw);
  if (!base) return 'application/octet-stream';
  if (base.startsWith('image/') && !INLINE_IMAGE_MIME.has(base)) return 'application/octet-stream';
  return base;
}
