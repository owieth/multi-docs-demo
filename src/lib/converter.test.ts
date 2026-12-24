import type { StyleConfig } from '@/types';
import { randomBytes } from 'crypto';
import { Document, ImageRun, Packer, Paragraph } from 'docx';
// @ts-expect-error jsdom comes without types
import { JSDOM } from 'jsdom';
import JSZip from 'jszip';
import { marked, Tokens } from 'marked';
import sharp, { type Stats } from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PngBudget } from './converted-png';
import {
  convertToDocx,
  ExportTimeoutError,
  hexToDocxColor,
  ImageLimitError,
  parseInlineTokens,
  type ConvertOptions,
} from './converter';
import { DocumentLimitError } from './text-limit';

const styles: StyleConfig = {
  fontFamily: 'Lato',
  primaryColor: '#112233',
  secondaryColor: '#445566',
};

const { PngBudget: RealPngBudget } =
  await vi.importActual<typeof import('./converted-png')>('./converted-png');

vi.mock('./converted-png', async importOriginal => {
  const original = await importOriginal<typeof import('./converted-png')>();
  return {
    ...original,
    PngBudget: vi.fn(function (maxBytes: number) {
      return new original.PngBudget(maxBytes);
    }),
  };
});

const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"></svg>';

// Each level multiplies the elements sharp would have to resolve
const NESTED_SVG = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><defs><path id="u0" d="M0 0h1v1z"/>${Array.from(
  { length: 8 },
  (_, i) => `<g id="u${i + 1}">${`<use xlink:href="#u${i}"/>`.repeat(6)}</g>`
).join('')}</defs><use xlink:href="#u8"/></svg>`;

const image: ConvertOptions['image'] = {
  base64: PNG_BASE64,
  mimeType: 'image/png',
};

function parseRun(xml: string) {
  return {
    text: xml.includes('<w:br/>')
      ? '\n'
      : (xml.match(/<w:t[^>]*>([^<]*)<\/w:t>/)?.[1] ?? ''),
    bold: xml.includes('<w:b/>'),
    italics: xml.includes('<w:i/>'),
    strike: xml.includes('<w:strike/>'),
    font: xml.match(/<w:rFonts [^>]*w:ascii="([^"]*)"/)?.[1],
    size: Number(xml.match(/<w:sz w:val="(\d+)"/)?.[1]),
    color: xml.match(/<w:color w:val="([^"]*)"/)?.[1],
  };
}

function parseParagraph(xml: string) {
  const runs = (xml.match(/<w:r>[^]*?<\/w:r>/g) ?? []).map(parseRun);
  return {
    runs,
    text: runs.map(run => run.text).join(''),
    style: xml.match(/<w:pStyle w:val="([^"]*)"/)?.[1],
    isListItem: xml.includes('<w:numPr>'),
    level: Number(xml.match(/<w:ilvl w:val="(\d+)"/)?.[1]),
    numberingId: xml.match(/<w:numId w:val="(\d+)"/)?.[1],
    indent: Number(xml.match(/<w:ind [^>]*w:left="(\d+)"/)?.[1] ?? 0),
    hasImage: xml.includes('<w:drawing>'),
    hasRule: /<w:pBdr><w:bottom /.test(xml),
  };
}

async function readParagraphs(docx: Buffer) {
  const zip = await JSZip.loadAsync(docx);
  const xml = await zip.file('word/document.xml')!.async('string');
  return (xml.match(/<w:p>[^]*?<\/w:p>/g) ?? []).map(parseParagraph);
}

function solidImage(width: number, height: number) {
  return sharp({ create: { width, height, channels: 3, background: 'blue' } });
}

function markdownImage(data: Buffer) {
  return `![x](data:image/png;base64,${data.toString('base64')})`;
}

// Repeats the last scan of a progressive JPEG with a single color, as a first
// scan of its coefficients, which decoders accept any number of times
function withScans(jpeg: Buffer, count: number) {
  const marker = Buffer.from([0xff, 0xda]);
  const existing = jpeg.toString('latin1').split('\xff\xda').length - 1;
  const scan = Buffer.from(jpeg.subarray(jpeg.lastIndexOf(marker), -2));
  scan[9] = 0;
  return Buffer.concat([
    jpeg.subarray(0, -2),
    ...Array(count - existing).fill(scan),
    jpeg.subarray(-2),
  ]);
}

async function embedImage(data: Buffer) {
  const docx = await convertToDocx({
    markdown: '[IMAGE_PLACEHOLDER]',
    styles,
    image: { base64: data.toString('base64'), mimeType: 'image/png' },
  });
  const zip = await JSZip.loadAsync(docx);
  const xml = await zip.file('word/document.xml')!.async('string');
  const [, cx, cy] = xml.match(/<wp:extent cx="(\d+)" cy="(\d+)"/) ?? [];
  const [file] = zip.file(/^word\/media\//);
  return {
    size: [Number(cx) / 9525, Number(cy) / 9525], // EMU per pixel
    extension: file?.name.split('.').pop(),
    data: await file?.async('nodebuffer'),
  };
}

async function renderInline(markdown: string) {
  const [paragraph] = marked.lexer(markdown) as Tokens.Paragraph[];
  const children = parseInlineTokens(paragraph.tokens, styles, new Map());
  const doc = new Document({
    sections: [{ children: [new Paragraph({ children })] }],
  });
  const [rendered] = await readParagraphs(await Packer.toBuffer(doc));
  return rendered.runs;
}

async function renderDocx(
  markdown: string,
  options: Partial<ConvertOptions> = {}
) {
  return readParagraphs(await convertToDocx({ markdown, styles, ...options }));
}

describe('hexToDocxColor', () => {
  it('removes the leading hash', () => {
    expect(hexToDocxColor('#1a2B3c')).toBe('1a2B3c');
  });

  it('keeps a color without a hash unchanged', () => {
    expect(hexToDocxColor('1a2b3c')).toBe('1a2b3c');
  });
});

describe('parseInlineTokens', () => {
  it('returns no runs without tokens', () => {
    expect(parseInlineTokens(undefined, styles, new Map())).toEqual([]);
  });

  it('renders plain text in the configured font at 11pt', async () => {
    expect(await renderInline('plain')).toEqual([
      {
        text: 'plain',
        bold: false,
        italics: false,
        strike: false,
        font: 'Lato',
        size: 22,
        color: undefined,
      },
    ]);
  });

  it('applies bold and italics only to the marked text', async () => {
    expect(await renderInline('a **b** *c*')).toMatchObject([
      { text: 'a ', bold: false, italics: false },
      { text: 'b', bold: true, italics: false },
      { text: ' ', bold: false, italics: false },
      { text: 'c', bold: false, italics: true },
    ]);
  });

  it('combines nested bold and italics', async () => {
    expect(await renderInline('**a *b***')).toMatchObject([
      { text: 'a ', bold: true, italics: false },
      { text: 'b', bold: true, italics: true },
    ]);
  });

  it('renders inline code in a monospace font and keeps outer formatting', async () => {
    expect(await renderInline('`a` **`b`**')).toMatchObject([
      { text: 'a', font: 'Courier New', bold: false },
      { text: ' ', font: 'Lato' },
      { text: 'b', font: 'Courier New', bold: true },
    ]);
  });

  it('keeps the text and formatting of links', async () => {
    expect(
      await renderInline('[go **now**](https://example.com)')
    ).toMatchObject([
      { text: 'go ', bold: false },
      { text: 'now', bold: true },
    ]);
  });

  it('strikes through deleted text and keeps outer formatting', async () => {
    expect(await renderInline('a ~~b **c**~~')).toMatchObject([
      { text: 'a ', strike: false },
      { text: 'b ', strike: true, bold: false },
      { text: 'c', strike: true, bold: true },
    ]);
  });

  it('keeps escaped characters', async () => {
    const runs = await renderInline('5 \\* 3 \\_x\\_');

    expect(runs.map(run => run.text).join('')).toBe('5 * 3 _x_');
  });

  it('keeps hard line breaks', async () => {
    const runs = await renderInline('a  \nb');

    expect(runs.map(run => run.text)).toEqual(['a', '\n', 'b']);
  });

  it('falls back to the alt text of linked images', async () => {
    const runs = await renderInline('a ![logo](https://example.com/a.png)');

    expect(runs.map(run => run.text)).toEqual(['a ', 'logo']);
  });
});

describe('DOCX links', () => {
  async function renderLinks(markdown: string) {
    const zip = await JSZip.loadAsync(
      await convertToDocx({ markdown, styles })
    );
    const parse = async (path: string): Promise<XMLDocument> => {
      const xml = await zip.file(path)!.async('string');
      const { window } = new JSDOM(xml, { contentType: 'text/xml' }); // Throws for invalid XML
      return window.document;
    };
    const document = await parse('word/document.xml');
    const relationships = await parse('word/_rels/document.xml.rels');

    const targets = new Map(
      [...relationships.querySelectorAll('[TargetMode="External"]')].map(
        element => [element.getAttribute('Id'), element.getAttribute('Target')]
      )
    );
    const links = [...document.getElementsByTagName('w:hyperlink')].map(
      element => {
        const anchor = element.getAttribute('w:anchor');
        const target = targets.get(element.getAttribute('r:id'));
        return {
          text: element.textContent,
          address: anchor ? `${target}#${anchor}` : target,
          runs: (element.outerHTML.match(/<w:r>[^]*?<\/w:r>/g) ?? []).map(
            parseRun
          ),
        };
      }
    );
    return { document, links, targets };
  }

  it.each([
    ['a heading', '# [x](https://a.example/b)'],
    ['a list', '- a\n  1. [x](https://a.example/b)'],
    ['a table header', '| [x](https://a.example/b) |\n|---|\n| a |'],
    ['a table cell', '| a |\n|---|\n| [x](https://a.example/b) |'],
    ['a quote', '> [x](https://a.example/b)'],
    ['bold text', '**a [x](https://a.example/b)**'],
    ['a reference', '[x][ref]\n\n[ref]: https://a.example/b "Title"'],
  ])('writes a link in %s in the secondary color', async (_name, markdown) => {
    const { links } = await renderLinks(markdown);

    expect(links).toMatchObject([
      {
        text: 'x',
        address: 'https://a.example/b',
        runs: [{ color: '445566' }],
      },
    ]);
  });

  it('keeps formatting inside links', async () => {
    const { links } = await renderLinks(
      '[a **b** *c* `d`](https://a.example/)'
    );

    expect(links).toHaveLength(1);
    expect(links[0].runs).toMatchObject([
      { text: 'a ', bold: false },
      { text: 'b', bold: true },
      { text: ' ' },
      { text: 'c', italics: true },
      { text: ' ' },
      { text: 'd', font: 'Courier New', color: '445566' },
    ]);
  });

  it.each([
    ['https://a.example/?x=1&y=2', 'https://a.example/?x=1&y=2'],
    ['www.a.example', 'http://www.a.example/'],
    ['me@a.example', 'mailto:me@a.example'],
    ['[x](HTTPS://a.example/?x=1&amp;y=2)', 'https://a.example/?x=1&y=2'],
    [
      `[x](<https://a.example/a b?q="1"&r='2'>)`,
      'https://a.example/a%20b?q=%221%22&r=%272%27',
    ],
    ['[x](https://a.example/100%)', 'https://a.example/100%25'],
    ['[x](https://a.example/?d=5%&x=1)', 'https://a.example/?d=5%25&x=1'],
    ['[x](https://a.example/%20%2520%zz)', 'https://a.example/%20%2520%25zz'],
    ['[x](https://a.example/#b#c)', 'https://a.example/#b%23c'],
    ['[x](https://a.example/100%25#b)', 'https://a.example/100%25#b'],
    ['[x](https://a.example/ü)', 'https://a.example/%C3%BC'],
    [
      '[x](<mailto:me@a.example?subject=a b>)',
      'mailto:me@a.example?subject=a%20b',
    ],
  ])('writes the address of %s', async (markdown, address) => {
    const { links } = await renderLinks(markdown);

    expect(links.map(link => link.address)).toEqual([address]);
  });

  it.each([
    '#section',
    'notes.html',
    '//a.example',
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    'data:text/html,a',
    'file:///etc/hosts',
    'https://a b.example',
    'https://a.example:port/',
    'https://{tenant}.example.com/x',
    'https://%7Btenant%7D.example.com/x',
    'https://a"b.example/',
    'https://a`b.example/',
  ])('keeps the text of a link to %s only', async href => {
    const { document, links, targets } = await renderLinks(
      `a [**x**](<${href}>)`
    );

    expect(document.documentElement.textContent).toBe('a x');
    expect(document.documentElement.outerHTML).not.toContain('445566');
    expect(links).toEqual([]);
    expect(targets.size).toBe(0);
  });

  it('writes only addresses that follow RFC 3986', async () => {
    const characters = Array.from({ length: 0x180 - 0x20 }, (_, i) =>
      String.fromCodePoint(i + 0x20)
    ).filter(character => !'<>\\'.includes(character));
    const longFragment = 'x'.repeat(300); // Stays in the relationships file
    const markdown = [...characters, '%4', '%zz', '%7B', '😀']
      .flatMap(c => [
        `https://a${c}b.example/`,
        `https://u${c}v@a.example/`,
        `https://a.example/a${c}b?a${c}b#a${c}b`,
        `https://a.example/#a${c}${longFragment}`,
        `mailto:a${c}b@c.example?subject=a${c}b`,
      ])
      .map(href => `[x](<${href}>)`)
      .join('\n\n');

    const { targets } = await renderLinks(markdown);

    const uri =
      /^(?:https:\/\/(?:(?:[\w.~!$&'()*+,;=:-]|%[0-9A-F]{2})*@)?[\w.~!$&'()*+,;=-]+\/|mailto:)(?:[\w.~!$&'()*+,;=:@/-]|%[0-9A-F]{2})*(?:\?(?:[\w.~!$&'()*+,;=:@/?-]|%[0-9A-F]{2})*)?(?:#(?:[\w.~!$&'()*+,;=:@/?-]|%[0-9A-F]{2})*)?$/i;
    expect(targets.size).toBeGreaterThan(1000);
    expect([...targets.values()].filter(t => !uri.test(t!))).toEqual([]);
  });

  it('does not nest links', async () => {
    const { document, links } = await renderLinks(
      '[a <https://b.example> c](https://a.example/)'
    );

    expect(links).toMatchObject([
      { text: 'a https://b.example c', address: 'https://a.example/' },
    ]);
    expect(document.getElementsByTagName('w:externalHyperlink')).toHaveLength(
      0
    );
  });

  it('links images', async () => {
    const { document, links } = await renderLinks(
      `[![x](data:image/png;base64,${PNG_BASE64})](https://a.example/)`
    );

    expect(links).toMatchObject([{ address: 'https://a.example/' }]);
    expect(document.querySelector('hyperlink drawing')).not.toBeNull();
  });

  it('gives each of many links its own address', async () => {
    const addresses = Array.from(
      { length: 300 },
      (_, i) => `https://a.example/${i}`
    );

    const { links } = await renderLinks(addresses.join(' '));

    expect(links.map(link => link.address)).toEqual(addresses);
  });
});

describe('DOCX images', () => {
  it.each(['![image](placeholder)', '[IMAGE_PLACEHOLDER]'])(
    'embeds the given image for %s inside a paragraph',
    async placeholder => {
      expect(
        await renderDocx(`Before ${placeholder} after`, { image })
      ).toMatchObject([{ text: 'Before  after', hasImage: true }]);
    }
  );

  it('shares one run between all uses of an image', () => {
    const run = new ImageRun({
      type: 'png',
      data: Buffer.from(PNG_BASE64, 'base64'),
      transformation: { width: 1, height: 1 },
    });
    const text = '[IMAGE_PLACEHOLDER]';
    const [paragraph] = marked.lexer(text + text) as Tokens.Paragraph[];

    const runs = parseInlineTokens(
      paragraph.tokens,
      styles,
      new Map([[text, run]])
    );

    expect(runs).toHaveLength(2);
    expect(runs.every(use => use === run)).toBe(true);
  });

  it('stores an image once and gives each use its own id', async () => {
    const docx = await convertToDocx({
      markdown:
        '[IMAGE_PLACEHOLDER] [IMAGE_PLACEHOLDER]\n\n- [IMAGE_PLACEHOLDER]',
      styles,
      image,
    });
    const zip = await JSZip.loadAsync(docx);
    const xml = await zip.file('word/document.xml')!.async('string');

    const ids = [...xml.matchAll(/<wp:docPr id="(\d+)"/g)].map(([, id]) => id);
    expect(new Set(ids).size).toBe(3);
    expect(new Set(xml.match(/r:embed="[^"]+"/g)).size).toBe(1);
    expect(zip.file(/^word\/media\//)).toHaveLength(1);
  });

  it('embeds data URI images', async () => {
    expect(
      await renderDocx(`a ![dot](data:image/png;base64,${PNG_BASE64})`)
    ).toMatchObject([{ text: 'a ', hasImage: true }]);
  });

  it.each([
    { name: 'keeps small images', from: [80, 40], to: [80, 40] },
    { name: 'fits wide images', from: [1200, 300], to: [600, 150] },
    { name: 'fits tall images', from: [300, 1500], to: [180, 900] },
  ])('$name in proportion', async ({ from: [width, height], to }) => {
    const { size } = await embedImage(
      await solidImage(width, height).png().toBuffer()
    );

    expect(size).toEqual(to);
  });

  it.each([
    { format: 'png', extension: 'png' },
    { format: 'jpeg', extension: 'jpg' },
    { format: 'gif', extension: 'gif' },
  ] as const)(
    'embeds $format unchanged as $extension',
    async ({ format, extension }) => {
      const source = await solidImage(20, 10).toFormat(format).toBuffer();
      const embedded = await embedImage(source);

      expect(embedded.extension).toBe(extension);
      expect(embedded.data?.equals(source)).toBe(true);
    }
  );

  it('converts WebP to PNG', async () => {
    const embedded = await embedImage(
      await solidImage(20, 10).webp().toBuffer()
    );

    expect(embedded).toMatchObject({ extension: 'png', size: [20, 10] });
    expect((await sharp(embedded.data).metadata()).format).toBe('png');
  });

  it('scales converted images that are too large together', async () => {
    const photo = sharp(randomBytes(300 * 200 * 3), {
      raw: { width: 300, height: 200, channels: 3 },
    });
    const webp = await photo.clone().webp({ lossless: true }).toBuffer();
    const rotated = await photo
      .clone()
      .withMetadata({ orientation: 6 })
      .png()
      .toBuffer();
    const unchanged = await photo.clone().png().toBuffer();
    vi.mocked(PngBudget).mockImplementationOnce(function (maxBytes) {
      expect(maxBytes).toBe(50_000_000);
      return new RealPngBudget(100_000);
    });

    const docx = await convertToDocx({
      markdown: [webp, rotated, unchanged].map(markdownImage).join('\n\n'),
      styles,
    });

    const zip = await JSZip.loadAsync(docx);
    const files = await Promise.all(
      zip.file(/^word\/media\//).map(file => file.async('nodebuffer'))
    );
    const scaled = files.filter(file => !file.equals(unchanged));
    expect(scaled).toHaveLength(2);
    expect(scaled[0].length + scaled[1].length).toBeLessThanOrEqual(100_000);

    const xml = await zip.file('word/document.xml')!.async('string');
    const extents = [...xml.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"/g)];
    expect(extents.map(([, cx, cy]) => [+cx / 9525, +cy / 9525])).toEqual([
      [300, 200],
      [200, 300],
      [300, 200],
    ]);
  });

  it('turns photos with EXIF rotation upright', async () => {
    const embedded = await embedImage(
      await solidImage(20, 10)
        .withMetadata({ orientation: 6 })
        .jpeg()
        .toBuffer()
    );

    expect(embedded).toMatchObject({ extension: 'jpg', size: [10, 20] });
    expect(await sharp(embedded.data).metadata()).toMatchObject({
      width: 10,
      height: 20,
    });
  });

  it.each([
    { name: 'empty', corrupt: () => Buffer.alloc(0) },
    { name: 'non-image', corrupt: () => Buffer.from('not an image') },
    {
      name: 'truncated',
      corrupt: (png: Buffer) => png.subarray(0, png.length / 2),
    },
  ])('reports $name data instead of embedding it', async ({ corrupt }) => {
    const logError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const png = await solidImage(200, 200).png().toBuffer();

    const paragraphs = await renderDocx('Before\n\n[IMAGE_PLACEHOLDER]', {
      image: {
        base64: corrupt(png).toString('base64'),
        mimeType: 'image/png',
      },
    });

    expect(paragraphs).toMatchObject([
      { text: 'Before' },
      { text: '[Image could not be embedded]', hasImage: false },
    ]);
    expect(logError).toHaveBeenCalledOnce();
    logError.mockRestore();
  });

  it.each([
    { name: 'SVG', source: async () => Buffer.from(SVG) },
    { name: 'nested SVG', source: async () => Buffer.from(NESTED_SVG) },
    { name: 'TIFF', source: () => solidImage(20, 10).tiff().toBuffer() },
    {
      name: 'oversized',
      source: () => solidImage(5001, 5000).png().toBuffer(),
    },
  ])('reports $name images declared as PNG', async ({ source }) => {
    const logError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const base64 = (await source()).toString('base64');
    const paragraphs = await renderDocx(
      `[IMAGE_PLACEHOLDER]\n\n![x](data:image/png;base64,${base64})`,
      { image: { base64, mimeType: 'image/png' } }
    );

    expect(paragraphs).toMatchObject([
      { text: '[Image could not be embedded]', hasImage: false },
      { text: '[Image could not be embedded]', hasImage: false },
    ]);
    expect(logError).toHaveBeenCalledTimes(2);
    logError.mockRestore();
  });

  it('blocks the SVG loader of sharp', async () => {
    await expect(sharp(Buffer.from(SVG)).metadata()).rejects.toThrow();
  });

  it.each([
    { name: '100 small images', side: 1, limit: 100 },
    { name: '100 megapixels', side: 5000, limit: 4 },
  ])(
    'embeds at most $name per document',
    { timeout: 20_000 },
    async ({ side, limit }) => {
      const png = await solidImage(side, side).png().toBuffer();
      // A trailing byte makes every image distinct
      const images = Array.from({ length: limit + 1 }, (_, i) =>
        markdownImage(Buffer.concat([png, Buffer.from([i])]))
      );

      const paragraphs = await renderDocx(images.slice(1).join('\n\n'));

      expect(paragraphs.map(p => p.hasImage)).toEqual(Array(limit).fill(true));
      await expect(renderDocx(images.join('\n\n'))).rejects.toThrow(
        ImageLimitError
      );
    }
  );

  it.each([
    { width: 1, height: 65_536, message: '65535 pixels' },
    { width: 8000, height: 6400, message: '51 megapixels' },
  ])(
    'rejects an image of $width x $height pixels',
    { timeout: 20_000 },
    async ({ width, height, message }) => {
      const png = await solidImage(width, height).png().toBuffer();

      const docx = renderDocx(markdownImage(png));

      await expect(docx).rejects.toThrow(ImageLimitError);
      await expect(docx).rejects.toThrow(message);
    }
  );

  it.each(['text', '`[IMAGE_PLACEHOLDER]`'])(
    'ignores the uploaded image when the document is %j',
    async markdown => {
      const png = await solidImage(1, 65_536).png().toBuffer();

      const paragraphs = await renderDocx(markdown, {
        image: { base64: png.toString('base64'), mimeType: 'image/png' },
      });

      expect(paragraphs).toMatchObject([{ hasImage: false }]);
    }
  );

  it.each([
    { name: 'baseline JPEG', progressive: false },
    { name: 'progressive JPEG', progressive: true },
  ])('embeds a usual $name', async ({ progressive }) => {
    const jpeg = await solidImage(30, 20).jpeg({ progressive }).toBuffer();

    expect((await embedImage(jpeg)).data?.equals(jpeg)).toBe(true);
  });

  it.each([undefined, 6])(
    'embeds a JPEG with 100 scans but not with 101 (orientation %j)',
    async orientation => {
      const logError = vi.spyOn(console, 'error').mockImplementation(() => {});
      const jpeg = await solidImage(30, 20)
        .withMetadata({ orientation })
        .jpeg({ progressive: true })
        .toBuffer();

      expect((await embedImage(withScans(jpeg, 100))).data).toBeDefined();
      expect(logError).not.toHaveBeenCalled();
      expect((await embedImage(withScans(jpeg, 101))).data).toBeUndefined();
      expect(logError).toHaveBeenCalledExactlyOnceWith(
        expect.any(String),
        new Error('JPEG has too many scans')
      );
    }
  );
});

describe('DOCX time limit', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    { elapsed: 5_000, seconds: 10 },
    { elapsed: 27_000, seconds: 3 },
  ])(
    'gives an image $seconds seconds after $elapsed ms',
    async ({ elapsed, seconds }) => {
      const webp = await solidImage(30, 20).webp().toBuffer();
      const timeout = vi.spyOn(sharp.prototype, 'timeout');
      const start = Date.now();
      vi.spyOn(Date, 'now')
        .mockReturnValue(start + elapsed)
        .mockReturnValueOnce(start);

      await renderDocx(markdownImage(webp));

      expect(timeout).toHaveBeenCalledExactlyOnceWith({ seconds });
    }
  );

  it.each(['text', `![x](data:image/png;base64,${PNG_BASE64})`])(
    'stops the export of %j when the time is up',
    async markdown => {
      const metadata = vi.spyOn(sharp.prototype, 'metadata');
      vi.spyOn(Date, 'now').mockReturnValue(30_000).mockReturnValueOnce(0);

      await expect(renderDocx(markdown)).rejects.toThrow(ExportTimeoutError);
      expect(metadata).not.toHaveBeenCalled();
    }
  );

  // The time is read once at the start, then by one check after another
  it.each([
    { name: 'before the second block', markdown: '# a\n# b', checks: 1 },
    { name: 'before the second list item', markdown: '- a\n- b', checks: 2 },
    { name: 'before a table row', markdown: '|a|\n|-|\n|b|', checks: 2 },
    { name: 'before the file is written', markdown: '# a\n# b', checks: 2 },
  ])('stops when the time is up $name', async ({ markdown, checks }) => {
    const start = Date.now();
    const now = vi.spyOn(Date, 'now').mockReturnValue(start);
    for (let i = 0; i <= checks; i++) now.mockReturnValueOnce(start);
    now.mockReturnValueOnce(start + 30_000);

    await expect(renderDocx(markdown)).rejects.toThrow(ExportTimeoutError);
  });

  it('stops when the last image used up the time', async () => {
    let now = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(sharp.prototype, 'stats').mockImplementation(async () => {
      now = 30_000;
      throw new Error('timeout');
    });

    await expect(
      renderDocx(`![x](data:image/png;base64,${PNG_BASE64})`)
    ).rejects.toThrow('took longer than 30 seconds');
  });
});

describe('DOCX abort signal', () => {
  it('waits for the current image and starts no other', async () => {
    const client = new AbortController();
    const started = Promise.withResolvers<void>();
    const image = Promise.withResolvers<Stats>();
    const stats = vi
      .spyOn(sharp.prototype, 'stats')
      .mockImplementation(async () => {
        started.resolve();
        return image.promise;
      });
    const settled = vi.fn();

    const docx = renderDocx(
      `![a](data:image/png;base64,${PNG_BASE64}) ![b](data:image/x;base64,${PNG_BASE64})`,
      { signal: client.signal }
    );
    docx.catch(settled);
    await started.promise;
    client.abort();
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(settled).not.toHaveBeenCalled();

    image.resolve({} as Stats);
    await expect(docx).rejects.toThrow('aborted');
    expect(stats).toHaveBeenCalledOnce();
    stats.mockRestore();
  });

  it('starts no work when the client is already gone', async () => {
    const metadata = vi.spyOn(sharp.prototype, 'metadata');

    await expect(
      renderDocx(`![x](data:image/png;base64,${PNG_BASE64})`, {
        signal: AbortSignal.abort(),
      })
    ).rejects.toThrow('aborted');

    expect(metadata).not.toHaveBeenCalled();
    metadata.mockRestore();
  });
});

describe('convertToDocx', () => {
  it('rejects a document with too many parts', async () => {
    const markdown = 'a\n\n'.repeat(50_001);

    await expect(convertToDocx({ markdown, styles })).rejects.toThrow(
      DocumentLimitError
    );
  });

  it('styles headings by level', async () => {
    const [h1, h2, h3] = await renderDocx('# One\n\n## Two\n\n### Three');

    expect(h1).toMatchObject({
      style: 'Heading1',
      runs: [
        { text: 'One', bold: true, font: 'Lato', size: 56, color: '112233' },
      ],
    });
    expect(h2).toMatchObject({
      style: 'Heading2',
      runs: [
        { text: 'Two', bold: true, font: 'Lato', size: 40, color: '445566' },
      ],
    });
    expect(h3).toMatchObject({
      style: 'Heading3',
      runs: [
        { text: 'Three', bold: true, font: 'Lato', size: 28, color: '445566' },
      ],
    });
  });

  it('keeps inline formatting in headings', async () => {
    const [heading] = await renderDocx('# a **b** *c* `d`');

    expect(heading.text).toBe('a b c d');
    expect(
      heading.runs.every(
        run => run.bold && run.size === 56 && run.color === '112233'
      )
    ).toBe(true);
    expect(heading.runs.find(run => run.text === 'c')?.italics).toBe(true);
    expect(heading.runs.find(run => run.text === 'd')?.font).toBe(
      'Courier New'
    );
  });

  it('renders paragraphs in order with inline formatting', async () => {
    const paragraphs = await renderDocx('First **bold**\n\nSecond');

    expect(paragraphs.map(p => p.text)).toEqual(['First bold', 'Second']);
    expect(paragraphs[0].runs[1]).toMatchObject({ text: 'bold', bold: true });
  });

  it('renders each item of a flat list as a list paragraph', async () => {
    expect(await renderDocx('- one\n- two')).toMatchObject([
      { text: 'one', isListItem: true },
      { text: 'two', isListItem: true },
    ]);
  });

  it('keeps nested and loosely spaced list items', async () => {
    expect(
      await renderDocx('- **a**\n  - b\n    - c\n\n- d\n\n  more')
    ).toMatchObject([
      { text: 'a', isListItem: true, level: 0, runs: [{ bold: true }] },
      { text: 'b', isListItem: true, level: 1 },
      { text: 'c', isListItem: true, level: 2 },
      { text: 'd', isListItem: true, level: 0 },
      { text: 'more', isListItem: false, indent: 720 },
    ]);
  });

  it('keeps code blocks inside list items', async () => {
    expect(await renderDocx('- a\n\n  ```\n  b\n  ```')).toMatchObject([
      { text: 'a', isListItem: true },
      { text: 'b', isListItem: false, indent: 720 },
    ]);
  });

  it('numbers ordered lists separately and keeps their start', async () => {
    const docx = await convertToDocx({
      markdown: '1. a\n2. b\n\nBetween\n\n5. c',
      styles,
    });
    const [a, b, , c] = await readParagraphs(docx);
    const zip = await JSZip.loadAsync(docx);
    const numbering = await zip.file('word/numbering.xml')!.async('string');

    expect(a.numberingId).toBe(b.numberingId);
    expect(a.numberingId).not.toBe(c.numberingId);
    expect(numbering).toContain(
      '<w:start w:val="1"/><w:numFmt w:val="decimal"/>'
    );
    expect(numbering).toContain(
      '<w:start w:val="5"/><w:numFmt w:val="decimal"/>'
    );
  });

  it('shows the state of task list items', async () => {
    const paragraphs = await renderDocx('- [x] done\n- [ ] open');

    expect(paragraphs.map(p => p.text)).toEqual(['☑ done', '☐ open']);
  });

  it('renders code blocks as one monospace paragraph per line', async () => {
    const paragraphs = await renderDocx('```\nfirst\n\n  third\n```');

    expect(paragraphs.map(p => p.text)).toEqual(['first', ' ', '  third']);
    expect(paragraphs.every(p => p.runs[0].font === 'Courier New')).toBe(true);
  });

  it.each(['```\na\n\nb\n```', '- ```\n  a\n  ```', '> ```\n> a\n> ```'])(
    'shows the code in %j on light gray without gaps',
    async markdown => {
      const zip = await JSZip.loadAsync(
        await convertToDocx({ markdown, styles })
      );
      const xml = await zip.file('word/document.xml')!.async('string');
      const lines = xml
        .match(/<w:p>[^]*?<\/w:p>/g)!
        .filter(paragraph => paragraph.includes('Courier New'));

      expect(lines).toHaveLength(markdown.includes('b') ? 3 : 1);
      for (const line of lines) {
        const shading = line.match(/<w:shd [^>]*>/)![0];
        expect(shading).toContain('w:color="f4f4f5"');
        expect(shading).toContain('w:fill="f4f4f5"');
        expect(line).toContain('<w:spacing w:after="0"/>');
      }
    }
  );

  it('renders blockquotes in italics', async () => {
    expect(await renderDocx('> quoted')).toMatchObject([
      { text: 'quoted', runs: [{ italics: true, font: 'Lato' }] },
    ]);
  });

  it('keeps formatting, lists and nested quotes in blockquotes', async () => {
    expect(await renderDocx('> a **b**\n>\n> - c\n>\n> > d')).toMatchObject([
      {
        text: 'a b',
        indent: 480,
        runs: [{ bold: false }, { bold: true, italics: true }],
      },
      { text: 'c', isListItem: true, indent: 1200 },
      { text: 'd', indent: 960, runs: [{ italics: true }] },
    ]);
  });

  it('renders tables with a header row, alignment and formatting', async () => {
    const docx = await convertToDocx({
      markdown: '| a | b |\n|:-:|--:|\n| **c** | d |',
      styles,
    });
    const zip = await JSZip.loadAsync(docx);
    const xml = await zip.file('word/document.xml')!.async('string');
    const [header, body] = xml.match(/<w:tr>[^]*?<\/w:tr>/g)!;

    expect(header).toContain('<w:tblHeader/>');
    expect(body).not.toContain('<w:tblHeader/>');
    expect(body).toMatch(/<w:jc w:val="center"\/>[^]*<w:jc w:val="right"\/>/);
    expect(await readParagraphs(docx)).toMatchObject([
      { text: 'a', runs: [{ bold: true, color: '112233' }] },
      { text: 'b', runs: [{ bold: true, color: '112233' }] },
      { text: 'c', runs: [{ bold: true }] },
      { text: 'd', runs: [{ bold: false }] },
      { text: '' }, // Spacer after the table
    ]);
  });

  it('separates tables that follow each other', async () => {
    const table = '| a |\n|---|\n| b |';
    const docx = await convertToDocx({
      markdown: `${table}\n\n${table}`,
      styles,
    });
    const zip = await JSZip.loadAsync(docx);
    const xml = await zip.file('word/document.xml')!.async('string');

    expect(xml.match(/<w:tbl>/g)).toHaveLength(2);
    expect(xml).not.toContain('</w:tbl><w:tbl>');
  });

  it('renders horizontal rules as a bottom border', async () => {
    const paragraphs = await renderDocx('Before\n\n---\n\nAfter');

    expect(paragraphs.map(p => p.hasRule)).toEqual([false, true, false]);
  });

  it.each([
    '![image](placeholder)',
    '[IMAGE_PLACEHOLDER]',
    '[image_placeholder]',
  ])('removes %s when no image is given', async placeholder => {
    const paragraphs = await renderDocx(`Before\n\n${placeholder}\n\nAfter`);

    expect(paragraphs.map(p => p.text)).toEqual(['Before', 'After']);
  });

  it.each([
    '![image](placeholder)',
    '[IMAGE_PLACEHOLDER]',
    '[image_placeholder]',
  ])('replaces %s with the given image', async placeholder => {
    const paragraphs = await renderDocx(`Before\n\n${placeholder}\n\nAfter`, {
      image,
    });

    expect(paragraphs).toMatchObject([
      { text: 'Before', hasImage: false },
      { text: '', hasImage: true },
      { text: 'After', hasImage: false },
    ]);
  });
});
