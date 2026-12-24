# Export limits and server sizing

[Return to the README](../README.md)

## Requests and text

The [conversion route](../src/app/api/convert/route.ts) reads up to 5 MiB (5,242,880 bytes) of JSON, including styles and image data. Base64 adds roughly a third to the original image size. A 3.5 MiB upload leaves only about a third of a MiB for the rest of the request. UTF-8 text can use several bytes per character.

The [text check](../src/lib/text-limit.ts) allows 2,000,000 JavaScript string units (UTF-16). It discounts inline base64 image data. That data still counts toward the request size. The editor checks text length before sending an export, and the server checks again after replacing image markers.

## Document structure

Both exports use the [same parser limits](../src/lib/parse-document.ts). A short document with many links or table cells can cost more memory than a longer document of plain paragraphs.

- Up to 100,000 weighted parts. A plain paragraph and its text usually cost two parts. Formatting, links and separate text runs add parts. A heading, list item, code line, inline code span, escape or horizontal rule costs two before any child tokens. An ordered list costs four and an image costs five. Tables cost 30 plus one per row and two per cell, plus their content.
- Up to 100 levels of nesting. A list and its items use two levels. A separate guard stops the parser after 250,000 table cells, including padded cells and repeated parsing.
- Parsing starts with a two-second timeout. If little processor time was available, the parser can retry once with up to 20 seconds. Simplify deeply nested formatting or split the text at a heading if parsing fails.

The [converter](../src/lib/converter.ts) gives Pandoc, PDF image processing and wkhtmltopdf a shared 30-second budget after font retrieval. DOCX checks a 30-second deadline during conversion. These limits apply to processing time. If conversion exceeds its budget, the API returns HTTP 500 and suggests reducing the text or image count.

## Images

The file picker accepts one PNG, JPEG or GIF of up to 3.5 MiB. Embedded base64 images can also use WebP. SVG is unsupported. Both exporters count distinct image sources and enforce these limits.

| Check        | Limit                                            |
| ------------ | ------------------------------------------------ |
| Longest side | 65,535 pixels                                    |
| One image    | 51 megapixels                                    |
| All images   | 100 megapixels, charging at least one per source |

Exceeding these limits rejects the export. Above 25 megapixels, PDF reduces an image to about 12 megapixels and DOCX substitutes a note. A progressive JPEG with more than 100 scans cannot be embedded in DOCX or resized for PDF.

DOCX fits images inside 600 by 900 pixels without enlarging them. It converts WebP and some rotated images to PNG. These converted files share a [50,000,000-byte budget](../src/lib/converted-png.ts). The largest files lose pixels first while keeping the same displayed dimensions. Original files embedded unchanged do not use this budget.

If a file cannot be decoded, look for the message “Image could not be embedded” and check the server log. PDF can leave blank space for a damaged JPEG or PNG whose header looks valid.

## Traffic and memory

The [rate limiter](../src/lib/rate-limit.ts) uses the last address in X-Forwarded-For when present. Configure the proxy to set or append it. Each address starts with 30 requests and regains one every two seconds. Each process keeps up to 10,000 addresses in memory. Restarting the process resets that state.

The server allows two PDF and two DOCX exports concurrently by default. Set MAX_CONCURRENT_PDF_EXPORTS and MAX_CONCURRENT_DOCX_EXPORTS independently before starting the process. Values must be whole numbers from 1 to 100. Invalid values fall back to two. A busy format returns HTTP 503 with a five-second retry interval.

Pixel counts, document structure and simultaneous conversions matter more than upload size alone. Start with one export of each format on a small host. Measure peak memory with representative documents, then repeat with large images and concurrent requests before raising either limit.

Earlier project measurements put one PDF export with a photo at about 300 MB and a large PDF at 1.1 GB. A DOCX export with a photo took about 100 MB. Repeated large DOCX exports reached 2.3 GB with one at a time and 3.4 GB with two at a time. Allow about 4 GB for two large DOCX jobs plus room for PDF jobs. These figures are examples from earlier runs, not enforced limits.
