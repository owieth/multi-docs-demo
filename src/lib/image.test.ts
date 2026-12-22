import { describe, expect, it } from 'vitest';
import { ACCEPTED_IMAGE_TYPES } from './constants';
import { isSupportedImage } from './image';

const HEADERS = {
  'image/png': '\x89PNG\r\n\x1a\n',
  'image/jpeg': '\xff\xd8\xff\xe0',
  'image/gif': 'GIF89a',
};

function encode(content: string) {
  return Buffer.from(content + 'data', 'latin1').toString('base64');
}

describe('isSupportedImage', () => {
  it('knows a signature for every accepted type', () => {
    expect(Object.keys(HEADERS)).toEqual(ACCEPTED_IMAGE_TYPES);
  });

  it.each(Object.entries(HEADERS))('accepts %s', (mimeType, header) => {
    expect(isSupportedImage({ mimeType, base64: encode(header) })).toBe(true);
  });

  it.each(Object.keys(HEADERS))('rejects text declared as %s', mimeType => {
    expect(isSupportedImage({ mimeType, base64: encode('hello') })).toBe(false);
  });

  it('rejects an image declared as another image type', () => {
    const base64 = encode(HEADERS['image/png']);

    expect(isSupportedImage({ mimeType: 'image/jpeg', base64 })).toBe(false);
  });

  it.each([
    'text/plain',
    'image/svg+xml',
    'image/webp',
    'image/x',
    'constructor',
    '',
    1,
  ])('rejects the type %j', mimeType => {
    const base64 = encode(HEADERS['image/png']);

    expect(isSupportedImage({ mimeType, base64 })).toBe(false);
  });

  it.each(['', 'not base64!', `${encode(HEADERS['image/png'])}) text`, null])(
    'rejects the data %j',
    base64 => {
      expect(isSupportedImage({ mimeType: 'image/png', base64 })).toBe(false);
    }
  );

  it.each([null, undefined, 'image', 1])('rejects the value %j', image => {
    expect(isSupportedImage(image)).toBe(false);
  });
});
