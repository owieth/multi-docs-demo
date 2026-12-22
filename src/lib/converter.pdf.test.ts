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
  readFileSync,
  rmSync,
  writeFileSync,
} from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SELF_CONTAINED_FILTER } from './pandoc-filter';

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

interface PandocRun {
  file: string;
  args: string[];
  options: ExecFileOptions;
  template: string;
  outputPath: string;
}

let convertToPdf: typeof import('./converter').convertToPdf;
let runs: PandocRun[];
let failure: Error | null;

function readOption(args: string[], name: string) {
  return args.find(arg => arg.startsWith(`${name}=`))!.slice(name.length + 1);
}

beforeEach(async () => {
  vi.resetModules(); // Start with an empty font cache
  ({ convertToPdf } = await import('./converter'));
  runs = [];
  failure = null;
  vi.mocked(execFile).mockImplementation(((
    file: string,
    args: string[],
    options: ExecFileOptions,
    callback: (error: Error | null, output: object) => void
  ) => {
    const outputPath = args[args.indexOf('-o') + 1];
    runs.push({
      outputPath,
      file,
      args,
      options,
      template: readFileSync(readOption(args, '--template'), 'utf-8'),
    });
    writeFileSync(outputPath, 'pdf');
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
  it('runs the PDF engine without file, network or script access', async () => {
    await convertToPdf({ markdown: 'text', styles });

    const { file, args } = runs[0];
    expect(file).toBe('pandoc');
    expect(args).toEqual(
      expect.arrayContaining([
        '--pdf-engine-opt=--disable-local-file-access',
        '--pdf-engine-opt=--disable-javascript',
        '--pdf-engine-opt=--proxy',
        expect.stringMatching(/^--lua-filter=/),
      ])
    );
    expect(args).not.toContain('--pdf-engine-opt=--enable-local-file-access');
  });

  it('interrupts pandoc when it takes too long', async () => {
    await convertToPdf({ markdown: 'text', styles });

    expect(runs[0].options).toEqual({
      cwd: dirname(runs[0].outputPath),
      timeout: 30_000,
      killSignal: 'SIGINT',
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

    expect(new Set(runs.map(run => dirname(run.outputPath))).size).toBe(6);
  });

  it('removes its files after success and failure', async () => {
    await convertToPdf({ markdown: 'text', styles });
    failure = new Error('broken');
    await expect(convertToPdf({ markdown: 'text', styles })).rejects.toThrow(
      'broken'
    );

    expect(runs).toHaveLength(2);
    for (const { outputPath } of runs) {
      expect(existsSync(dirname(outputPath))).toBe(false);
    }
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
        'markdown',
        '-t',
        'html',
        '--wrap=none',
        '--lua-filter',
        join(dir, 'filter.lua'),
      ],
      { input: markdown, encoding: 'utf-8' }
    );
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

  it('keeps embedded images and their size', () => {
    const html = render('a ![alt](data:image/png;base64,AA==){width=50%}');

    expect(html).toContain('src="data:image/png;base64,AA=="');
    expect(html).toMatch(/width:50(\.0)?%/);
  });

  it('replaces linked images with their alt text', () => {
    expect(render('![alt text](https://example.com/a.png)').trim()).toBe(
      '<p>alt text</p>'
    );
    expect(render('a ![alt](image.png)')).not.toContain('<img');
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
