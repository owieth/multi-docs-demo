import { renderMarkdownPreview } from '@/lib/markdownPreview';
import { StyleConfig, UploadedImage } from '@/types';
import { CSSProperties, useDeferredValue, useMemo } from 'react';
import css from './MarkdownPreview.module.css';

interface MarkdownPreviewProps {
  markdown: string;
  styles: StyleConfig;
  image: UploadedImage | null;
}

export function MarkdownPreview({
  markdown,
  styles,
  image,
}: MarkdownPreviewProps) {
  const deferredMarkdown = useDeferredValue(markdown);
  const html = useMemo(
    () => renderMarkdownPreview(deferredMarkdown, image),
    [deferredMarkdown, image]
  );

  if (html.trim() === '') {
    return (
      <p className="text-sm text-zinc-600">
        Nothing to preview yet. Write some markdown in the editor.
      </p>
    );
  }

  return (
    <>
      <link
        rel="stylesheet"
        href={`https://fonts.googleapis.com/css2?family=${encodeURIComponent(styles.fontFamily)}:wght@400;500;600;700&display=swap`}
      />
      <div
        className={css.preview}
        style={
          {
            fontFamily: `'${styles.fontFamily}', sans-serif`,
            '--preview-primary': styles.primaryColor,
            '--preview-secondary': styles.secondaryColor,
          } as CSSProperties
        }
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </>
  );
}
