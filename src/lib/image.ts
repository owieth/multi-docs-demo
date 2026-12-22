import { ACCEPTED_IMAGE_TYPES } from './constants';

const SIGNATURES: Record<string, RegExp> = {
  'image/png': /^\x89PNG\r\n\x1a\n/,
  'image/jpeg': /^\xff\xd8\xff/,
  'image/gif': /^GIF8[79]a/,
};

// True when the data is valid base64 and starts like the declared image type
export function isSupportedImage(image: unknown): boolean {
  const { base64, mimeType } = Object(image);
  if (typeof base64 !== 'string' || typeof mimeType !== 'string') return false;
  if (!ACCEPTED_IMAGE_TYPES.includes(mimeType)) return false;

  const data = Buffer.from(base64, 'base64');
  return (
    data.toString('base64') === base64 &&
    SIGNATURES[mimeType].test(data.toString('latin1', 0, 8))
  );
}
