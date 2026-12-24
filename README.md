# Multi Docs

Write Markdown, preview it as you edit and download a consistently styled PDF or editable DOCX. Choose a font, set two heading colors and place an image in the document. See [Limitations](#limitations) for differences between formats.

![Console showing Markdown beside the illustrated lake survey report](public/showcase.png)

## Installation

Use Node.js 24 and pnpm 10.29.3. The package also accepts Node.js 22.19 through 22.x or 23.9 and newer. For PDF export, install [Pandoc](https://pandoc.org/installing.html) and [wkhtmltopdf](https://wkhtmltopdf.org/downloads.html) on the server and make both commands available on PATH. DOCX works without these two programs.

To install Pandoc, use `brew install pandoc` on macOS with Homebrew, `sudo apt install pandoc` on Debian or Ubuntu, or `choco install pandoc` on Windows with Chocolatey. Install wkhtmltopdf separately and check the [PDF font limitations](#limitations) before choosing a package.

```sh
git clone https://github.com/owieth/multi-docs-demo.git
cd multi-docs-demo
pnpm install --frozen-lockfile
pnpm dev
```

Open [localhost:3000](http://localhost:3000) or the address printed by Next.js. To check the PDF tools, run `pandoc --version` and `wkhtmltopdf --version`. For a production build, run `pnpm build` and then `pnpm start`.

## Usage

1. Edit the sample in **Markdown** or replace it with your own text. **Clear** empties the editor. **Reset to sample** restores the sample text. Keep a separate copy of your Markdown before leaving the page.
2. In **Style**, choose one of [ten fonts](src/lib/constants.ts) and set H1 and H2 colors with the pickers or six-digit hex values such as `#0e7490`.
3. For a picture, put `[IMAGE_PLACEHOLDER]` on its own line and upload a file in **Image**. Repeating the marker reuses the same picture. Without an upload the marker disappears from the output.
4. Review the page beside the editor or below it on a phone. Split and zoom affect only the view. Export either file from any tab.

| Download | Windows or Linux     | macOS                   |
| -------- | -------------------- | ----------------------- |
| PDF      | Ctrl + Enter         | Command + Enter         |
| DOCX     | Ctrl + Shift + Enter | Command + Shift + Enter |

## Limitations

- The preview, PDF renderer and word processor lay out text independently. Line breaks, page breaks and fonts can differ. DOCX names the font, so a reader without that font may see a substitute.
- The Debian and Ubuntu packages of wkhtmltopdf draw PDF text as outlines, so you cannot select it.
- PDF code needs FreeMono to appear monospaced, including on Linux. On Debian and Ubuntu, install it with `sudo apt install fonts-freefont-ttf`.
- On macOS without Docker, wkhtmltopdf renders every font as Helvetica in PDFs. Code appears in a normal font and very long bold code can lose a character or two at the end of a line.
- Very long code in table cells or many columns can make the text of the entire PDF smaller. DOCX gives columns equal widths.
- Links within the same document stay plain text in DOCX. Web and email links can remain clickable.
- Use Markdown instead of raw HTML. PDF export removes raw HTML tags but keeps the text inside inline tags and turns `<br>` into a line break. External image paths and URLs export as alternative text. Upload the image or embed its data.
- Images over 25 megapixels are reduced in PDF and replaced with a note in DOCX. There are no controls for headers, footers or manual page breaks.

## Export limits

| Resource                       | Limit                                              |
| ------------------------------ | -------------------------------------------------- |
| JSON request including images  | 5 MiB                                              |
| Text                           | 2 million UTF-16 units excluding base64 image data |
| Structure                      | 100,000 weighted parts and 100 nesting levels      |
| Upload                         | One PNG, JPEG or GIF up to 3.5 MiB                 |
| Image pixels                   | 51 megapixels each, 100 total                      |
| Concurrent exports per process | Two PDF and two DOCX by default                    |

See [Export limits and server sizing](docs/limits.md) for memory planning, timeouts, rate limits, configuration and image processing.

## API

Send JSON to `POST /api/convert` with the following fields.

```json
{
  "markdown": "# Field notes\n\n## North shore\n\nThe lake was calm.",
  "format": "pdf",
  "styles": {
    "fontFamily": "Source Sans 3",
    "primaryColor": "#083344",
    "secondaryColor": "#0e7490"
  }
}
```

Use `pdf` or `docx`. The optional `image` object takes `mimeType` and `base64` without a data URL prefix. A successful request returns a binary attachment named `document.pdf` or `document.docx`. Errors include a JSON `error` message. Check input on 400 or 413 and retry later on 429 or 503. If a 500 response says the export exceeded 30 seconds, retry with less text or fewer images. For other 500 errors, check the server log.

## Architecture

```mermaid
flowchart LR
  Editor -->|Live Markdown| Preview[marked and DOMPurify]
  Editor -->|Export request| API[Next.js route]
  API --> Limits[Validation and parser limits]
  Limits --> Pandoc --> HTML --> wkhtmltopdf --> PDF
  Limits --> Tokens[marked tokens] --> docx --> DOCX
```

The browser renders the preview locally. Export sends the text, style choices and optional upload to the server. The PDF path builds temporary files and applies a Pandoc Lua filter. The DOCX path builds document elements in memory. Both use Sharp for image processing.

| Layer     | Technology                                             |
| --------- | ------------------------------------------------------ |
| App       | Next.js 16 App Router, React 19 and TypeScript         |
| UI        | Tailwind CSS 4, Base UI and IBM Plex Mono              |
| Documents | marked, DOMPurify, Sharp, Pandoc, wkhtmltopdf and docx |
| Tests     | Vitest and jsdom                                       |

## Project structure

```text
.github/workflows/        CI checks
docs/                     Landing page, search metadata and export limits
public/                   Showcase, dot pattern and static assets
src/
  app/                    page.tsx, layout.tsx, globals.css, icon.svg
    api/convert/          route.ts and API tests
  components/
    DocumentConverter.tsx, MarkdownEditor.tsx, ConfirmDialog.tsx
    PreviewPane.tsx, PreviewErrorBoundary.tsx
    MarkdownPreview.tsx, MarkdownPreview.module.css
    StyleControls.tsx, StylePreview.tsx, ColorField.tsx
    GoogleFont.tsx, ImageUpload.tsx
    icons/                Spinner.tsx and UploadIcon.tsx
  lib/
    converter.ts, pandoc-filter.ts, parse-document.ts
    image.ts, converted-png.ts, markdownPreview.ts
    concurrency-limit.ts, rate-limit.ts, request-body.ts, text-limit.ts
    constants.ts, exportError.ts
  types/index.ts          Shared types
  landing-page.test.ts    Static page tests
templates/                Reference files, not loaded by the converter
```

Other tests live beside the source files. Use these commands to run the CI checks locally.

```sh
pnpm lint
pnpm exec next typegen
pnpm exec tsc --noEmit
pnpm test
pnpm build
```

## Docker deployment

Save this example as `Dockerfile` at the repository root. It uses the patched Qt build of wkhtmltopdf and includes FreeMono for code. The build needs access to Google Fonts. The server also fetches fonts for PDF export and falls back if it cannot load them.

```dockerfile
FROM node:24-bookworm-slim

# Install system dependencies. The wkhtmltox package is built with patched Qt,
# which embeds the selected fonts in the PDF.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates curl fonts-freefont-ttf pandoc \
    && curl -fsSL -o /tmp/wkhtmltox.deb "https://github.com/wkhtmltopdf/packaging/releases/download/0.12.6.1-3/wkhtmltox_0.12.6.1-3.bookworm_$(dpkg --print-architecture).deb" \
    && apt-get install -y --no-install-recommends /tmp/wkhtmltox.deb \
    && rm -rf /tmp/wkhtmltox.deb /var/lib/apt/lists/*

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN npm install -g pnpm@10.29.3 && pnpm install --frozen-lockfile

COPY . .
RUN pnpm build

EXPOSE 3000
CMD ["pnpm", "start"]
```

## License

MIT
