import { describe, expect, it } from 'vitest';
import { getExportErrorMessage } from './exportError';

describe('getExportErrorMessage', () => {
  it('returns the error message sent by the API', async () => {
    const response = Response.json(
      { error: 'Markdown content is required' },
      { status: 400 }
    );

    expect(await getExportErrorMessage(response)).toBe(
      'Markdown content is required'
    );
  });

  it.each([
    ['an HTML page', '<html><h1>Bad gateway</h1></html>'],
    ['an empty body', ''],
    ['JSON null', 'null'],
    ['JSON without an error', '{}'],
    ['an error object', '{"error":{"code":"502"}}'],
    ['an empty error', '{"error":""}'],
  ])('falls back to a message with the status for %s', async (_, body) => {
    const message = await getExportErrorMessage(
      new Response(body, { status: 502 })
    );

    expect(message).toMatch(/^Export failed .*\(status 502\)/);
  });
});
