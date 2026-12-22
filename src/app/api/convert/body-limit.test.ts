import { convertToDocx } from '@/lib/converter';
import { NextRequest } from 'next/server';
import { expect, it, vi } from 'vitest';
import { POST } from './route';

vi.mock('@/lib/converter', () => ({
  convertToDocx: vi.fn(),
  convertToPdf: vi.fn(),
}));

it('returns 413 for a body over 5 MB', async () => {
  const response = await POST(
    new NextRequest('http://localhost/api/convert', {
      method: 'POST',
      body: JSON.stringify({ markdown: 'a'.repeat(5 * 1024 * 1024) }),
    })
  );

  expect(response.status).toBe(413);
  expect(await response.json()).toEqual({ error: expect.any(String) });
  expect(convertToDocx).not.toHaveBeenCalled();
});
