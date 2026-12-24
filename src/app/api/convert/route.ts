import {
  ConcurrencyLimiter,
  parseLimit,
  ServerBusyError,
} from '@/lib/concurrency-limit';
import { FONTS, HEX_COLOR } from '@/lib/constants';
import {
  ConvertOptions,
  convertToDocx,
  convertToPdf,
  ExportTimeoutError,
  ImageLimitError,
} from '@/lib/converter';
import { isSupportedImage } from '@/lib/image';
import { getClientAddress, RateLimiter } from '@/lib/rate-limit';
import { BodyTooLargeError, readJsonBody } from '@/lib/request-body';
import { DocumentLimitError } from '@/lib/text-limit';

import { StyleConfig } from '@/types';
import { NextRequest, NextResponse } from 'next/server';

const MAX_BODY_BYTES = 5 * 1024 * 1024;

interface RequestBody {
  markdown: string;
  format: 'pdf' | 'docx';
  styles: StyleConfig;
  image?: {
    base64: string;
    mimeType: string;
  };
}

const rateLimiter = new RateLimiter({ capacity: 30, refillIntervalMs: 2000 });

const BUSY_RETRY_SECONDS = 5;

// DOCX exports are usually short and small, so PDF exports must not block them
const limiters = {
  pdf: new ConcurrencyLimiter(
    parseLimit(process.env.MAX_CONCURRENT_PDF_EXPORTS, 2)
  ),
  docx: new ConcurrencyLimiter(
    parseLimit(process.env.MAX_CONCURRENT_DOCX_EXPORTS, 2)
  ),
};

export async function POST(request: NextRequest) {
  const address = getClientAddress(request.headers);
  const retryAfter = address ? rateLimiter.take(address) : 0;
  if (retryAfter > 0) {
    return NextResponse.json(
      { error: `Too many requests, try again in ${retryAfter} seconds` },
      { status: 429, headers: { 'Retry-After': String(retryAfter) } }
    );
  }

  let format: RequestBody['format'] | undefined;
  try {
    const body = await readJsonBody<RequestBody>(request, MAX_BODY_BYTES);
    const { markdown, styles, image } = body;
    format = body.format;

    if (!markdown || typeof markdown !== 'string') {
      return NextResponse.json(
        { error: 'Markdown content is required' },
        { status: 400 }
      );
    }

    if (format !== 'pdf' && format !== 'docx') {
      return NextResponse.json(
        { error: "Format must be 'pdf' or 'docx'" },
        { status: 400 }
      );
    }

    if (
      !styles ||
      !styles.fontFamily ||
      !styles.primaryColor ||
      !styles.secondaryColor
    ) {
      return NextResponse.json(
        { error: 'Style configuration is required' },
        { status: 400 }
      );
    }

    if (!FONTS.includes(styles.fontFamily)) {
      return NextResponse.json(
        { error: 'Font family is not supported' },
        { status: 400 }
      );
    }

    if (
      !HEX_COLOR.test(styles.primaryColor) ||
      !HEX_COLOR.test(styles.secondaryColor)
    ) {
      return NextResponse.json(
        { error: 'Colors must be hex values such as #1e3a5f' },
        { status: 400 }
      );
    }

    if (image && !isSupportedImage(image)) {
      return NextResponse.json(
        { error: 'Image must be a valid PNG, JPEG or GIF file' },
        { status: 400 }
      );
    }

    const options: ConvertOptions = {
      markdown,
      styles,
      image,
      signal: request.signal,
    };

    const convert = format === 'pdf' ? convertToPdf : convertToDocx;
    const buffer = await limiters[format].run(() => convert(options));

    const contentType =
      format === 'pdf'
        ? 'application/pdf'
        : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `attachment; filename="document.${format}"`,
      },
    });
  } catch (error) {
    if (error instanceof BodyTooLargeError) {
      return NextResponse.json(
        { error: 'Request must not be larger than 5 MB' },
        { status: 413 }
      );
    }

    if (error instanceof ServerBusyError) {
      return NextResponse.json(
        {
          error: `The server is busy with other ${format?.toUpperCase()} exports, please try again in a few seconds`,
        },
        { status: 503, headers: { 'Retry-After': String(BUSY_RETRY_SECONDS) } }
      );
    }

    // The client is gone, so nobody reads this response
    if (request.signal.aborted) {
      return new NextResponse(null, { status: 499 });
    }

    if (
      error instanceof ImageLimitError ||
      error instanceof DocumentLimitError
    ) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    console.error('Conversion error:', error);
    return NextResponse.json(
      {
        error:
          error instanceof ExportTimeoutError
            ? error.message
            : 'Conversion failed',
      },
      { status: 500 }
    );
  }
}
