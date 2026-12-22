import { convertToDocx } from '@/lib/converter';
import { NextRequest } from 'next/server';
import { expect, it, vi } from 'vitest';
import { POST } from './route';

vi.mock('@/lib/converter', () => ({
  convertToDocx: vi.fn(async () => Buffer.from('converted')),
  convertToPdf: vi.fn(),
}));

function post(address: string) {
  return POST(
    new NextRequest('http://localhost/api/convert', {
      method: 'POST',
      headers: { 'x-forwarded-for': address },
      body: JSON.stringify({
        markdown: '# Title',
        format: 'docx',
        styles: {
          fontFamily: 'Inter',
          primaryColor: '#112233',
          secondaryColor: '#445566',
        },
      }),
    })
  );
}

it('returns 429 after 30 requests from one address', async () => {
  for (let i = 0; i < 30; i++) {
    expect((await post('10.0.0.1')).status).toBe(200);
  }

  const response = await post('10.0.0.1');

  expect(response.status).toBe(429);
  expect(Number(response.headers.get('Retry-After'))).toBeGreaterThan(0);
  expect(await response.json()).toEqual({ error: expect.any(String) });
  expect(convertToDocx).toHaveBeenCalledTimes(30);
  expect((await post('10.0.0.2')).status).toBe(200);
});
