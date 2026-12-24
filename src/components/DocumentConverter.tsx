'use client';

import { getExportErrorMessage } from '@/lib/exportError';
import { checkTextLength } from '@/lib/text-limit';
import { ExportFormat, StyleConfig, UploadedImage } from '@/types';
import { useEffect, useState } from 'react';
import { ImageUpload } from './ImageUpload';
import { MarkdownEditor } from './MarkdownEditor';
import { StyleControls } from './StyleControls';
import { StylePreview } from './StylePreview';

const SAMPLE_MARKDOWN = `# Field notes

A short guide to keeping a useful record of a day outdoors.

## Before you leave

Choose one question for the walk. A narrow focus makes small changes easier to spot.

[IMAGE_PLACEHOLDER]

## At the trailhead

- Record the time and weather.
- Sketch a landmark you can find again.
- Note the first sound you hear.

## Back at home

> Return to the same place in a month. What changed?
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
      stylePanel={
        <>
          <StyleControls
            fonts={fonts}
            styles={styles}
            onStylesChange={setStyles}
          />
          <StylePreview styles={styles} />
        </>
      }
      imagePanel={<ImageUpload image={image} onImageChange={setImage} />}
    />
  );
}
