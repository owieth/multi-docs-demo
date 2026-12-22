'use client';

import { ImageUpload } from '@/components/ImageUpload';
import { MarkdownEditor } from '@/components/MarkdownEditor';
import { StyleControls } from '@/components/StyleControls';
import { StylePreview } from '@/components/StylePreview';
import { ExportFormat, StyleConfig, UploadedImage } from '@/types';
import { useState } from 'react';

// Popular Google Fonts
const FONTS = [
  { name: 'Inter', value: 'Inter' },
  { name: 'Roboto', value: 'Roboto' },
  { name: 'Open Sans', value: 'Open Sans' },
  { name: 'Lato', value: 'Lato' },
  { name: 'Montserrat', value: 'Montserrat' },
  { name: 'Poppins', value: 'Poppins' },
  { name: 'Source Sans 3', value: 'Source Sans 3' },
  { name: 'Nunito', value: 'Nunito' },
  { name: 'Playfair Display', value: 'Playfair Display' },
  { name: 'Merriweather', value: 'Merriweather' },
];

const SAMPLE_MARKDOWN = `# Document Title

This is a sample document demonstrating the markdown to PDF/DOCX converter with custom styling.

## Introduction

Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.

[IMAGE_PLACEHOLDER]

### Key Features

- Custom fonts and typography
- Heading colors that match across formats
- Image support with centering
- Code block formatting

## Code Example

Here's a code snippet:

\`\`\`javascript
function greet(name) {
  return \`Hello, \${name}!\`;
}
\`\`\`

## Conclusion

> This blockquote demonstrates styled quotes in both PDF and DOCX output.

Thank you for trying this converter!
`;

export default function Home() {
  const [markdown, setMarkdown] = useState(SAMPLE_MARKDOWN);
  const [loading, setLoading] = useState<ExportFormat | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [styles, setStyles] = useState<StyleConfig>({
    fontFamily: 'Inter',
    primaryColor: '#1e3a5f',
    secondaryColor: '#2d5a87',
  });
  const [image, setImage] = useState<UploadedImage | null>(null);

  async function handleExport(format: ExportFormat) {
    setLoading(format);
    setError(null);

    try {
      const response = await fetch('/api/convert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          markdown,
          format,
          styles,
          image: image
            ? { base64: image.base64, mimeType: image.mimeType }
            : undefined,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Conversion failed');
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `document.${format}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setLoading(null);
    }
  }

  return (
    <div className="min-h-dvh bg-zinc-50 p-8">
      <div className="mx-auto max-w-5xl">
        <header className="mb-8">
          <h1 className="text-2xl font-semibold text-zinc-900">
            Markdown to PDF/DOCX
          </h1>
          <p className="mt-1 text-zinc-600">
            Convert markdown with custom styling to identical PDF and DOCX
            output
          </p>
        </header>

        <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
          <MarkdownEditor
            markdown={markdown}
            onMarkdownChange={setMarkdown}
            loading={loading}
            onExport={handleExport}
          />

          <div className="space-y-4">
            <StyleControls
              fonts={FONTS}
              styles={styles}
              onStylesChange={setStyles}
            />
            <ImageUpload image={image} onImageChange={setImage} />
            <StylePreview styles={styles} />
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded-md bg-red-50 p-4 text-sm text-red-700">
            {error}
          </div>
        )}

        <footer className="mt-6 text-center text-sm text-zinc-500">
          Using Pandoc for conversion
        </footer>
      </div>
    </div>
  );
}
