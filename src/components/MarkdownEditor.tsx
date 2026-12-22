import { ExportFormat, StyleConfig, UploadedImage } from '@/types';
import dynamic from 'next/dynamic';
import {
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { flushSync } from 'react-dom';
import { ConfirmDialog } from './ConfirmDialog';
import { DocIcon } from './icons/DocIcon';
import { PDFIcon } from './icons/PDFIcon';
import { Spinner } from './icons/Spinner';

const MarkdownPreview = dynamic(
  () => import('./MarkdownPreview').then(module => module.MarkdownPreview),
  {
    ssr: false,
    loading: () => <p className="text-sm text-zinc-600">Loading preview…</p>,
  }
);

const REPLACE_ACTIONS = {
  clear: {
    title: 'Clear the editor?',
    description:
      'This deletes your text. You cannot undo it, and an export does not keep the markdown.',
    confirmLabel: 'Clear text',
  },
  reset: {
    title: 'Reset to the sample?',
    description:
      'This replaces your text with the sample document. You cannot undo it, and an export does not keep the markdown.',
    confirmLabel: 'Replace text',
  },
};

const subscribeToNothing = () => () => {};

function useModifierKeyLabel() {
  return useSyncExternalStore(
    subscribeToNothing,
    () => (/Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘' : 'Ctrl'),
    () => 'Ctrl'
  );
}

type ReplaceAction = keyof typeof REPLACE_ACTIONS;

interface MarkdownEditorProps {
  markdown: string;
  sampleMarkdown: string;
  hasUnsavedChanges: boolean;
  onMarkdownChange: (markdown: string) => void;
  styles: StyleConfig;
  image: UploadedImage | null;
  loading: ExportFormat | null;
  error: string | null;
  exported: ExportFormat | null;
  onExport: (format: ExportFormat) => void;
}

export function MarkdownEditor({
  markdown,
  sampleMarkdown,
  hasUnsavedChanges,
  onMarkdownChange,
  styles,
  image,
  loading,
  error,
  exported,
  onExport,
}: MarkdownEditorProps) {
  const textareaId = useId();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [replaceAction, setReplaceAction] = useState<ReplaceAction>('clear');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [showPreview, setShowPreview] = useState(false);

  const modifierKey = useModifierKeyLabel();

  const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
    const isShortcut =
      event.key === 'Enter' &&
      (event.metaKey || event.ctrlKey) &&
      !event.altKey &&
      !event.isComposing;
    if (!isShortcut || confirmOpen) return;

    event.preventDefault();
    if (loading !== null || event.repeat) return;

    onExport(event.shiftKey ? 'docx' : 'pdf');
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => handleShortcut(event);

    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  function replaceText(action: ReplaceAction) {
    // On small screens the preview hides the textarea, which gets focus next
    if (textareaRef.current?.offsetParent === null) {
      flushSync(() => setShowPreview(false));
    }
    onMarkdownChange(action === 'clear' ? '' : sampleMarkdown);
  }

  function requestReplace(action: ReplaceAction) {
    if (hasUnsavedChanges) {
      setReplaceAction(action);
      setConfirmOpen(true);
      return;
    }

    replaceText(action);
    textareaRef.current?.focus();
  }

  return (
    <div className="min-w-0 rounded-lg border border-zinc-200 bg-white shadow-sm">
      <div className="border-b border-zinc-200 p-4">
        <div className="flex items-center justify-between">
          <label
            htmlFor={textareaId}
            className="text-sm font-medium text-zinc-700"
          >
            Markdown Editor
          </label>
          <div className="flex gap-3">
            <button
              onClick={() => onExport('pdf')}
              aria-keyshortcuts="Control+Enter Meta+Enter"
              disabled={loading !== null}
              className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading === 'pdf' ? <Spinner /> : <PDFIcon />}
              Export PDF
            </button>
            <button
              onClick={() => onExport('docx')}
              aria-keyshortcuts="Control+Shift+Enter Meta+Shift+Enter"
              disabled={loading !== null}
              className="inline-flex items-center gap-2 rounded-md bg-zinc-800 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-zinc-900 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading === 'docx' ? <Spinner /> : <DocIcon />}
              Export DOCX
            </button>
          </div>
        </div>

        {error && (
          <p
            role="alert"
            className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-pretty text-red-700"
          >
            {error}
          </p>
        )}

        {/* Always mounted: screen readers only announce changes inside it */}
        <div role="status">
          {exported && (
            <p className="mt-3 rounded-md bg-green-50 px-3 py-2 text-sm text-pretty text-green-800">
              Your {exported.toUpperCase()} is ready and the download should
              start now. If it does not, check whether your browser blocked it.
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1 border-b border-zinc-200 px-2 py-1">
        <button
          type="button"
          onClick={() => requestReplace('clear')}
          disabled={markdown === ''}
          className="rounded-md px-2 py-1.5 text-sm text-zinc-700 transition-colors enabled:hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Clear
        </button>
        <button
          type="button"
          onClick={() => requestReplace('reset')}
          disabled={markdown === sampleMarkdown}
          className="rounded-md px-2 py-1.5 text-sm text-zinc-700 transition-colors enabled:hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Reset to sample
        </button>
        <button
          type="button"
          aria-pressed={showPreview}
          onClick={() => setShowPreview(!showPreview)}
          className="rounded-md px-2 py-1.5 text-sm text-zinc-700 transition-colors hover:bg-zinc-100 aria-pressed:bg-zinc-200"
        >
          Preview
        </button>
        <p className="ml-auto flex flex-wrap gap-x-3 px-2 py-1.5 text-xs text-zinc-600 pointer-coarse:hidden">
          <span>
            PDF: <kbd className="font-sans">{modifierKey}+Enter</kbd>
          </span>
          <span>
            DOCX: <kbd className="font-sans">{modifierKey}+Shift+Enter</kbd>
          </span>
        </p>
      </div>

      <div
        data-preview={showPreview || undefined}
        className="group data-preview:md:grid data-preview:md:grid-cols-2"
      >
        <textarea
          ref={textareaRef}
          id={textareaId}
          value={markdown}
          onChange={e => onMarkdownChange(e.target.value)}
          className="block h-[300px] w-full resize-none rounded-b-lg p-4 font-mono text-sm text-zinc-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 group-data-preview:max-md:hidden lg:h-[500px]"
          placeholder="Enter your markdown here..."
        />

        {showPreview && (
          <section
            aria-label="Preview"
            tabIndex={0}
            className="h-[60dvh] overflow-auto rounded-b-lg p-4 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-hidden focus-visible:ring-inset md:h-0 md:min-h-full md:border-l md:border-zinc-200"
          >
            <MarkdownPreview
              markdown={markdown}
              styles={styles}
              image={image}
            />
          </section>
        )}
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        {...REPLACE_ACTIONS[replaceAction]}
        onConfirm={() => replaceText(replaceAction)}
        confirmFocusRef={textareaRef}
      />
    </div>
  );
}
