'use client';

import { getExportErrorMessage } from '@/lib/exportError';
import { checkTextLength } from '@/lib/text-limit';
import { ExportFormat, StyleConfig, UploadedImage } from '@/types';
import { useEffect, useState } from 'react';
import { ImageUpload } from './ImageUpload';
import { MarkdownEditor } from './MarkdownEditor';
import { StyleControls } from './StyleControls';
import { StylePreview } from './StylePreview';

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

interface DocumentConverterProps {
  fonts: string[];
}

export function DocumentConverter({ fonts }: DocumentConverterProps) {
  const [markdown, setMarkdown] = useState(SAMPLE_MARKDOWN);
  const [loading, setLoading] = useState<ExportFormat | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exported, setExported] = useState<ExportFormat | null>(null);
  const [styles, setStyles] = useState<StyleConfig>({
    fontFamily: 'Inter',
    primaryColor: '#1e3a5f',
    secondaryColor: '#2d5a87',
  });
  const [image, setImage] = useState<UploadedImage | null>(null);

  const hasUnsavedChanges =
    markdown !== SAMPLE_MARKDOWN && markdown.trim() !== '';

  useEffect(() => {
    if (!hasUnsavedChanges) return;

    function warnBeforeLeaving(event: BeforeUnloadEvent) {
      event.preventDefault();
    }

    window.addEventListener('beforeunload', warnBeforeLeaving);
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving);
  }, [hasUnsavedChanges]);

  async function handleExport(format: ExportFormat) {
    setLoading(format);
    setError(null);
    setExported(null);

    try {
      checkTextLength(markdown);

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
        throw new Error(await getExportErrorMessage(response));
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `document.${format}`;
      a.click();
      URL.revokeObjectURL(url);
      setExported(format);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setLoading(null);
    }
  }

  return (
    <>
      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        <MarkdownEditor
          markdown={markdown}
          sampleMarkdown={SAMPLE_MARKDOWN}
          hasUnsavedChanges={hasUnsavedChanges}
          onMarkdownChange={setMarkdown}
          styles={styles}
          image={image}
          loading={loading}
          error={error}
          exported={exported}
          onExport={handleExport}
        />

        <div className="space-y-4">
          <StyleControls
            fonts={fonts}
            styles={styles}
            onStylesChange={setStyles}
          />
          <ImageUpload image={image} onImageChange={setImage} />
          <StylePreview styles={styles} />
        </div>
      </div>
    </>
  );
}
