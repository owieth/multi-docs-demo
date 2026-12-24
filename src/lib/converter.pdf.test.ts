import type { StyleConfig } from '@/types';
import {
  execFile,
  execFileSync,
  spawnSync,
  type ExecFileOptions,
} from 'child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { crc32 } from 'zlib';
import {
  IMAGE_LIST_FILE,
  PANDOC_FORMAT,
  SELF_CONTAINED_FILTER,
} from './pandoc-filter';

vi.mock('child_process', async importOriginal => ({
  ...(await importOriginal<typeof import('child_process')>()),
  execFile: vi.fn(),
}));

const styles: StyleConfig = {
  fontFamily: 'Lato',
  primaryColor: '#112233',
  secondaryColor: '#445566',
};

const FONT_URL = 'https://fonts.gstatic.com/s/lato/regular.ttf';
const FONT_CSS = `@font-face { font-family: 'Lato'; src: url(${FONT_URL}) format('truetype'); }`;

interface Run {
  file: string;
  args: string[];
  options: ExecFileOptions;
}

interface PandocRun extends Run {
  template: string;
  markdown: string;
}

interface EngineRun extends Run {
  html: string;
  images: Record<string, Buffer>;
}

let convertToPdf: typeof import('./converter').convertToPdf;
let ImageLimitError: typeof import('./converter').ImageLimitError;
let runs: PandocRun[];
let engineRuns: EngineRun[];
let failure: Error | null;
let documentImages: string[]; // Data URIs that pandoc finds in the document

function readOption(args: string[], name: string) {
  return args.find(arg => arg.startsWith(`${name}=`))!.slice(name.length + 1);
}

beforeEach(async () => {
  vi.resetModules(); // Start with an empty font cache
  ({ convertToPdf, ImageLimitError } = await import('./converter'));
  runs = [];
  engineRuns = [];
  failure = null;
  documentImages = [];
  vi.mocked(execFile).mockImplementation(((
    file: string,
    args: string[],
    options: ExecFileOptions,
    callback: (error: Error | null, output: object) => void
  ) => {
    const cwd = String(options.cwd);
    if (file === 'pandoc') {
      runs.push({
        file,
        args,
        options,
        template: readFileSync(readOption(args, '--template'), 'utf-8'),
        markdown: readFileSync(args[0], 'utf-8'),
      });
      writeFileSync(join(cwd, IMAGE_LIST_FILE), documentImages.join('\n'));
      writeFileSync(
        args[args.indexOf('-o') + 1],
        documentImages
          .map((_, i) => `<img\nsrc="image-${i + 1}" alt="x" />`)
          .join('')
      );
    } else {
      const imageDir = args[args.indexOf('--allow') + 1];
      engineRuns.push({
        file,
        args,
        options,
        html: readFileSync(args.at(-2)!, 'utf-8'),
        images: Object.fromEntries(
          readdirSync(imageDir).map(name => [
            `images/${name}`,
            readFileSync(join(imageDir, name)),
          ])
        ),
      });
      writeFileSync(args.at(-1)!, 'pdf');
    }
    callback(failure, { stdout: '', stderr: '' });
  }) as unknown as typeof execFile);

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url === FONT_URL ? new Response('font-bytes') : new Response(FONT_CSS)
    )
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('convertToPdf', () => {
  it('starts no process for a document that is too long', async () => {
    await expect(
      convertToPdf({ markdown: 'a\n\n'.repeat(50_001), styles })
    ).rejects.toThrow(/too long to export/);
    expect(execFile).not.toHaveBeenCalled();
  });

  it('runs the PDF engine without file, network or script access', async () => {
    await convertToPdf({ markdown: 'text', styles });

    expect(runs[0].file).toBe('pandoc');
    expect(runs[0].args).toContainEqual(
      expect.stringMatching(/^--lua-filter=/)
    );
    expect(readOption(runs[0].args, '--from')).toBe(PANDOC_FORMAT);
    const { file, args, options } = engineRuns[0];
    expect(file).toBe('wkhtmltopdf');
    expect(args).toEqual(
      expect.arrayContaining([
        '--disable-local-file-access',
        '--disable-javascript',
        '--proxy',
      ])
    );
    expect(args.filter(arg => arg === '--allow')).toHaveLength(1);
    expect(args[args.indexOf('--allow') + 1]).toBe(
      join(String(options.cwd), 'images')
    );
    expect(args).not.toContain('--enable-local-file-access');
  });

  it('stops pandoc and the PDF engine after 30 seconds in total', async () => {
    vi.spyOn(Date, 'now').mockReturnValueOnce(0).mockReturnValueOnce(10_000);
    vi.mocked(Date.now).mockReturnValueOnce(25_000);

    await convertToPdf({ markdown: 'text', styles });

    expect(runs[0].options).toMatchObject({
      timeout: 20_000,
      killSignal: 'SIGKILL',
    });
    expect(engineRuns[0].options).toMatchObject({
      timeout: 5_000,
      killSignal: 'SIGKILL',
    });
  });

  it('embeds the font files in the template', async () => {
    await convertToPdf({ markdown: 'text', styles });

    const data = Buffer.from('font-bytes').toString('base64');
    expect(runs[0].template).toContain(`data:font/ttf;base64,${data}`);
    expect(runs[0].template).not.toContain('https://');
  });

  it.each([
    {
      name: 'the CSS request is rejected',
      respond: async () => new Response(null, { status: 400 }),
      reason: /googleapis.*400/,
    },
    {
      name: 'a font file is unavailable',
      respond: async (url: unknown) =>
        url === FONT_URL
          ? new Response(null, { status: 404 })
          : new Response(FONT_CSS),
      reason: /gstatic.*404/,
    },
    {
      name: 'the network fails',
      respond: async () => {
        throw new Error('offline');
      },
      reason: /offline/,
    },
  ])('warns and uses a fallback font when $name', async options => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(fetch).mockImplementation(options.respond);

    const pdf = await convertToPdf({ markdown: 'text', styles });

    expect(pdf.toString()).toBe('pdf');
    expect(runs[0].template).not.toContain('@font-face');
    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('"Lato"'),
      expect.objectContaining({
        message: expect.stringMatching(options.reason),
      })
    );
  });

  it('uses only weights that every font has', async () => {
    await convertToPdf({ markdown: 'text', styles });

    const [url] = vi.mocked(fetch).mock.calls[0];
    expect(url).toContain(':wght@400;700&');
    const weights = runs[0].template.matchAll(/font-weight: (\w+);/g);
    expect([...weights].map(([, weight]) => weight)).toEqual(
      Array(5).fill('700') // Headings, table headers and bold text
    );
  });

  it('wraps long words', async () => {
    await convertToPdf({ markdown: 'text', styles });

    const [, body] = runs[0].template.match(/\bbody \{([^}]*)\}/)!;
    expect(body).toContain('word-wrap: break-word;');
  });

  it('stops waiting for fonts after 10 seconds', async () => {
    const timeout = new AbortController();
    const abortTimeout = vi
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(timeout.signal);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(fetch).mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init!.signal!.addEventListener('abort', () =>
            reject(init!.signal!.reason)
          );
          timeout.abort();
        })
    );

    const pdf = await convertToPdf({ markdown: 'text', styles });

    expect(pdf.toString()).toBe('pdf');
    expect(abortTimeout).toHaveBeenCalledWith(10_000);
    expect(warn).toHaveBeenCalledOnce();
  });

  it('loads each font once, also for parallel exports', async () => {
    const lato = { markdown: 'text', styles };
    await Promise.all([convertToPdf(lato), convertToPdf(lato)]);
    await convertToPdf(lato);
    expect(fetch).toHaveBeenCalledTimes(2); // CSS and font file

    await convertToPdf({ ...lato, styles: { ...styles, fontFamily: 'Inter' } });
    expect(fetch).toHaveBeenCalledTimes(4);

    for (const { template } of runs) {
      expect(template).toContain('data:font/ttf;base64,');
    }
  });

  it('tries again after a failed font request', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'));

    await convertToPdf({ markdown: 'text', styles });
    await convertToPdf({ markdown: 'text', styles });

    expect(runs[0].template).not.toContain('@font-face');
    expect(runs[1].template).toContain('@font-face');
  });

  it('uses a separate directory for exports in the same millisecond', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(0);

    await Promise.all(
      Array.from({ length: 6 }, () =>
        convertToPdf({ markdown: 'text', styles })
      )
    );

    expect(new Set(runs.map(run => run.options.cwd)).size).toBe(6);
  });

  it('removes its files after success and failure', async () => {
    await convertToPdf({ markdown: 'text', styles });
    failure = new Error('broken');
    await expect(convertToPdf({ markdown: 'text', styles })).rejects.toThrow(
      'broken'
    );

    expect(runs).toHaveLength(2);
    for (const { options } of runs) {
      expect(existsSync(String(options.cwd))).toBe(false);
    }
  });

  it('names an installed monospaced font for code', async () => {
    await convertToPdf({ markdown: 'text', styles });

    expect(runs[0].template).toMatch(
      /\bcode \{\s+font-family: [^;]*'FreeMono', monospace;/
    );
  });

  it('wraps long inline code', async () => {
    await convertToPdf({ markdown: 'text', styles });

    const [, code] = runs[0].template.match(/\n {4}code \{([^}]*)\}/)!;
    expect(code).toContain('word-wrap: break-word;');
  });

  it('wraps long lines of code', async () => {
    await convertToPdf({ markdown: 'text', styles });

    const [, pre] = runs[0].template.match(/\bpre \{([^}]*)\}/)!;
    expect(pre).toContain('white-space: pre-wrap;');
    expect(pre).toContain('word-wrap: break-word;');
    expect(pre).not.toContain('overflow');
  });

  it('keeps style values literal in the pandoc template', async () => {
    await convertToPdf({
      markdown: 'text',
      styles: { ...styles, fontFamily: '$name$' },
    });

    expect(runs[0].template).toContain('$$name$$');
    expect(runs[0].template.match(/\$body\$/g)).toHaveLength(1);
  });
});

function solidImage(width: number, height: number) {
  return sharp({ create: { width, height, channels: 3, background: 'blue' } });
}

// A small file whose header claims the given size
async function pngWithSize(width: number, height: number) {
  const png = await solidImage(1, 1).png().toBuffer();
  png.writeUInt32BE(width, 16);
  png.writeUInt32BE(height, 20);
  png.writeUInt32BE(crc32(png.subarray(12, 29)), 29);
  return png;
}

function dataUri(data: Buffer, mimeType = 'image/png') {
  return `data:${mimeType};base64,${data.toString('base64')}`;
}

describe('PDF images', () => {
  async function exportImages(...uris: string[]) {
    documentImages = uris;
    await convertToPdf({ markdown: 'text', styles });
    const [{ html, images }] = engineRuns;
    return { html, images: Object.values(images), names: Object.keys(images) };
  }

  it('keeps images of up to 25 megapixels unchanged', async () => {
    const png = await pngWithSize(5000, 5000);
    const jpeg = await solidImage(30, 20).jpeg().toBuffer();

    const { html, images } = await exportImages(dataUri(png), dataUri(jpeg));

    expect(html).toBe(
      '<img src="images/1.png" alt="x" /><img src="images/2.jpg" alt="x" />'
    );
    expect(images[0].equals(png)).toBe(true);
    expect(images[1].equals(jpeg)).toBe(true);
  });

  it('scales a photo over 25 megapixels down and turns it upright', async () => {
    const photo = await solidImage(5920, 4440)
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();

    const { images } = await exportImages(dataUri(photo, 'image/jpeg'));

    const { format, width, height } = await sharp(images[0]).metadata();
    expect([format, width, height]).toEqual(['jpeg', 3000, 4000]);
  });

  it.each(['gif', 'webp'] as const)('converts %s to PNG', async format => {
    const data = await solidImage(30, 20).toFormat(format).toBuffer();

    const { names, images } = await exportImages(dataUri(data));

    expect(names).toEqual(['images/1.png']);
    expect(await sharp(images[0]).metadata()).toMatchObject({
      format: 'png',
      width: 30,
      height: 20,
    });
  });

  it('rejects larger images from their header', async () => {
    const image = await pngWithSize(8000, 8000);

    await expect(exportImages(dataUri(image))).rejects.toThrow(
      new ImageLimitError('Images must not have more than 51 megapixels')
    );
    expect(engineRuns).toHaveLength(0);
  });

  it('rejects images with an extremely long side', async () => {
    const image = await pngWithSize(1, 65_536);

    await expect(exportImages(dataUri(image))).rejects.toThrow(
      new ImageLimitError(
        'Images must not be wider or higher than 65535 pixels'
      )
    );
    expect(engineRuns).toHaveLength(0);
  });

  it.each([
    { elapsed: 5_000, seconds: 10 },
    { elapsed: 27_000, seconds: 3 },
    { elapsed: 29_999, seconds: 1 },
  ])(
    'gives an image $seconds seconds after $elapsed ms',
    async ({ elapsed, seconds }) => {
      const gif = await solidImage(30, 20).gif().toBuffer();
      const timeout = vi.spyOn(sharp.prototype, 'timeout');
      vi.spyOn(Date, 'now').mockReturnValue(elapsed).mockReturnValueOnce(0); // Start of the export

      await exportImages(dataUri(gif));

      expect(timeout).toHaveBeenCalledExactlyOnceWith({ seconds });
    }
  );

  it('checks no more images when the time is up', async () => {
    const png = await solidImage(1, 1).png().toBuffer();
    vi.spyOn(Date, 'now').mockReturnValue(30_000).mockReturnValueOnce(0);

    await expect(exportImages(dataUri(png))).rejects.toThrow(
      'took longer than 30 seconds'
    );
    expect(engineRuns).toHaveLength(0);
  });

  it('does not scale a JPEG with too many scans', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const jpeg = await solidImage(1, 1).jpeg().toBuffer();
    const size = jpeg.indexOf(Buffer.from([0xff, 0xc0])) + 5;
    jpeg.writeUInt16BE(6000, size);
    jpeg.writeUInt16BE(8000, size + 2);
    const scans = Buffer.alloc(200, Buffer.from([0xff, 0xda]));

    const { html } = await exportImages(
      dataUri(Buffer.concat([jpeg, scans]), 'image/jpeg')
    );

    expect(html).toBe('[Image could not be embedded]');
    expect(consoleError).toHaveBeenCalledExactlyOnceWith(
      expect.any(String),
      new Error('JPEG has too many scans')
    );
  });

  it('limits the pixels of all images in a document', async () => {
    const images = await Promise.all([
      pngWithSize(5000, 5000),
      pngWithSize(5000, 4999),
      pngWithSize(5000, 4998),
      pngWithSize(8000, 6250),
    ]);

    await expect(
      exportImages(...images.map(image => dataUri(image)))
    ).rejects.toThrow(ImageLimitError);
    expect(engineRuns).toHaveLength(0);
  });

  it('limits the number of images in a document', async () => {
    const png = await solidImage(1, 1).png().toBuffer();
    const uris = Array.from({ length: 101 }, (_, i) =>
      dataUri(png, `image/x${i}`)
    );

    await expect(exportImages(...uris)).rejects.toThrow(ImageLimitError);
  });

  it('shows a note for SVG and unreadable images', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});

    const { html, images } = await exportImages(
      dataUri(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')),
      'data:image/png,text',
      'data:image/png;base64,%'
    );

    expect(html).toBe('[Image could not be embedded]'.repeat(3));
    expect(images).toHaveLength(0);
    expect(consoleError).toHaveBeenCalledTimes(3);
  });

  it('saves the uploaded image once, however often it is used', async () => {
    const png = await solidImage(30, 20).png().toBuffer();
    documentImages = ['data:image/upload,'];

    await convertToPdf({
      markdown: '[IMAGE_PLACEHOLDER]\n'.repeat(3),
      styles,
      image: { base64: png.toString('base64'), mimeType: 'image/png' },
    });

    expect(runs[0].markdown).toBe('![image](data:image/upload,)\n'.repeat(3));
    expect(engineRuns[0].images).toEqual({ 'images/1.png': png });
  });
});

const hasPandoc = spawnSync('pandoc', ['--version']).status === 0;

// CI must run these tests, so they fail there when pandoc is missing
describe.skipIf(!hasPandoc && !process.env.CI)('SELF_CONTAINED_FILTER', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'filter-test-'));
    writeFileSync(join(dir, 'filter.lua'), SELF_CONTAINED_FILTER);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true });
  });

  function render(markdown: string) {
    return execFileSync(
      'pandoc',
      [
        '-f',
        PANDOC_FORMAT,
        '-t',
        'html',
        '--wrap=none',
        '--lua-filter',
        join(dir, 'filter.lua'),
      ],
      { input: markdown, encoding: 'utf-8', cwd: dir }
    );
  }

  function readImageList() {
    return readFileSync(join(dir, IMAGE_LIST_FILE), 'utf-8');
  }

  it('drops HTML tags but keeps text and line breaks', () => {
    const html = render('one<br>two <b class="x">three</b>');

    expect(html).toMatch(/one<br \/>\s*two three/);
    expect(html).not.toContain('<b ');
  });

  it('drops HTML blocks', () => {
    expect(render('<object data="a"></object>\n\ntext').trim()).toBe(
      '<p>text</p>'
    );
  });

  it('lists embedded images and keeps their size', () => {
    const html = render('a ![alt](data:image/png;base64,AA==){width=50%}');

    expect(html).toContain('<img src="image-1"');
    expect(html).toMatch(/width:50(\.0)?%/);
    expect(readImageList()).toBe('data:image/png;base64,AA==\n');
  });

  it('lists each image once, wherever the document uses it', () => {
    const html = render(
      [
        '![a][ref] ![b][ref] [![c](DATA:image/gif;base64,BB==)](#d)',
        '| ![d][ref] |\n|---|\n| ![e](data:image/svg+xml,x) |',
        'Note[^1]\n\n[^1]: ![f](data:image/gif;base64,CC==)',
        '[ref]: data:image/png;base64,AA==',
      ].join('\n\n')
    );

    expect(html).not.toMatch(/data:/i);
    expect(html.match(/src="image-1"/g)).toHaveLength(3);
    expect(readImageList().trim().split('\n').sort()).toEqual([
      'DATA:image/gif;base64,BB==',
      'data:image/gif;base64,CC==',
      'data:image/png;base64,AA==',
      'data:image/svg+xml,x',
    ]);
  });

  it.each([
    '![My garden](data:image/png;base64,AA==)',
    '![My garden](data:image/png;base64,AA== "Title")',
    '- ![My garden](data:image/png;base64,AA==)',
    '> ![My garden](data:image/png;base64,AA==)',
  ])('prints no caption for %s', markdown => {
    const html = render(markdown);

    expect(html).toMatch(/<img\s[^>]*alt="My garden"/);
    expect(html).not.toContain('<fig');
    expect(html.replace(/<[^>]*>/g, '').trim()).toBe('');
  });

  it('replaces linked images with their alt text', () => {
    expect(render('![alt text](https://example.com/a.png)').trim()).toBe(
      '<p>alt text</p>'
    );
    expect(render('a ![alt](image.png)')).not.toContain('<img');
  });

  describe('long words in tables', () => {
    const address = `https://example.com/${'docs/'.repeat(20)}`;

    it('lets long addresses break after separators', () => {
      const html = render(
        `| Name | Address |\n|---|---|\n| ordinary words | <${address}?a=1&b=2> |`
      );

      expect(html).toContain('/<wbr>docs/docs/<wbr>docs/docs/<wbr>');
      expect(html).toContain(`href="${address}?a=1&amp;b=2"`);
      expect(html).toContain('<td>ordinary words</td>');
    });

    it('lets long words without separators break after 40 characters', () => {
      const html = render(`| a |\n|---|\n| ${'ä'.repeat(100)} |`);

      const part = 'ä'.repeat(40);
      expect(html).toContain(`>${part}<wbr>${part}<wbr>${'ä'.repeat(20)}<`);
    });

    it('adds few breaks to a cell with many separators', () => {
      const html = render(`| a |\n|---|\n| ${'/'.repeat(92)} |`);

      expect(html.match(/<wbr>/g)).toHaveLength(9);
    });

    it('keeps accents with their letters', () => {
      const html = render(`| a |\n|---|\n| b${'a\u0308'.repeat(100)} |`);

      expect(html).toContain('<wbr>');
      expect(html).not.toContain('<wbr>\u0308');
    });

    it.each([
      '| Name | Mail | Website | Phone |\n|---|---|---|---|\n| Alexandra Musterfrau | alexandra.musterfrau@example.com | https://www.example.com/team | +41 44 000 00 00 |',
      `| a | b |\n|---|---|\n| https://example.com/docs/getting-started/setup | ${'word '.repeat(30)} |`,
      `| a |\n|---|\n| Donaudampfschifffahrt | \n\n${address}`,
      `|${' Donaudampfschifffahrt |'.repeat(8)}\n|${'---|'.repeat(8)}`,
    ])('adds no breaks to %j', markdown => {
      expect(render(markdown)).not.toContain('<wbr>');
    });
  });

  it('keeps web, mail and anchor links only', () => {
    const html = render(
      '[a](https://example.com) [b](mailto:a@example.com) [c](#d) [e](f.html)'
    );

    expect(html.match(/<a /g)).toHaveLength(3);
    expect(html).not.toContain('f.html');
  });

  it('removes custom attributes', () => {
    expect(render('[text]{style="color:red"}')).not.toContain('style');
  });
});
