import { randomBytes } from 'crypto';
import sharp, { type Channels, type Sharp } from 'sharp';
import { describe, expect, it } from 'vitest';
import { getMaxFileSize, PngBudget } from './converted-png';

// Noise does not compress, so its PNG is as large as its raw pixels
function noise(width: number, height: number, channels: Channels = 3) {
  return sharp(randomBytes(width * height * channels), {
    raw: { width, height, channels },
  });
}

async function convert(images: Sharp[], maxBytes: number) {
  const budget = new PngBudget(maxBytes);
  const getters = [];
  for (const image of images) getters.push(await budget.add(image));

  return Promise.all(
    getters.map(async getFile => {
      const data = await getFile();
      const { width, height, channels } = await sharp(data).metadata();
      return { bytes: data.length, width, height, channels };
    })
  );
}

describe('getMaxFileSize', () => {
  it.each([
    { name: 'no files', sizes: [], expected: Infinity },
    { name: 'files that fit', sizes: [40, 60], expected: Infinity },
    { name: 'files of the same size', sizes: [60, 60, 60, 60], expected: 25 },
    {
      name: 'small files next to a large one',
      sizes: [5, 500, 5],
      expected: 90,
    },
    {
      name: 'small files next to large ones',
      sizes: [90, 10, 70],
      expected: 45,
    },
  ])('works out the limit for $name', ({ sizes, expected }) => {
    expect(getMaxFileSize(sizes, 100)).toBe(expected);
  });
});

describe('PngBudget', () => {
  it('keeps all pixels when the files fit together', async () => {
    const icons = Array.from({ length: 20 }, () => noise(8, 8));

    const [photo] = await convert([noise(200, 150), ...icons], 100_000);

    expect(photo).toMatchObject({ width: 200, height: 150 });
  });

  it('gives the space that small files do not need to large ones', async () => {
    const [icon, photo] = await convert(
      [noise(10, 10), noise(400, 300)],
      200_000
    );

    expect(icon.width).toBe(10);
    expect(photo.bytes).toBeLessThanOrEqual(200_000 - icon.bytes);
    expect(photo.bytes).toBeGreaterThan(170_000);
    expect(photo.width / photo.height).toBeCloseTo(4 / 3, 1);
  });

  it('keeps a file that did not fit at first', async () => {
    const [large, small] = await convert(
      [noise(300, 100), noise(100, 100)],
      100_000
    );

    expect(large.width).toBeLessThan(300);
    expect(small.width).toBe(100);
    expect(large.bytes + small.bytes).toBeLessThanOrEqual(100_000);
  });

  it('stays in the budget when the scaled image compresses worse', async () => {
    // Single lines are easy to compress, until scaling blurs them into others
    const lines = Buffer.alloc(500 * 500 * 3);
    for (let y = 0; y < 500; y++) {
      lines.fill(y % 7 === 0 ? 255 : (y * 37) % 256, y * 1500, (y + 1) * 1500);
    }
    for (let i = 0; i < lines.length; i += 3 * 97) lines[i] ^= 255;
    const image = sharp(lines, {
      raw: { width: 500, height: 500, channels: 3 },
    });

    const [file] = await convert([image], 4000);

    expect(file.bytes).toBeLessThanOrEqual(4000);
  });

  it('keeps transparency', async () => {
    const [file] = await convert([noise(200, 200, 4)], 50_000);

    expect(file.width).toBeLessThan(200);
    expect(file.channels).toBe(4);
  });
});
