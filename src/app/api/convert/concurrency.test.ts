import { convertToDocx, convertToPdf } from '@/lib/converter';
import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { POST } from './route';

vi.mock('@/lib/converter', () => ({
  convertToDocx: vi.fn(async () => Buffer.from('converted')),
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
  vi.mocked(convertToPdf).mockImplementation(() => {
    exports.push(Promise.withResolvers<Buffer>());
    return exports.at(-1)!.promise;
  });
});

async function startExports(...signals: (AbortSignal | undefined)[]) {
  const responses = signals.map(signal => post('pdf', signal));
  await vi.waitFor(() => expect(exports).toHaveLength(signals.length));
  return responses;
}

it('answers 503 while two PDF exports are running', async () => {
  const [first, second] = await startExports(undefined, undefined);

  const response = await post('pdf');
  expect(response.status).toBe(503);
  expect(response.headers.get('Retry-After')).toBe('5');
  expect(await response.json()).toEqual({
    error: expect.stringContaining('busy'),
  });
  expect(exports).toHaveLength(2);
  expect((await post('docx')).status).toBe(200);
  expect(convertToDocx).toHaveBeenCalledOnce();

  exports[0].resolve(Buffer.from('pdf'));
  expect((await first).status).toBe(200);
  const third = post('pdf');
  await vi.waitFor(() => expect(exports).toHaveLength(3));

  exports[1].resolve(Buffer.from('pdf'));
  exports[2].resolve(Buffer.from('pdf'));
  expect((await second).status).toBe(200);
  expect((await third).status).toBe(200);
});

it('keeps the slots of disconnected clients until their exports end', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  const client = new AbortController();
  const responses = await startExports(client.signal, client.signal);

  client.abort();
  expect(vi.mocked(convertToPdf).mock.lastCall![0].signal!.aborted).toBe(true);
  expect((await post('pdf')).status).toBe(503);

  exports.forEach(({ reject }) => reject(new Error('killed')));
  for (const response of responses) {
    expect((await response).status).toBe(499);
  }
  expect(consoleError).not.toHaveBeenCalled();
  consoleError.mockRestore();

  exports = [];
  const [next] = await startExports(undefined);
  exports[0].resolve(Buffer.from('pdf'));
  expect((await next).status).toBe(200);
});
