import { StyleConfig, UploadedImage } from '@/types';
import {
  lazy,
  Suspense,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';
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

const subscribeToNothing = () => () => {};

const loading = <p className="text-sm text-zinc-600">Loading preview…</p>;

function PreviewRenderer(props: PreviewPaneProps) {
  // Remounting after an error discards React's cached lazy rejection.
  const [MarkdownPreview] = useState(loadMarkdownPreview);
  return (
    <Suspense fallback={loading}>
      <MarkdownPreview {...props} />
    </Suspense>
  );
}

export function PreviewPane({ markdown, styles, image }: PreviewPaneProps) {
  const settledMarkdown = useSettledText(markdown);
  const isBrowser = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false
  );
  if (!isBrowser) return loading;

  return (
    <PreviewErrorBoundary resetKey={settledMarkdown}>
      <PreviewRenderer
        markdown={settledMarkdown}
        styles={styles}
        image={image}
      />
    </PreviewErrorBoundary>
  );
}
