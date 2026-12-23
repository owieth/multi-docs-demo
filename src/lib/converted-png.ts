import type { Sharp } from 'sharp';

interface ConvertedPng {
  image: Sharp;
  bytes: number;
  width: number;
  pixels: number;
  channels: number;
  data: Buffer | null; // Left out when it does not fit, to save memory
}

// The largest size per file with which all files together fit into the budget.
// Files below it leave their unused share to the others.
export function getMaxFileSize(sizes: number[], budget: number): number {
  let rest = budget;
  let count = sizes.length;
  for (const size of sizes.toSorted((a, b) => a - b)) {
    if (size > rest / count) return rest / count;
    rest -= size;
    count--;
  }
  return Infinity;
}

// Converts images to PNG files that together take up to a number of bytes. When
// they would take more, the largest ones get fewer pixels.
export class PngBudget {
  private readonly pngs: ConvertedPng[] = [];
  private keptBytes = 0;

  constructor(private readonly maxBytes: number) {}

  // Returns a function that gives the file, for use after all images are added
  async add(image: Sharp): Promise<() => Promise<Buffer>> {
    const { data, info } = await image
      .clone()
      .png()
      .toBuffer({ resolveWithObject: true });
    const fits = this.keptBytes + data.length <= this.maxBytes;
    if (fits) this.keptBytes += data.length;

    const png: ConvertedPng = {
      image,
      bytes: data.length,
      width: info.width,
      pixels: info.width * info.height,
      channels: info.channels,
      data: fits ? data : null,
    };
    this.pngs.push(png);
    return () => this.getFile(png);
  }

  private async getFile(png: ConvertedPng): Promise<Buffer> {
    const maxFileSize = getMaxFileSize(
      this.pngs.map(({ bytes }) => bytes),
      this.maxBytes
    );
    if (png.bytes <= maxFileSize) {
      return png.data ?? (await png.image.clone().png().toBuffer());
    }

    png.data = null;
    // Most images compress about as well as before. With 8 bits per channel, a
    // PNG is hardly ever larger than its raw pixels, which covers all others.
    const likely = await scaleToPixels(
      png,
      maxFileSize / ((1.05 * png.bytes) / png.pixels)
    );
    return likely.length <= maxFileSize
      ? likely
      : await scaleToPixels(png, maxFileSize / png.channels);
  }
}

function scaleToPixels(png: ConvertedPng, maxPixels: number): Promise<Buffer> {
  const scale = Math.min(1, Math.sqrt(maxPixels / png.pixels));
  return png.image
    .clone()
    .resize({ width: Math.max(1, Math.floor(png.width * scale)) })
    .toColourspace('srgb')
    .png()
    .toBuffer();
}
