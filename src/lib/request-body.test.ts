import { describe, expect, it, vi } from 'vitest';
import { BodyTooLargeError, readJsonBody } from './request-body';

function streamRequest(chunks: string[], headers?: HeadersInit) {
  const cancel = vi.fn();
  const pending = chunks.map(chunk => new TextEncoder().encode(chunk));
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const chunk = pending.shift();
        if (chunk) controller.enqueue(chunk);
        else controller.close();
      },
      cancel,
    },
    { highWaterMark: 0 }
  );
  const request = new Request('http://localhost', {
    method: 'POST',
    headers,
    body,
    duplex: 'half',
  } as RequestInit);

  return { request, cancel, pending };
}

describe('readJsonBody', () => {
  it('parses a body of exactly the maximum size', async () => {
    const { request } = streamRequest(['{"a":', '"ü"}']);

    expect(await readJsonBody(request, 10)).toEqual({ a: 'ü' });
  });

  it('parses characters that are split across chunks', async () => {
    const bytes = new TextEncoder().encode('"ü"');
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(bytes.slice(0, 2));
        controller.enqueue(bytes.slice(2));
        controller.close();
      },
    });
    const request = new Request('http://localhost', {
      method: 'POST',
      body,
      duplex: 'half',
    } as RequestInit);

    expect(await readJsonBody(request, 10)).toBe('ü');
  });

  it('rejects a declared size over the limit without reading', async () => {
    const { request, pending } = streamRequest(['"a"'], {
      'Content-Length': '11',
    });

    await expect(readJsonBody(request, 10)).rejects.toThrow(BodyTooLargeError);
    expect(pending).toHaveLength(1);
  });

  it.each([{ headers: undefined }, { headers: { 'Content-Length': '2' } }])(
    'stops reading once the actual size exceeds the limit ($headers)',
    async ({ headers }) => {
      const { request, cancel, pending } = streamRequest(
        ['"aaaaaa', 'bbbbbb', 'cccccc"'],
        headers
      );

      await expect(readJsonBody(request, 10)).rejects.toThrow(
        BodyTooLargeError
      );
      expect(cancel).toHaveBeenCalled();
      expect(pending).toHaveLength(1);
    }
  );
});
