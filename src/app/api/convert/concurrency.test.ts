import {
  convertToDocx,
  convertToPdf,
  ExportTimeoutError,
} from '@/lib/converter';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';

vi.mock('@/lib/converter', () => ({
  convertToDocx: vi.fn(),
  convertToPdf: vi.fn(),
  ExportTimeoutError: class extends Error {},
  ImageLimitError: class extends Error {},
}));

function post(format: 'pdf' | 'docx', signal?: AbortSignal) {
  return POST(
    new NextRequest('http://localhost/api/convert', {
      method: 'POST',
      signal,
      body: JSON.stringify({
        markdown: '# Title',
        format,
        styles: {
          fontFamily: 'Inter',
          primaryColor: '#112233',
          secondaryColor: '#445566',
        },
      }),
    })
  );
}

let exports: PromiseWithResolvers<Buffer>[];

beforeEach(() => {
  exports = [];
  for (const convert of [convertToPdf, convertToDocx]) {
    vi.mocked(convert)
      .mockReset()
      .mockImplementation(() => {
        exports.push(Promise.withResolvers<Buffer>());
        return exports.at(-1)!.promise;
      });
  }
});

describe.each([
  { format: 'pdf', other: 'docx', convert: convertToPdf },
  { format: 'docx', other: 'pdf', convert: convertToDocx },
] as const)('$format exports', ({ format, other, convert }) => {
  async function startExports(...signals: (AbortSignal | undefined)[]) {
    const responses = signals.map(signal => post(format, signal));
    await vi.waitFor(() => expect(exports).toHaveLength(signals.length));
    return responses;
  }

  it('answers 503 while two are running, but not to the other format', async () => {
    const [first, second] = await startExports(undefined, undefined);

    const response = await post(format);
    expect(response.status).toBe(503);
    expect(response.headers.get('Retry-After')).toBe('5');
    expect(await response.json()).toEqual({
      error: `The server is busy with other ${format.toUpperCase()} exports, please try again in a few seconds`,
    });
    expect(exports).toHaveLength(2);

    const otherResponse = post(other);
    await vi.waitFor(() => expect(exports).toHaveLength(3));
    exports[2].resolve(Buffer.from('file'));
    expect((await otherResponse).status).toBe(200);
    expect((await post(format)).status).toBe(503);

    exports[0].resolve(Buffer.from('file'));
    expect((await first).status).toBe(200);
    const third = post(format);
    await vi.waitFor(() => expect(exports).toHaveLength(4));
    expect((await post(format)).status).toBe(503);

    exports[1].resolve(Buffer.from('file'));
    exports[3].resolve(Buffer.from('file'));
    expect((await second).status).toBe(200);
    expect((await third).status).toBe(200);
  });

  it('frees the slots of failed exports', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const failed = await startExports(undefined, undefined);
    exports[0].reject(new Error('broken'));
    exports[1].reject(new ExportTimeoutError());
    for (const response of failed) {
      expect((await response).status).toBe(500);
    }
    consoleError.mockRestore();

    exports = [];
    const next = await startExports(undefined, undefined);
    expect((await post(format)).status).toBe(503);
    exports.forEach(({ resolve }) => resolve(Buffer.from('file')));
    for (const response of next) {
      expect((await response).status).toBe(200);
    }
  });

  it('keeps the slots of disconnected clients until their exports end', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const client = new AbortController();
    const responses = await startExports(client.signal, client.signal);

    client.abort();
    expect(vi.mocked(convert).mock.lastCall![0].signal!.aborted).toBe(true);
    expect((await post(format)).status).toBe(503);

    exports.forEach(({ reject }) => reject(new Error('stopped')));
    for (const response of responses) {
      expect((await response).status).toBe(499);
    }
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();

    exports = [];
    const [next] = await startExports(undefined);
    exports[0].resolve(Buffer.from('file'));
    expect((await next).status).toBe(200);
  });
});
