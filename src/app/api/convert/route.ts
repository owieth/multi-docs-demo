import { ConvertOptions, convertToDocx, convertToPdf } from '@/lib/converter';
import { getClientAddress, RateLimiter } from '@/lib/rate-limit';
import { StyleConfig } from '@/types';
import { NextRequest, NextResponse } from 'next/server';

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

export async function POST(request: NextRequest) {
  const address = getClientAddress(request.headers);
  const retryAfter = address ? rateLimiter.take(address) : 0;
  if (retryAfter > 0) {
    return NextResponse.json(
      { error: `Too many requests, try again in ${retryAfter} seconds` },
      { status: 429, headers: { 'Retry-After': String(retryAfter) } }
    );
  }

  try {
    const body: RequestBody = await request.json();
    const { markdown, format, styles, image } = body;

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

    const options: ConvertOptions = {
      markdown,
      styles,
      image,
    };

    const buffer =
      format === 'pdf'
        ? await convertToPdf(options)
        : await convertToDocx(options);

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
    console.error('Conversion error:', error);
    return NextResponse.json(
      { error: 'Conversion failed', details: String(error) },
      { status: 500 }
    );
  }
}
