import { StyleConfig } from '@/types';
import { execFile } from 'child_process';
import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  ImageRun,
  INumberingOptions,
  IRunOptions,
  ISpacingProperties,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { marked, Token, Tokens, TokensList } from 'marked';
import { tmpdir } from 'os';
import { join } from 'path';
import sharp from 'sharp';
import { promisify } from 'util';
import { PngBudget } from './converted-png';
import {
  IMAGE_LIST_FILE,
  PANDOC_FORMAT,
  SELF_CONTAINED_FILTER,
} from './pandoc-filter';
import { IMAGE_PLACEHOLDER, parseDocument } from './parse-document';

const execFileAsync = promisify(execFile);

// The PDF engine only renders self-contained documents. It may read nothing but
// the checked images, and the proxy points at a closed port so that no network
// request can leave the engine.
const PDF_ENGINE_OPTIONS = [
  '--quiet',
  '--disable-local-file-access',
  '--disable-javascript',
  '--proxy',
  'http://127.0.0.1:1',
  '--margin-top',
  '25',
  '--margin-bottom',
  '25',
  '--margin-left',
  '25',
  '--margin-right',
  '25',
];

const EXPORT_TIMEOUT_MS = 30_000;

// Stands for the uploaded image until the images are checked, so that using the
// placeholder many times does not copy the image data
const UPLOADED_IMAGE_URI = 'data:image/upload,';

export interface ConvertOptions {
  markdown: string;
  styles: StyleConfig;
  image?: {
    base64: string;
    mimeType: string;
  };
  signal?: AbortSignal; // Stops the export
}

// Convert hex color to docx format (without #)
export function hexToDocxColor(hex: string): string {
  return hex.replace('#', '');
}

// Replace every image placeholder, or remove them all when there is no image
function processImagePlaceholders(
  markdown: string,
  replacement: string | undefined
): string {
  if (!replacement) {
    return markdown.replace(
      /(?:!\[image\]\(placeholder\)|\[IMAGE_PLACEHOLDER\])\n?/gi,
      ''
    );
  }

  return markdown.replace(
    /!\[image\]\(placeholder\)|\[IMAGE_PLACEHOLDER\]/gi,
    () => replacement
  );
}

const FONT_TIMEOUT_MS = 10_000;

async function fetchOk(url: string, init: RequestInit): Promise<Response> {
  const response = await fetch(url, init);
  if (!response.ok) {
    throw new Error(`${url} returned status ${response.status}`);
  }
  return response;
}

// Replace font file URLs with data URIs, the PDF engine has no network access
async function embedFontFiles(
  css: string,
  signal: AbortSignal
): Promise<string> {
  const urls = new Set(css.match(/https:\/\/fonts\.gstatic\.com\/[^)'"\s]+/g));
  const files = await Promise.all(
    [...urls].map(async url => {
      const response = await fetchOk(url, { redirect: 'error', signal });
      const data = Buffer.from(await response.arrayBuffer());
      return {
        url,
        dataUri: `data:font/ttf;base64,${data.toString('base64')}`,
      };
    })
  );

  return files.reduce(
    (result, { url, dataUri }) => result.replaceAll(url, dataUri),
    css
  );
}

const fontCSSCache = new Map<string, Promise<string>>();

// Return Google Font CSS for embedding, or an empty string if it fails. The
// pending request is cached too, so parallel exports share it.
async function getGoogleFontCSS(fontFamily: string): Promise<string> {
  let fontCSS = fontCSSCache.get(fontFamily);
  if (!fontCSS) {
    fontCSS = fetchGoogleFontCSS(fontFamily);
    fontCSSCache.set(fontFamily, fontCSS);
  }

  try {
    return await fontCSS;
  } catch (error) {
    if (fontCSSCache.get(fontFamily) === fontCSS) {
      fontCSSCache.delete(fontFamily);
    }
    console.warn(
      `Google Font "${fontFamily}" could not be loaded, using a fallback font:`,
      error
    );
    return '';
  }
}

async function fetchGoogleFontCSS(fontFamily: string): Promise<string> {
  const fontName = encodeURIComponent(fontFamily);
  // The styles use only these weights. The PDF engine takes 500 for normal text
  // if it is there, and fallback fonts such as Helvetica show 600 as normal text.
  const url = `https://fonts.googleapis.com/css2?family=${fontName}:wght@400;700&display=swap`;
  const signal = AbortSignal.timeout(FONT_TIMEOUT_MS);

  const response = await fetchOk(url, {
    headers: {
      // Use a user agent that gets TrueType files
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    },
    signal,
  });
  return embedFontFiles(await response.text(), signal);
}

// "$" starts a variable or partial in pandoc templates
function escapeTemplateSyntax(value: string): string {
  return value.replaceAll('$', '$$$$');
}

function generateStyledHtml(fontCSS: string, styles: StyleConfig): string {
  const head = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    /* Embedded Google Font */
    ${fontCSS}
    * {
      margin: 0;
      padding: 0;
      box-sizing: border-box;
    }

    body {
      font-family: '${styles.fontFamily}', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      font-size: 11pt;
      line-height: 1.6;
      color: #1a1a1a;
      word-wrap: break-word; /* A long word would shrink the whole document */
      margin: 0;
      padding: 0;
    }

    h1 {
      font-family: '${styles.fontFamily}', sans-serif;
      font-size: 28pt;
      font-weight: 700;
      color: ${styles.primaryColor};
      margin-bottom: 6pt;
      margin-top: 12pt;
      line-height: 1.2;
    }

    h2 {
      font-family: '${styles.fontFamily}', sans-serif;
      font-size: 20pt;
      font-weight: 700;
      color: ${styles.secondaryColor};
      margin-bottom: 6pt;
      margin-top: 12pt;
      line-height: 1.3;
    }

    h3 {
      font-family: '${styles.fontFamily}', sans-serif;
      font-size: 14pt;
      font-weight: 700;
      color: ${styles.secondaryColor};
      margin-bottom: 6pt;
      margin-top: 12pt;
      line-height: 1.4;
    }

    h1:first-child, h2:first-child, h3:first-child {
      margin-top: 0;
    }

    p {
      font-family: '${styles.fontFamily}', sans-serif;
      margin-bottom: 6pt;
      line-height: 1.5;
    }

    a {
      color: ${styles.secondaryColor};
      text-decoration: none;
    }

    ul, ol {
      margin-bottom: 12px;
      padding-left: 24px;
    }

    li {
      font-family: '${styles.fontFamily}', sans-serif;
      margin-bottom: 6px;
    }

    img {
      display: block;
      max-width: 100%;
      height: auto;
      margin: 20px auto;
    }

    /* The PDF engine replaces unknown names, even monospace, with a sans-serif
       font. FreeMono is in the Docker image. */
    code {
      font-family: 'SF Mono', 'Monaco', 'Inconsolata', 'Fira Code', 'FreeMono', monospace;
      font-size: 10pt;
      word-wrap: break-word; /* A long word would shrink the whole document */
      background-color: #f4f4f5;
      padding: 2px 6px;
      border-radius: 3px;
    }

    pre {
      background-color: #f4f4f5;
      padding: 16px;
      border-radius: 6px;
      white-space: pre-wrap;
      word-wrap: break-word;
      margin-bottom: 16px;
    }

    pre code {
      background: none;
      padding: 0;
    }

    blockquote {
      border-left: 4px solid ${styles.secondaryColor};
      padding-left: 16px;
      margin: 16px 0;
      color: #4a4a4a;
      font-style: italic;
    }

    table {
      width: 100%;
      border-collapse: collapse;
      margin: 16px 0;
    }

    th, td {
      border: 1px solid #ddd;
      padding: 10px 12px;
      text-align: left;
      font-family: '${styles.fontFamily}', sans-serif;
    }

    th {
      background-color: #f4f4f5;
      font-weight: 700;
      color: ${styles.primaryColor};
    }

    hr {
      border: none;
      border-top: 1px solid #ddd;
      margin: 24px 0;
    }

    strong { font-weight: 700; }
    em { font-style: italic; }
  </style>
</head>`;

  return `${escapeTemplateSyntax(head)}
<body>
$body$
</body>
</html>`;
}

// Check the images pandoc found and save them for the PDF engine. Returns their
// paths in the same order, with null for images that cannot be embedded.
async function savePdfImages(
  workDir: string,
  uploadedImage: ConvertOptions['image'],
  deadline: number,
  signal: AbortSignal | undefined
): Promise<(string | null)[]> {
  const list = await readFile(join(workDir, IMAGE_LIST_FILE), 'utf-8');
  const uris = list.split('\n').filter(Boolean);
  const budget = { pixels: MAX_DOCUMENT_PIXELS };
  const paths: (string | null)[] = [];

  for (const uri of uris) {
    signal?.throwIfAborted();
    if (Date.now() >= deadline) throw new ExportTimeoutError();
    try {
      const base64 =
        uri === UPLOADED_IMAGE_URI
          ? uploadedImage?.base64
          : /^data:image\/[^,]*;base64,(.+)$/i.exec(
              decodeURIComponent(uri)
            )?.[1];
      const { data, type } = await loadPdfImage(
        Buffer.from(base64 ?? '', 'base64'),
        budget,
        deadline
      );
      const path = `images/${paths.length + 1}.${type}`;
      await writeFile(join(workDir, path), data);
      paths.push(path);
    } catch (error) {
      if (error instanceof ImageLimitError) throw error;
      console.error('Could not embed image in PDF:', error);
      paths.push(null);
    }
  }
  return paths;
}

// Settles only when the process is gone. The signal option of execFile would
// reject earlier, while the process may still hold its memory.
async function runProcess(
  file: string,
  args: string[],
  options: { cwd: string; timeout: number },
  signal: AbortSignal | undefined
): Promise<void> {
  signal?.throwIfAborted();
  const running = execFileAsync(file, args, {
    ...options,
    killSignal: 'SIGKILL',
  });
  const kill = () => running.child.kill('SIGKILL');
  signal?.addEventListener('abort', kill);
  try {
    await running;
  } catch (error) {
    signal?.throwIfAborted();
    const { killed, code } = Object(error); // There is a code when output was too long
    throw killed && !code ? new ExportTimeoutError() : error;
  } finally {
    signal?.removeEventListener('abort', kill);
  }
}

// Does not settle before its processes have ended and its files are removed
export async function convertToPdf(options: ConvertOptions): Promise<Buffer> {
  const { markdown, styles, image, signal } = options;

  const processedMarkdown = processImagePlaceholders(
    markdown,
    image && `![image](${UPLOADED_IMAGE_URI})`
  );
  // Pandoc reads the markdown itself, this only checks the limits
  parseDocument(processedMarkdown);

  const workDir = await mkdtemp(join(tmpdir(), 'convert-'));
  const inputPath = join(workDir, 'input.md');
  const templatePath = join(workDir, 'template.html');
  const filterPath = join(workDir, 'filter.lua');
  const htmlPath = join(workDir, 'output.html');
  const imageDir = join(workDir, 'images');
  const outputPath = join(workDir, 'output.pdf');

  try {
    // Fetch Google Font CSS for embedding
    const fontCSS = await getGoogleFontCSS(styles.fontFamily);

    await writeFile(inputPath, processedMarkdown, 'utf-8');
    await writeFile(templatePath, generateStyledHtml(fontCSS, styles), 'utf-8');

    await writeFile(filterPath, SELF_CONTAINED_FILTER, 'utf-8');
    await writeFile(join(workDir, IMAGE_LIST_FILE), '');
    await mkdir(imageDir);

    const deadline = Date.now() + EXPORT_TIMEOUT_MS;
    const run = (file: string, args: string[]) =>
      runProcess(
        file,
        args,
        { cwd: workDir, timeout: Math.max(1, deadline - Date.now()) },
        signal
      );

    await run('pandoc', [
      inputPath,
      `--from=${PANDOC_FORMAT}`,
      `--template=${templatePath}`,
      `--lua-filter=${filterPath}`,
      '-o',
      htmlPath,
    ]);

    const imagePaths = await savePdfImages(workDir, image, deadline, signal);
    const html = await readFile(htmlPath, 'utf-8');
    await writeFile(
      htmlPath,
      html.replace(
        /<img\s+src="image-(\d+)"([^>]*)>/g,
        (_tag, number, attributes) => {
          const path = imagePaths[number - 1];
          return path ? `<img src="${path}"${attributes}>` : IMAGE_FAILED_TEXT;
        }
      ),
      'utf-8'
    );

    await run('wkhtmltopdf', [
      ...PDF_ENGINE_OPTIONS,
      '--allow',
      imageDir,
      htmlPath,
      outputPath,
    ]);

    return await readFile(outputPath);
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

type InlineOptions = Pick<
  IRunOptions,
  'bold' | 'italics' | 'strike' | 'color' | 'size'
>;

type ImageMap = Map<string, ImageRun | null>;

const IMAGE_FAILED_TEXT = '[Image could not be embedded]';

// Content area of the A4 page in pixels at 96 dpi, rounded down
const MAX_IMAGE_WIDTH = 600;
const MAX_IMAGE_HEIGHT = 900;

// Decoding needs memory for every pixel, however small the file is
const MAX_INPUT_PIXELS = 25_000_000;

// PDF images above MAX_INPUT_PIXELS are scaled down to SCALED_PIXELS, which is
// still sharp in print at full page width. sharp needs far less memory for that
// than the PDF engine for the original. The limit covers 50-megapixel phones.
// DOCX shows a note instead of images above MAX_INPUT_PIXELS.
const MAX_SCALABLE_PIXELS = 51_000_000;
const SCALED_PIXELS = 12_000_000;

// sharp cannot be stopped from outside, so the work on one image is limited.
// Longer sides are slow to scale, and JPEG files cannot have them anyway. The
// timeout of sharp only starts after all scans of a progressive JPEG are read,
// which are usually about ten.
const MAX_IMAGE_SIDE = 65_535;
const MAX_JPEG_SCANS = 100;
const MAX_IMAGE_SECONDS = 10;

// Shared by all images in a document. Small images cost time too, so each one
// counts as at least MIN_IMAGE_COST pixels
const MAX_DOCUMENT_PIXELS = 100_000_000;
const MIN_IMAGE_COST = 1_000_000;
const DOCUMENT_LIMIT_MESSAGE = `Images in one document must not have more than ${MAX_DOCUMENT_PIXELS / 1_000_000} megapixels in total, and each one counts as at least ${MIN_IMAGE_COST / 1_000_000}`;

// PNG files that DOCX export creates can be far larger than their source. The docx
// library zips all of them in one step that blocks the server, so together they
// may not take more. Screenshots compress well and usually stay far below it.
const MAX_CONVERTED_BYTES = 50_000_000;

// Even parsing an SVG can take seconds, so sharp must never see one
sharp.block({ operation: ['VipsForeignLoadSvg'] });

const IMAGE_SIGNATURES = [
  /^\xff\xd8\xff/, // JPEG
  /^\x89PNG\r\n\x1a\n/,
  /^GIF8[79]a/,
  /^RIFF[^]{4}WEBP/,
];

interface EmbeddedImage {
  data: Buffer;
  type: 'jpg' | 'png' | 'gif';
  width: number;
  height: number;
}

const EMBEDDABLE_TYPES: Partial<Record<string, EmbeddedImage['type']>> = {
  jpeg: 'jpg',
  png: 'png',
  gif: 'gif',
};

// An image, or all images of a document together, have too many pixels
export class ImageLimitError extends Error {}

export class ExportTimeoutError extends Error {
  constructor() {
    super(
      `The export took longer than ${EXPORT_TIMEOUT_MS / 1000} seconds, please try again with less content or fewer images`
    );
  }
}

// Check the type and size of an image without decoding it
async function openImage(
  source: Buffer,
  budget: { pixels: number },
  deadline: number
) {
  if (budget.pixels < MIN_IMAGE_COST) {
    throw new ImageLimitError(DOCUMENT_LIMIT_MESSAGE);
  }
  budget.pixels -= MIN_IMAGE_COST;

  const header = source.toString('latin1', 0, 12);
  if (!IMAGE_SIGNATURES.some(signature => signature.test(header))) {
    throw new Error('Not a PNG, JPEG, GIF or WebP image');
  }

  // The limit is checked below, sharp would report it as a generic error
  const image = sharp(source, { failOn: 'error', limitInputPixels: false });
  const { format, orientation = 1, autoOrient } = await image.metadata();
  const { width, height } = autoOrient;

  if (width * height > MAX_SCALABLE_PIXELS) {
    throw new ImageLimitError(
      `Images must not have more than ${MAX_SCALABLE_PIXELS / 1_000_000} megapixels`
    );
  }

  const extraCost = Math.max(0, width * height - MIN_IMAGE_COST);
  if (extraCost > budget.pixels) {
    throw new ImageLimitError(DOCUMENT_LIMIT_MESSAGE);
  }
  budget.pixels -= extraCost;

  if (Math.max(width, height) > MAX_IMAGE_SIDE) {
    throw new ImageLimitError(
      `Images must not be wider or higher than ${MAX_IMAGE_SIDE} pixels`
    );
  }

  const secondsLeft = Math.ceil((deadline - Date.now()) / 1000);
  image.timeout({
    seconds: Math.min(MAX_IMAGE_SECONDS, Math.max(1, secondsLeft)),
  });

  return { image, format, orientation, width, height };
}

function checkJpegScans(source: Buffer) {
  const scans = source.toString('latin1').split('\xff\xda').length - 1;
  if (scans > MAX_JPEG_SCANS) throw new Error('JPEG has too many scans');
}

// The PDF engine only gets PNG and JPEG files with a known size
async function loadPdfImage(
  source: Buffer,
  budget: { pixels: number },
  deadline: number
): Promise<{ data: Buffer; type: 'jpg' | 'png' }> {
  const { image, format, width, height } = await openImage(
    source,
    budget,
    deadline
  );
  const type = format === 'jpeg' ? 'jpg' : 'png';

  if (width * height <= MAX_INPUT_PIXELS) {
    const isSupported = format === 'jpeg' || format === 'png';
    return { data: isSupported ? source : await image.png().toBuffer(), type };
  }

  if (type === 'jpg') checkJpegScans(source);

  const scale = Math.sqrt(SCALED_PIXELS / (width * height));
  const scaled = image
    .autoOrient()
    .resize({ width: Math.max(1, Math.round(width * scale)) });
  return {
    data: await (
      type === 'jpg' ? scaled.jpeg({ quality: 90 }) : scaled.png()
    ).toBuffer(),
    type,
  };
}

// Returns a function that gives the image, for use after all images are loaded
async function loadImage(
  source: Buffer,
  budget: { pixels: number },
  deadline: number,
  pngBudget: PngBudget
): Promise<() => Promise<EmbeddedImage>> {
  const { image, format, orientation, width, height } = await openImage(
    source,
    budget,
    deadline
  );
  if (width * height > MAX_INPUT_PIXELS) {
    throw new Error(
      `Image has more than ${MAX_INPUT_PIXELS / 1_000_000} megapixels`
    );
  }
  if (format === 'jpeg') checkJpegScans(source);

  const scale = Math.min(1, MAX_IMAGE_WIDTH / width, MAX_IMAGE_HEIGHT / height);
  const size = {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };

  const type = EMBEDDABLE_TYPES[format];
  if (type && orientation === 1) {
    // Decodes every pixel, so truncated files throw. The timeout does not apply
    // here, but the checks above keep this short.
    await image.stats();
    return async () => ({ data: source, type, ...size });
  }

  // DOCX cannot hold formats such as WebP, and viewers may ignore EXIF rotation
  const upright = image.autoOrient();
  if (format === 'jpeg') {
    const data = await upright.jpeg({ quality: 90 }).toBuffer();
    return async () => ({ data, type: 'jpg', ...size });
  }
  const getPng = await pngBudget.add(upright);
  return async () => ({ data: await getPng(), type: 'png', ...size });
}

function checkDocxProgress(deadline: number, signal: AbortSignal | undefined) {
  signal?.throwIfAborted();
  if (Date.now() >= deadline) throw new ExportTimeoutError();
}

// Load images, keyed by placeholder or data URI, with null for failures
async function loadImages(
  tokens: TokensList,
  uploadedImage: ConvertOptions['image'],
  deadline: number,
  signal: AbortSignal | undefined
): Promise<ImageMap> {
  const sources = new Map<string, string>();

  marked.walkTokens(tokens, token => {
    if (
      uploadedImage &&
      token.type === 'text' &&
      !token.tokens &&
      token.text.includes(IMAGE_PLACEHOLDER)
    ) {
      sources.set(IMAGE_PLACEHOLDER, uploadedImage.base64);
    }
    if (token.type !== 'image') return;
    const base64 = /^data:image\/[^,]*;base64,(.+)$/i.exec(token.href)?.[1];
    if (base64) sources.set(token.href, base64);
  });

  const images: ImageMap = new Map([...sources.keys()].map(key => [key, null]));
  const budget = { pixels: MAX_DOCUMENT_PIXELS };
  const pngBudget = new PngBudget(MAX_CONVERTED_BYTES);
  const loaded = new Map<string, () => Promise<EmbeddedImage>>();

  const forEachImage = async <T>(
    entries: Map<string, T>,
    process: (key: string, value: T) => Promise<void>
  ) => {
    for (const [key, value] of entries) {
      checkDocxProgress(deadline, signal);
      try {
        await process(key, value);
      } catch (error) {
        if (error instanceof ImageLimitError) throw error;
        console.error('Could not embed image in DOCX:', error);
      }
    }
  };

  await forEachImage(sources, async (key, base64) => {
    const source = Buffer.from(base64, 'base64');
    loaded.set(key, await loadImage(source, budget, deadline, pngBudget));
  });
  await forEachImage(loaded, async (key, getImage) => {
    images.set(key, createImageRun(await getImage()));
  });
  return images;
}

// The docx library hashes the whole image here, so every use of an image shares
// one run. The library still gives each use its own id.
function createImageRun({
  data,
  type,
  width,
  height,
}: EmbeddedImage): ImageRun {
  return new ImageRun({ data, type, transformation: { width, height } });
}

function isImageOnly(tokens: Token[] | undefined, images: ImageMap): boolean {
  if (tokens?.length !== 1) return false;
  const [token] = tokens;
  return images.has(token.type === 'image' ? token.href : token.raw);
}

// Return the address of a web or mail link, or undefined for links that stay
// plain text. One invalid address can make Word reject the whole file.
function getLinkAddress(href: string): string | undefined {
  if (!/^(?:https?:\/\/|mailto:)/i.test(href)) return undefined;
  try {
    // Keeps what is encoded already, such as %20, but not a single percent sign
    const encoded = encodeURI(href.replaceAll('&amp;', '&')).replace(
      /%25(?=[0-9a-f]{2})/gi,
      '%'
    );
    const [address, ...fragment] = encoded.split('#');
    const url = new URL(
      fragment.length > 0 ? `${address}#${fragment.join('%23')}` : address
    );
    // The URL class accepts host names that the URI standard does not allow
    return /[^\w.~!$&'()*+,;=-]/.test(url.hostname) ? undefined : url.href;
  } catch {
    return undefined;
  }
}

type InlineRun = TextRun | ImageRun | ExternalHyperlink;

// Parse inline tokens to text and image runs and links
export function parseInlineTokens(
  tokens: Token[] | undefined,
  styles: StyleConfig,
  images: ImageMap,
  baseOptions: InlineOptions = {}
): InlineRun[] {
  if (!tokens) return [];

  const runs: InlineRun[] = [];

  const pushText = (text: string) => {
    if (!text) return;
    runs.push(
      new TextRun({
        text,
        font: styles.fontFamily,
        size: 22, // 11pt
        ...baseOptions,
      })
    );
  };

  const pushImage = (image: ImageRun | null) => {
    if (image) {
      runs.push(image);
    } else {
      pushText(IMAGE_FAILED_TEXT);
    }
  };

  for (const token of tokens) {
    if (token.type === 'text') {
      const uploadedImage = images.get(IMAGE_PLACEHOLDER);
      const parts =
        uploadedImage !== undefined
          ? token.text.split(IMAGE_PLACEHOLDER)
          : [token.text];
      parts.forEach((part: string, index: number) => {
        if (index > 0 && uploadedImage !== undefined) pushImage(uploadedImage);
        pushText(part);
      });
    } else if (token.type === 'escape') {
      pushText(token.text);
    } else if (token.type === 'br') {
      runs.push(new TextRun({ break: 1 }));
    } else if (token.type === 'checkbox') {
      pushText((token as Tokens.Checkbox).checked ? '☑ ' : '☐ ');
    } else if (token.type === 'image') {
      const image = images.get(token.href);
      if (image !== undefined) {
        pushImage(image);
      } else {
        pushText(token.text);
      }
    } else if (token.type === 'del') {
      runs.push(
        ...parseInlineTokens((token as Tokens.Del).tokens, styles, images, {
          ...baseOptions,
          strike: true,
        })
      );
    } else if (token.type === 'strong') {
      runs.push(
        ...parseInlineTokens((token as Tokens.Strong).tokens, styles, images, {
          ...baseOptions,
          bold: true,
        })
      );
    } else if (token.type === 'em') {
      runs.push(
        ...parseInlineTokens((token as Tokens.Em).tokens, styles, images, {
          ...baseOptions,
          italics: true,
        })
      );
    } else if (token.type === 'codespan') {
      runs.push(
        new TextRun({
          text: (token as Tokens.Codespan).text,
          font: 'Courier New',
          size: 20,
          ...baseOptions,
        })
      );
    } else if (token.type === 'link') {
      const { href, tokens: linkTokens } = token as Tokens.Link;
      const link = getLinkAddress(href);
      const children = parseInlineTokens(linkTokens, styles, images, {
        ...baseOptions,
        ...(link && { color: hexToDocxColor(styles.secondaryColor) }),
      });
      if (link && children.length > 0) {
        runs.push(
          new ExternalHyperlink({
            link,
            // An address inside link text is a link too, but links cannot nest
            children: children.flatMap(run =>
              run instanceof ExternalHyperlink ? run.options.children : run
            ),
          })
        );
      } else {
        runs.push(...children);
      }
    }
  }

  return runs;
}

interface BlockContext {
  styles: StyleConfig;
  images: ImageMap;
  numbering: INumberingOptions['config'][number][];
  indent: number; // twips
  listLevel: number;
  textOptions: InlineOptions;
  checkTime: () => void; // Throws when the export takes too long or was stopped
  paragraphSpacing: ISpacingProperties;
}

const RULE_BORDER = { style: BorderStyle.SINGLE, size: 6, color: 'dddddd' }; // 0.75pt
// Quick Look on macOS ignores the fill of paragraphs, so the pattern has the color too
const CODE_SHADING = {
  type: ShadingType.SOLID,
  color: 'f4f4f5',
  fill: 'f4f4f5',
};
const PAGE_MARGIN = 1440; // 1 inch = 1440 twips
const CONTENT_WIDTH = 11906 - 2 * PAGE_MARGIN; // A4, the docx default
const MIN_TABLE_WIDTH = 1440;
const QUOTE_INDENT = 480;
const LIST_INDENT = 720;
const LIST_MARKER_WIDTH = 360;
const MAX_LIST_LEVEL = 8; // Word supports levels 0 to 8

function renderList(
  list: Tokens.List,
  context: BlockContext
): (Paragraph | Table)[] {
  const { styles, images, numbering, listLevel, textOptions, checkTime } =
    context;
  const level = Math.min(listLevel, MAX_LIST_LEVEL);
  const indent =
    context.indent + (listLevel <= MAX_LIST_LEVEL ? LIST_INDENT : 0);
  const itemContext = { ...context, indent, listLevel: listLevel + 1 };

  // Every ordered list gets its own definition so that numbering restarts
  const reference = `ordered-list-${numbering.length}`;
  if (list.ordered) {
    numbering.push({
      reference,
      levels: [
        {
          level,
          format: LevelFormat.DECIMAL,
          text: `%${level + 1}.`,
          start: Number(list.start),
        },
      ],
    });
  }

  return list.items.flatMap(item => {
    checkTime();
    const checkbox = item.tokens.filter(token => token.type === 'checkbox');
    const blocks = item.tokens.filter(token => token.type !== 'checkbox');
    const [first, ...rest] = blocks;
    const startsWithText =
      first?.type === 'text' || first?.type === 'paragraph';
    const inlineTokens = startsWithText ? (first as Tokens.Text).tokens : [];

    return [
      new Paragraph({
        children: parseInlineTokens(
          [...checkbox, ...(inlineTokens ?? [])],
          styles,
          images,
          textOptions
        ),
        ...(list.ordered
          ? { numbering: { reference, level } }
          : { bullet: { level } }),
        indent: { left: indent, hanging: LIST_MARKER_WIDTH },
        spacing: { after: 60, line: 360 },
      }),
      ...renderBlocks(startsWithText ? rest : blocks, itemContext),
    ];
  });
}

function renderTable(table: Tokens.Table, context: BlockContext): Table {
  const { styles, images, textOptions, checkTime } = context;
  const width = Math.max(CONTENT_WIDTH - context.indent, MIN_TABLE_WIDTH);
  const columnWidth = Math.floor(width / table.header.length);

  const renderRow = (cells: Tokens.TableCell[], isHeader: boolean) => {
    checkTime();
    return new TableRow({
      tableHeader: isHeader,
      cantSplit: true,
      children: cells.map(
        cell =>
          new TableCell({
            width: { size: columnWidth, type: WidthType.DXA },
            shading: isHeader
              ? { type: ShadingType.CLEAR, fill: 'f4f4f5' }
              : undefined,
            children: [
              new Paragraph({
                alignment: cell.align ?? undefined,
                children: parseInlineTokens(cell.tokens, styles, images, {
                  ...textOptions,
                  ...(isHeader && {
                    bold: true,
                    color: hexToDocxColor(styles.primaryColor),
                  }),
                }),
              }),
            ],
          })
      ),
    });
  };

  return new Table({
    width: { size: columnWidth * table.header.length, type: WidthType.DXA },
    columnWidths: table.header.map(() => columnWidth),
    indent: { size: context.indent, type: WidthType.DXA },
    margins: { top: 150, bottom: 150, left: 180, right: 180 },
    borders: {
      top: RULE_BORDER,
      bottom: RULE_BORDER,
      left: RULE_BORDER,
      right: RULE_BORDER,
      insideHorizontal: RULE_BORDER,
      insideVertical: RULE_BORDER,
    },
    rows: [
      renderRow(table.header, true),
      ...table.rows.map(row => renderRow(row, false)),
    ],
  });
}

function renderBlocks(
  tokens: Token[],
  context: BlockContext
): (Paragraph | Table)[] {
  const { styles, images, textOptions, checkTime, paragraphSpacing } = context;
  const indent = context.indent ? { left: context.indent } : undefined;
  const children: (Paragraph | Table)[] = [];

  const primaryColor = hexToDocxColor(styles.primaryColor);
  const secondaryColor = hexToDocxColor(styles.secondaryColor);

  for (const token of tokens) {
    checkTime();
    if (token.type === 'heading') {
      const heading = token as Tokens.Heading;
      const isH1 = heading.depth === 1;
      const isH2 = heading.depth === 2;
      const color = isH1 ? primaryColor : secondaryColor;
      const size = isH1 ? 56 : isH2 ? 40 : 28; // pt * 2

      children.push(
        new Paragraph({
          children: parseInlineTokens(heading.tokens, styles, images, {
            ...textOptions,
            bold: true,
            size,
            color,
          }),
          heading: isH1
            ? HeadingLevel.HEADING_1
            : isH2
              ? HeadingLevel.HEADING_2
              : HeadingLevel.HEADING_3,
          indent,
          spacing: { before: 240, after: 120 }, // 12pt before, 6pt after
        })
      );
    } else if (token.type === 'paragraph' || token.type === 'text') {
      const para = token as Tokens.Paragraph | Tokens.Text;

      const imageOnly = isImageOnly(para.tokens, images);

      children.push(
        new Paragraph({
          children: parseInlineTokens(para.tokens, styles, images, textOptions),
          indent,
          ...(imageOnly
            ? {
                alignment: AlignmentType.CENTER,
                spacing: { before: 200, after: 200 },
              }
            : { spacing: paragraphSpacing }),
        })
      );
    } else if (token.type === 'list') {
      children.push(...renderList(token as Tokens.List, context));
    } else if (token.type === 'code') {
      const code = token as Tokens.Code;
      // Split code by lines for proper rendering
      const lines = code.text.split('\n');
      for (const line of lines) {
        children.push(
          new Paragraph({
            children: [
              new TextRun({
                text: line || ' ',
                font: 'Courier New',
                size: 20,
              }),
            ],
            indent,
            spacing: { after: 0 },
            shading: CODE_SHADING,
          })
        );
      }
    } else if (token.type === 'table') {
      children.push(
        renderTable(token as Tokens.Table, context),
        new Paragraph({ spacing: { after: 0 } }) // Word merges adjacent tables
      );
    } else if (token.type === 'hr') {
      children.push(
        new Paragraph({
          border: { bottom: RULE_BORDER },
          indent,
          spacing: { before: 180, after: 360 },
        })
      );
    } else if (token.type === 'blockquote') {
      children.push(
        ...renderBlocks((token as Tokens.Blockquote).tokens, {
          ...context,
          indent: context.indent + QUOTE_INDENT,
          textOptions: { ...textOptions, italics: true, color: '4a4a4a' },
          paragraphSpacing: { ...paragraphSpacing, before: 120 },
        })
      );
    }
  }

  return children;
}

// Does not settle while sharp still works on an image
export async function convertToDocx(options: ConvertOptions): Promise<Buffer> {
  const { markdown, styles, image, signal } = options;
  const deadline = Date.now() + EXPORT_TIMEOUT_MS;
  const checkTime = () => checkDocxProgress(deadline, signal);

  const processedMarkdown = processImagePlaceholders(
    markdown,
    image && '[IMAGE_PLACEHOLDER]'
  );

  // Parse markdown to tokens
  const tokens = parseDocument(processedMarkdown);
  const images = await loadImages(tokens, image, deadline, signal);

  const numbering: BlockContext['numbering'] = [];
  const children = renderBlocks(tokens, {
    styles,
    images,
    numbering,
    indent: 0,
    listLevel: 0,
    textOptions: {},
    checkTime,
    paragraphSpacing: { after: 120, line: 360 }, // 6pt after, 1.5 line height (240 * 1.5)
  });

  checkTime();
  const doc = new Document({
    numbering: { config: numbering },
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: PAGE_MARGIN,
              right: PAGE_MARGIN,
              bottom: PAGE_MARGIN,
              left: PAGE_MARGIN,
            },
          },
        },
        children,
      },
    ],
  });

  return Buffer.from(await Packer.toBuffer(doc));
}
