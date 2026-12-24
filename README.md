# Markdown to PDF/DOCX Converter

A Next.js proof-of-concept application that converts Markdown documents to both PDF and DOCX formats with **identical custom styling**. Users can customize fonts (via Google Fonts API), heading colors, and embed images.

<div align="center">

![Showcase](/public/showcase.png 'Showcase')

</div>

## Features

- Markdown editor with optional live preview
- Export to PDF and DOCX with matching styles
- Google Fonts integration (10 popular fonts)
- Custom colors for H1 (primary) and H2 (secondary) headings
- Image upload with placeholder system
- Server-side conversion

## Architecture

### System Overview

```mermaid
flowchart TB
    subgraph Frontend["Frontend (Next.js)"]
        subgraph UI["DocumentConverter.tsx"]
            Editor["Markdown Editor<br/>(textarea)"]
            Styles["Style Controls<br/>• Font Select<br/>• Color Pickers"]
            Image["Image Upload<br/>(base64 encode)"]
        end
        Buttons["Export Buttons<br/>[PDF] [DOCX]"]
    end

    subgraph Backend["API Route (route.ts)"]
        subgraph Converter["converter.ts"]
            PDF["convertToPdf()"]
            DOCX["convertToDocx()"]
        end
    end

    subgraph PDFPipeline["PDF Pipeline"]
        FetchFont["Fetch Google Font CSS"]
        GenHTML["Generate HTML + CSS"]
        Pandoc["Pandoc + wkhtmltopdf"]
    end

    subgraph DOCXPipeline["DOCX Pipeline"]
        ParseMD["Parse Markdown<br/>(marked.js)"]
        BuildDoc["Build Document<br/>(docx library)"]
        Pack["Packer.toBuffer()"]
    end

    Download["Browser Download"]

    Editor --> Buttons
    Styles --> Buttons
    Image --> Buttons
    Buttons -->|"POST /api/convert<br/>{markdown, format, styles, image?}"| Backend

    PDF --> FetchFont --> GenHTML --> Pandoc
    DOCX --> ParseMD --> BuildDoc --> Pack

    Pandoc -->|"Binary (PDF)"| Download
    Pack -->|"Binary (DOCX)"| Download
```

### Conversion Flow

```mermaid
sequenceDiagram
    participant User
    participant UI as Frontend (DocumentConverter.tsx)
    participant API as API Route
    participant Conv as Converter
    participant Ext as External Tools

    User->>UI: Enter markdown + styles
    User->>UI: Click Export (PDF/DOCX)
    UI->>API: POST /api/convert

    alt PDF Format
        API->>Conv: convertToPdf(options)
        Conv->>Ext: Fetch Google Font CSS
        Ext-->>Conv: Font CSS
        Conv->>Conv: Generate HTML template
        Conv->>Ext: pandoc + wkhtmltopdf
        Ext-->>Conv: PDF Buffer
    else DOCX Format
        API->>Conv: convertToDocx(options)
        Conv->>Conv: marked.lexer(markdown)
        Conv->>Conv: Build Document (docx lib)
        Conv->>Conv: Packer.toBuffer()
    end

    Conv-->>API: Buffer
    API-->>UI: Binary Response
    UI-->>User: File Download
```

## How It Works

### PDF Generation

1. **Fetch Google Font CSS** - The selected font's CSS is fetched from Google Fonts API with font weights 400 and 700, and the font files are embedded as data URIs
2. **Generate HTML Template** - A complete HTML document is generated with embedded CSS styles:
   - Font family applied to all text elements
   - Primary color for H1 headings
   - Secondary color for H2/H3 headings
   - Code blocks, blockquotes, tables styling
3. **Convert with Pandoc** - Pandoc turns the markdown into HTML, and a filter keeps only self-contained content and lists the images
4. **Check Images** - The size of each image is read from its header. Images over 25 megapixels are scaled down, and images over 51 megapixels are rejected
5. **Render with wkhtmltopdf** - Uses these options:
   - `--disable-local-file-access`, `--disable-javascript` and a closed `--proxy`, so the engine renders only what is in the document; `--allow` opens the directory with the checked images
   - Custom margins (25mm all sides)

### DOCX Generation

1. **Parse Markdown** - Uses `marked.js` to tokenize markdown into AST, and rejects documents over the [length limits](#document-length)
2. **Check Images** - The size of each image is read from its header, with the same limits as in PDF
3. **Build Document Programmatically** - Uses `docx` library to create:
   - Paragraphs with font family and size
   - Headings with custom colors (primary/secondary)
   - Bulleted, numbered and task lists, including nested levels
   - Tables with column alignment, and horizontal rules
   - Code blocks with monospace font and shading
   - Blockquotes with italic styling
   - Images at their own proportions, scaled down to fit the page; other formats such as WebP are converted to PNG
4. **Pack to Buffer** - Uses `Packer.toBuffer()` to generate the DOCX binary

## Tech Stack

| Component       | Technology              |
| --------------- | ----------------------- |
| Framework       | Next.js 15 (App Router) |
| Language        | TypeScript              |
| Styling         | Tailwind CSS            |
| PDF Engine      | Pandoc + wkhtmltopdf    |
| DOCX Engine     | docx (npm)              |
| Markdown Parser | marked                  |
| HTML Sanitiser  | DOMPurify               |
| Fonts           | Google Fonts API        |

## Prerequisites

### Node.js

Node.js 22.19 or later, or 23.9 or later. Older versions cannot export documents. The Docker image and the CI checks use Node.js 24.

### System Dependencies

**macOS:**

```bash
brew install pandoc wkhtmltopdf
```

PDFs exported on macOS use Helvetica instead of the selected font, see [Troubleshooting](#fonts-not-rendering-in-pdf).

**Ubuntu/Debian:**

```bash
sudo apt-get install pandoc wkhtmltopdf
```

**Windows:**

```powershell
choco install pandoc wkhtmltopdf
```

Verify installation:

```bash
pandoc --version
wkhtmltopdf --version
```

## Installation

```bash
# Clone the repository
git clone <repository-url>
cd multi-docs-demo

# Install dependencies
pnpm install

# Start development server
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000)

## Configuration

| Environment variable          | Default | Description                                                                      |
| ----------------------------- | ------- | -------------------------------------------------------------------------------- |
| `MAX_CONCURRENT_PDF_EXPORTS`  | `2`     | PDF exports that may run at once per server instance; any others get a 503 error |
| `MAX_CONCURRENT_DOCX_EXPORTS` | `2`     | The same for DOCX exports, which are counted separately                          |

One PDF export with a photo takes about 300 MB of memory, and the largest documents take about 1.1 GB. A DOCX export with a photo takes about 100 MB. With the largest images and texts, memory grows over several exports in a row, up to 2.3 GB for one export at a time and 3.4 GB for two at once. Plan 4 GB for two DOCX exports at once, plus the memory for PDF exports. Raise a limit only if the server has enough memory for that many exports. The variables are read when the server starts. Each accepts whole numbers from 1 to 100; for anything else the server logs a warning and uses the default.

## Project Structure

```
multi-docs-demo/
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   └── convert/
│   │   │       └── route.ts      # POST endpoint for conversion
│   │   ├── layout.tsx            # Root layout
│   │   ├── page.tsx              # Page shell and font list
│   │   └── globals.css           # Global styles
│   ├── components/
│   │   ├── DocumentConverter.tsx # Client state and export request
│   │   ├── MarkdownEditor.tsx    # Textarea, export, clear and reset
│   │   ├── ConfirmDialog.tsx     # Dialog for destructive actions
│   │   ├── PreviewPane.tsx       # Loads the preview, handles failures
│   │   ├── PreviewErrorBoundary.tsx # Message when the preview fails
│   │   ├── MarkdownPreview.tsx   # Rendered markdown with the styles
│   │   ├── StyleControls.tsx     # Font select and color pickers
│   │   ├── ColorField.tsx        # Color picker and hex input
│   │   ├── ImageUpload.tsx       # Image input and preview
│   │   ├── StylePreview.tsx      # Live style preview
│   │   ├── GoogleFont.tsx        # Loads the selected font for the previews
│   │   └── icons/                # SVG icons
│   ├── lib/
│   │   ├── converter.ts          # PDF/DOCX conversion logic
│   │   ├── exportError.ts        # Message for failed exports
│   │   ├── markdownPreview.ts    # Markdown to sanitised HTML
│   │   ├── parse-document.ts     # Parses markdown within the limits
│   │   └── text-limit.ts         # Text length limit, also used in the browser
│   └── types/
│       └── index.ts              # Shared types
├── templates/
│   └── pdf-template.html         # Legacy PDF template
├── package.json
└── README.md
```

## API Reference

### POST `/api/convert`

Converts markdown to PDF or DOCX format.

**Request Body:**

```typescript
{
  markdown: string;           // Markdown content
  format: 'pdf' | 'docx';     // Output format
  styles: {
    fontFamily: string;       // Google Font name (e.g., "Inter")
    primaryColor: string;     // H1 color in hex (e.g., "#1e3a5f")
    secondaryColor: string;   // H2 color in hex (e.g., "#2d5a87")
  };
  image?: {                   // Optional image
    base64: string;           // Base64-encoded image data
    mimeType: string;         // MIME type (e.g., "image/png")
  };
}
```

**Response:**

- `200 OK` - Binary file (PDF or DOCX)
- `400 Bad Request` - Missing or invalid fields, a document over the limits (see [Document length](#document-length)), or images over the limits (see [Images not appearing](#images-not-appearing))
- `413 Payload Too Large` - Request body over 5 MB (an image of about 3.7 MB)
- `429 Too Many Requests` - More than 30 requests per minute from one address (see `Retry-After`)
- `500 Internal Server Error` - Conversion failed or took longer than 30 seconds
- `503 Service Unavailable` - Too many exports of this format are running (see `Retry-After` and [Configuration](#configuration))

The rate limit is kept in memory, so each server instance counts on its own and a restart resets it. It uses the last address in `X-Forwarded-For`, so run the app behind a proxy that sets or appends this header.

**Headers:**

```
Content-Type: application/pdf
           or application/vnd.openxmlformats-officedocument.wordprocessingml.document
Content-Disposition: attachment; filename="document.pdf" (or .docx)
```

## Available Fonts

The following Google Fonts are available:

| Font             | Style                          |
| ---------------- | ------------------------------ |
| Inter            | Sans-serif, modern             |
| Roboto           | Sans-serif, Google's signature |
| Open Sans        | Sans-serif, highly readable    |
| Lato             | Sans-serif, warm               |
| Montserrat       | Sans-serif, geometric          |
| Poppins          | Sans-serif, geometric          |
| Source Sans 3    | Sans-serif, Adobe              |
| Nunito           | Sans-serif, rounded            |
| Playfair Display | Serif, elegant                 |
| Merriweather     | Serif, traditional             |

## Image Placeholder

To include an image in your document, add this placeholder in your markdown:

```markdown
[IMAGE_PLACEHOLDER]
```

Then upload an image using the UI. The placeholder will be replaced with the uploaded image in both PDF and DOCX outputs.

If no image is uploaded, the placeholder is automatically removed from the output.

## Usage Example

1. Enter or paste your markdown content in the editor
2. Select a font from the dropdown
3. Choose colors for H1 and H2 headings using the color pickers
4. (Optional) Upload an image and add `[IMAGE_PLACEHOLDER]` where you want it
5. Click **Export PDF** or **Export DOCX**
6. The file downloads automatically

Keyboard: `Ctrl+Enter` exports a PDF and `Ctrl+Shift+Enter` a DOCX (`⌘` instead of `Ctrl` on macOS).

## Document Length

PDF and DOCX exports have the same limits. A document over them is rejected with a message, and the text stays in the editor.

- **2 million characters**, without embedded images. The editor checks this before it sends the document. In scripts that need three bytes per character, such as Chinese or Hindi, the limit of 5 MB per request comes first, at about 1.7 million characters.
- **100,000 parts.** Short lines cost as much as long ones, so the number of characters alone does not show how large an export gets. Each paragraph, link, bold or italic phrase and stretch of text between them counts as one part, so a plain paragraph is two: the paragraph and its text. A line of code, heading, list item, table cell, piece of inline code, escaped character or horizontal rule counts as 2, an ordered list as 4, an image as 5 and a table as 30.
- **100 levels** of nested lists, quotes and formatting. A nested list takes two levels.
- **Two seconds of processor time** to parse the markdown. Large books take about 0.25 seconds; only text with thousands of unclosed or nested formatting marks in one paragraph, or similar, takes longer. Time spent waiting for a busy processor does not count, up to 20 seconds.

For comparison, the Rust book has 1.2 million characters and 45,000 parts, and the Rust reference 1.2 million and 79,000. Long PDF exports can reach the time limit of 30 seconds first, and then also fail with a message.

## Limitations

- **Raw HTML in PDF**: HTML tags in the markdown are dropped (their text and `<br>` are kept)
- **Linked Images in PDF**: Only uploaded or embedded (`data:`) images are rendered; images referenced by URL or path are replaced by their alt text
- **Font Rendering**: Some complex fonts may not render identically between PDF and DOCX
- **Tables**: Columns share the page width equally in DOCX
- **Wide Tables in PDF**: Addresses and words of more than 40 characters wrap in cells, but many columns or long code in cells make the text of the whole PDF smaller
- **Code Highlighting**: Syntax highlighting not included (monospace only)
- **Page Breaks**: No explicit page break control
- **Headers/Footers**: Not implemented in this POC
- **Linked Images**: Images referenced by URL export as their alt text in DOCX
- **Links in DOCX**: Web (`http`, `https`) and mail links stay clickable; links to headings, files and other addresses export as plain text

## Docker Deployment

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
RUN npm install -g pnpm && pnpm install --frozen-lockfile

COPY . .
RUN pnpm build

EXPOSE 3000
CMD ["pnpm", "start"]
```

## Troubleshooting

### "pandoc: command not found"

Install Pandoc using your system's package manager (see Prerequisites).

### "wkhtmltopdf: command not found"

Install wkhtmltopdf using your system's package manager (see Prerequisites).

### Fonts not rendering in PDF

- On current macOS versions wkhtmltopdf 0.12.6 renders every font as Helvetica, including installed ones. No newer macOS build exists. Run the app in Docker (see above) to get the selected font
- The `wkhtmltopdf` package from Debian and Ubuntu draws the selected font as outlines, so the text cannot be selected. The package used in the Dockerfile embeds the font
- Code uses FreeMono, a monospaced font from the package `fonts-freefont-ttf` in the Dockerfile. Without it, or on macOS, code in PDFs is not monospaced
- Ensure the server has network access to `fonts.googleapis.com` and `fonts.gstatic.com`
- Verify the font name matches exactly (case-sensitive)

### DOCX colors not applying

- Ensure hex colors include the `#` prefix in the UI
- The converter strips `#` internally for the docx library

### Images not appearing

- Verify the image is properly base64-encoded
- Check the `[IMAGE_PLACEHOLDER]` text is exactly as shown (case-insensitive)
- `[Image could not be embedded]` marks an image that cannot be read or is not allowed; the server log has the reason. In PDF, a damaged image of up to 25 megapixels can leave an empty space instead, because only its header is checked
- The upload accepts PNG, JPEG and GIF images of up to 3.5 MB
- PDF and DOCX embed PNG, JPEG, GIF and WebP, but no other formats such as SVG
- An export fails with a message when an image has more than 51 megapixels or a side longer than 65,535 pixels, or when all images together have more than 100 megapixels, where every image counts as at least one
- Images over 25 megapixels are scaled down to 12 in PDF. DOCX does not embed them
- DOCX export converts WebP images and rotated PNG files to new PNG files. Together these may take 50 MB. Only when they are over it, the largest ones are embedded with fewer pixels, at the same size on the page. Small images keep all their pixels and leave the space they do not need to the large ones. Screenshots usually stay far below the limit. Other PNG, JPEG and GIF images do not count, and unrotated ones are embedded unchanged
- Progressive JPEGs with more than 100 scans are not embedded in DOCX, and in PDF only up to 25 megapixels. Usual files have about ten

## Future Improvements

- [ ] Add more Google Fonts options
- [ ] Custom font upload support
- [ ] Multiple image placeholders
- [ ] Table of contents generation
- [ ] Page headers and footers
- [ ] Syntax highlighting for code blocks
- [ ] Custom page sizes (A4, Letter, etc.)
- [ ] Watermark support
- [ ] Batch conversion API

## License

MIT
