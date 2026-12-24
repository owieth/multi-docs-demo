import { FONTS } from '@/lib/constants';
import {
  convertToDocx,
  convertToPdf,
  ExportTimeoutError,
  ImageLimitError,
} from '@/lib/converter';
import { DocumentLimitError } from '@/lib/text-limit';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';

vi.mock('@/lib/converter', () => ({
  convertToDocx: vi.fn(),
  convertToPdf: vi.fn(),
  ExportTimeoutError: class extends Error {},
  ImageLimitError: class extends Error {},
}));

const validBody = {
  markdown: '# Title',
  format: 'docx',
  styles: {
    fontFamily: 'Inter',
    primaryColor: '#112233',
    secondaryColor: '#445566',
  },
};

function post(body: unknown) {
  return POST(
    new NextRequest('http://localhost/api/convert', {
      method: 'POST',
      body: JSON.stringify(body),
    })
  );
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('POST /api/convert', () => {
  it.each([
    { name: 'missing markdown', body: { ...validBody, markdown: undefined } },
    { name: 'empty markdown', body: { ...validBody, markdown: '' } },
    { name: 'non-string markdown', body: { ...validBody, markdown: 42 } },
    { name: 'missing format', body: { ...validBody, format: undefined } },
    { name: 'unknown format', body: { ...validBody, format: 'html' } },
    { name: 'missing styles', body: { ...validBody, styles: undefined } },
    ...Object.keys(validBody.styles).map(key => ({
      name: `missing ${key}`,
      body: { ...validBody, styles: { ...validBody.styles, [key]: undefined } },
    })),
  ])('rejects $name without converting', async ({ body }) => {
    const response = await post(body);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: expect.any(String) });
    expect(convertToDocx).not.toHaveBeenCalled();
    expect(convertToPdf).not.toHaveBeenCalled();
  });

  it.each([
    {
      format: 'docx',
      convert: convertToDocx,
      unused: convertToPdf,
      contentType:
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    },
    {
      format: 'pdf',
      convert: convertToPdf,
      unused: convertToDocx,
      contentType: 'application/pdf',
    },
  ])(
    'returns the converted $format as a download',
    async ({ format, convert, unused, contentType }) => {
      vi.mocked(convert).mockResolvedValue(Buffer.from('converted'));

      const response = await post({ ...validBody, format });

      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toBe(contentType);
      expect(response.headers.get('Content-Disposition')).toBe(
        `attachment; filename="document.${format}"`
      );
      expect(await response.text()).toBe('converted');
      expect(convert).toHaveBeenCalledWith(
        expect.objectContaining({
          markdown: validBody.markdown,
          styles: validBody.styles,
        })
      );
      expect(unused).not.toHaveBeenCalled();
    }
  );

  it.each(['Comic Sans', 'inter', "Inter'; } body { color: red", ['Inter']])(
    'rejects the unsupported font family %j',
    async fontFamily => {
      const response = await post({
        ...validBody,
        styles: { ...validBody.styles, fontFamily },
      });

      expect(response.status).toBe(400);
      expect(convertToDocx).not.toHaveBeenCalled();
    }
  );

  it.each(FONTS)('accepts the font family %s', async fontFamily => {
    vi.mocked(convertToDocx).mockResolvedValue(Buffer.from('converted'));

    const response = await post({
      ...validBody,
      styles: { ...validBody.styles, fontFamily },
    });

    expect(response.status).toBe(200);
  });

  it.each(
    ['primaryColor', 'secondaryColor'].flatMap(key =>
      [
        'red',
        '#fff',
        '112233',
        '#11223g',
        '#112233; margin: 0',
        '#112233\n',
      ].map(color => ({ key, color }))
    )
  )('rejects $key $color', async ({ key, color }) => {
    const response = await post({
      ...validBody,
      styles: { ...validBody.styles, [key]: color },
    });

    expect(response.status).toBe(400);
    expect(convertToDocx).not.toHaveBeenCalled();
  });

  it('rejects an image whose data does not match its type', async () => {
    const response = await post({
      ...validBody,
      image: { mimeType: 'image/png', base64: 'aGVsbG8=' },
    });

    expect(response.status).toBe(400);
    expect(convertToDocx).not.toHaveBeenCalled();
  });

  it('passes a valid image to the converter', async () => {
    vi.mocked(convertToDocx).mockResolvedValue(Buffer.from('converted'));
    const image = { mimeType: 'image/png', base64: 'iVBORw0KGgo=' };

    const response = await post({ ...validBody, image });

    expect(response.status).toBe(200);
    expect(convertToDocx).toHaveBeenCalledWith(
      expect.objectContaining({ image })
    );
  });

  it.each([
    { format: 'pdf', convert: convertToPdf },
    { format: 'docx', convert: convertToDocx },
  ])(
    'explains when an image is over the $format limit',
    async ({ format, convert }) => {
      vi.mocked(convert).mockRejectedValue(
        new ImageLimitError('Image too large')
      );

      const response = await post({ ...validBody, format });

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: 'Image too large' });
    }
  );

  it.each([
    { format: 'pdf', convert: convertToPdf },
    { format: 'docx', convert: convertToDocx },
  ])(
    'explains when a document is too long for $format',
    async ({ format, convert }) => {
      vi.mocked(convert).mockRejectedValue(new DocumentLimitError('Too long'));

      const response = await post({ ...validBody, format });

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: 'Too long' });
    }
  );

  it('explains when an export takes too long', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const timeout = new ExportTimeoutError();
    timeout.message = 'Took too long';
    vi.mocked(convertToDocx).mockRejectedValue(timeout);

    const response = await post(validBody);

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Took too long' });
    consoleError.mockRestore();
  });

  it('returns 500 when the conversion fails', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const failure = new Error('Command failed: pandoc /tmp/input.md');
    vi.mocked(convertToDocx).mockRejectedValue(failure);

    const response = await post(validBody);

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Conversion failed' });
    expect(consoleError).toHaveBeenCalledWith('Conversion error:', failure);
    consoleError.mockRestore();
  });
});
