import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { convertToPdf, ExportTimeoutError } from './converter';

const styles = {
  fontFamily: 'Lato',
  primaryColor: '#112233',
  secondaryColor: '#445566',
};

let binDir: string;

// Replaces a program with one that never ends and ignores polite signals
function hang(program: string) {
  writeProgram(
    program,
    `trap '' TERM INT
echo "$$ $PWD" > "${binDir}/started.tmp"
mv "${binDir}/started.tmp" "${binDir}/started"
while :; do sleep 0.05; done`
  );
}

function writeProgram(name: string, script: string) {
  const path = join(binDir, name);
  writeFileSync(path, `#!/bin/sh\n${script}\n`);
  chmodSync(path, 0o755);
}

function isRunning(pid: number) {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

async function waitForStart() {
  const path = join(binDir, 'started');
  await vi.waitFor(() => expect(existsSync(path)).toBe(true), 10_000);
  const [pid, workDir] = readFileSync(path, 'utf-8').trim().split(' ');
  return { pid: Number(pid), workDir };
}

beforeEach(() => {
  binDir = mkdtempSync(join(tmpdir(), 'programs-'));
  writeProgram('pandoc', 'while [ "$1" != -o ]; do shift; done; echo > "$2"');
  vi.stubEnv('PATH', `${binDir}:${process.env.PATH}`);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(''))
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  rmSync(binDir, { recursive: true });
});

it.each(['pandoc', 'wkhtmltopdf'])(
  'has ended %s when an aborted export settles',
  { timeout: 20_000 },
  async program => {
    hang(program);
    const client = new AbortController();
    const pdf = convertToPdf({
      markdown: 'text',
      styles,
      signal: client.signal,
    });
    pdf.catch(() => {});
    const { pid, workDir } = await waitForStart();
    expect(isRunning(pid)).toBe(true);

    client.abort();

    await expect(pdf).rejects.toThrow();
    expect(isRunning(pid)).toBe(false);
    expect(existsSync(workDir)).toBe(false);
  }
);

it(
  'has ended the PDF engine when an export times out',
  { timeout: 20_000 },
  async () => {
    hang('wkhtmltopdf');
    const start = Date.now();
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValueOnce(start - 27_000); // Leaves three seconds of the timeout
    const pdf = convertToPdf({ markdown: 'text', styles });
    pdf.catch(() => {});
    const { pid } = await waitForStart();

    await expect(pdf).rejects.toThrow(ExportTimeoutError);
    expect(isRunning(pid)).toBe(false);
    now.mockRestore();
  }
);

it('starts no process when the client is already gone', async () => {
  hang('pandoc');

  await expect(
    convertToPdf({ markdown: 'text', styles, signal: AbortSignal.abort() })
  ).rejects.toThrow();

  expect(existsSync(join(binDir, 'started'))).toBe(false);
});
