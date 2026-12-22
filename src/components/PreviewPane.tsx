import { StyleConfig, UploadedImage } from '@/types';
import { lazy, Suspense, useEffect, useState } from 'react';
import { PreviewErrorBoundary } from './PreviewErrorBoundary';

const LONG_TEXT_LENGTH = 20_000;
const TYPING_PAUSE_MS = 300;

function loadMarkdownPreview() {
  return lazy(() =>
    import('./MarkdownPreview').then(module => ({
      default: module.MarkdownPreview,
    }))
  );
}

function useSettledText(text: string) {
  const [settledText, setSettledText] = useState(text);

  useEffect(() => {
    const delay = text.length > LONG_TEXT_LENGTH ? TYPING_PAUSE_MS : 0;
    const timeout = setTimeout(() => setSettledText(text), delay);
    return () => clearTimeout(timeout);
  }, [text]);

  return settledText;
}

interface PreviewPaneProps {
  markdown: string;
  styles: StyleConfig;
  image: UploadedImage | null;
}

export function PreviewPane({ markdown, styles, image }: PreviewPaneProps) {
  // React keeps a failed import, so every opened preview gets its own
  const [MarkdownPreview] = useState(loadMarkdownPreview);
  const settledMarkdown = useSettledText(markdown);

  return (
    <PreviewErrorBoundary resetKey={settledMarkdown}>
      <Suspense
        fallback={<p className="text-sm text-zinc-600">Loading preview…</p>}
      >
        <MarkdownPreview
          markdown={settledMarkdown}
          styles={styles}
          image={image}
        />
      </Suspense>
    </PreviewErrorBoundary>
  );
}
