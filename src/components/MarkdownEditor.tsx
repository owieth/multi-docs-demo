import { ExportFormat, StyleConfig, UploadedImage } from '@/types';
import { Tabs } from '@base-ui/react/tabs';
import Image from 'next/image';
import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { ConfirmDialog } from './ConfirmDialog';
import { Spinner } from './icons/Spinner';
import { PreviewPane } from './PreviewPane';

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
  stylePanel?: React.ReactNode;
  imagePanel?: React.ReactNode;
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
  stylePanel,
  imagePanel,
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
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [replaceAction, setReplaceAction] = useState<ReplaceAction>('clear');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [split, setSplit] = useState(44);
  const [zoom, setZoom] = useState(100);
  const words = useMemo(() => {
    return markdown.match(/\S+/g)?.length ?? 0;
  }, [markdown]);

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
    <main className="flex min-h-dvh flex-col lg:h-dvh lg:min-h-96">
      <header className="sticky top-0 z-10 shrink-0 border-b border-zinc-700 bg-zinc-950">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-3 sm:px-6 sm:py-4">
          <h1 className="flex items-center gap-1 text-base font-bold sm:gap-2 sm:text-xl">
            <Image
              src="/icon.svg"
              width={32}
              height={32}
              alt=""
              className="size-6 sm:size-8"
            />
            multi_docs
          </h1>
          <div className="flex flex-wrap gap-2 sm:gap-3">
            {(['pdf', 'docx'] as const).map(format => (
              <button
                key={format}
                onClick={() => onExport(format)}
                aria-keyshortcuts={
                  format === 'pdf'
                    ? 'Control+Enter Meta+Enter'
                    : 'Control+Shift+Enter Meta+Shift+Enter'
                }
                disabled={loading !== null}
                aria-busy={loading === format}
                className="flex items-center gap-2 rounded border border-zinc-700 px-2 py-2 font-bold first:border-cyan-300 first:bg-cyan-300 first:text-cyan-950 enabled:hover:border-cyan-200 enabled:first:hover:bg-cyan-200 sm:px-4"
              >
                <span className="hidden sm:block">
                  {loading === format ? (
                    <Spinner />
                  ) : (
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      className="size-5"
                    >
                      <path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5" />
                    </svg>
                  )}
                </span>
                <span>
                  <span className="max-sm:sr-only">Export </span>
                  {format.toUpperCase()}
                </span>
                <kbd
                  aria-hidden="true"
                  className="hidden text-xs font-normal sm:inline"
                >
                  {modifierKey}
                  {format === 'docx' ? ' ⇧' : ''} ↵
                </kbd>
              </button>
            ))}
          </div>
        </div>
        {error && (
          <p
            role="alert"
            className="bg-zinc-800 px-4 py-2 text-pretty wrap-anywhere text-red-200"
          >
            <strong>Export error:</strong> {error}
          </p>
        )}
        <div role="status" className="bg-zinc-800 text-cyan-200">
          {loading && (
            <p className="px-4 py-2">Exporting {loading.toUpperCase()}…</p>
          )}
          {exported && (
            <p className="px-4 py-2 text-pretty">
              Your {exported.toUpperCase()} is ready and the download should
              start now. If it does not, check whether your browser blocked it.
            </p>
          )}
        </div>
      </header>
      <div
        className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[auto_1fr] lg:grid-cols-[var(--split)_1fr] lg:grid-rows-1"
        style={{ '--split': split + '%' } as React.CSSProperties}
      >
        <Tabs.Root
          defaultValue="Markdown"
          className="flex min-h-0 min-w-0 flex-col border-zinc-700 px-4 pb-3 lg:border-r lg:px-6 lg:pb-4"
        >
          <Tabs.List
            aria-label="Document tools"
            className="flex flex-wrap gap-x-5 border-b border-zinc-700 lg:gap-6"
          >
            {['Markdown', 'Style', 'Image'].map(name => (
              <Tabs.Tab
                key={name}
                value={name}
                className="border-b-2 border-transparent py-4 font-bold text-zinc-400 hover:text-white data-active:border-cyan-300 data-active:text-cyan-300"
              >
                {name}
                {name === 'Image' && image ? ' (1)' : ''}
              </Tabs.Tab>
            ))}
          </Tabs.List>
          <Tabs.Panel
            keepMounted
            value="Markdown"
            className="flex min-h-0 flex-1 flex-col hidden:hidden"
          >
            <textarea
              ref={textareaRef}
              aria-label="Markdown Editor"
              value={markdown}
              onChange={e => onMarkdownChange(e.target.value)}
              className="h-51 w-full resize-none py-3 leading-6 text-zinc-200 focus-visible:-outline-offset-2 lg:min-h-0 lg:flex-1 lg:py-6 lg:text-base lg:leading-7"
              placeholder="Enter your markdown here..."
            />
            <div className="flex flex-wrap items-center gap-2 border-t border-zinc-700 pt-1 text-zinc-400 lg:pt-3">
              <button
                onClick={() => requestReplace('clear')}
                disabled={!markdown}
                className="p-2 font-bold enabled:hover:text-cyan-300"
              >
                Clear
              </button>
              <button
                onClick={() => requestReplace('reset')}
                disabled={markdown === sampleMarkdown}
                className="p-2 font-bold enabled:hover:text-cyan-300"
              >
                Reset to sample
              </button>
              <span className="ml-auto text-xs">
                {words} {words === 1 ? 'word' : 'words'}
              </span>
            </div>
          </Tabs.Panel>
          <Tabs.Panel
            keepMounted
            value="Style"
            className="space-y-4 overflow-auto py-6"
          >
            {stylePanel}
          </Tabs.Panel>
          <Tabs.Panel keepMounted value="Image" className="overflow-auto py-6">
            {imagePanel}
          </Tabs.Panel>
        </Tabs.Root>
        <div className="flex min-h-0 min-w-0 flex-col bg-zinc-900">
          <div className="flex flex-wrap items-center gap-3 border-b border-zinc-700 px-4 py-2 lg:px-6 lg:py-3">
            <h2 className="font-bold text-cyan-300">
              <span aria-hidden="true">●</span> Live preview
            </h2>
            <label className="hidden items-center gap-2 text-xs text-zinc-400 lg:flex">
              Split
              <input
                aria-label="Editor split"
                className="w-24 accent-cyan-300"
                type="range"
                min="32"
                max="60"
                value={split}
                aria-valuetext={split + '% editor'}
                onChange={e => setSplit(e.target.valueAsNumber)}
              />
            </label>
            <div className="ml-auto flex items-center gap-3">
              <button
                className="rounded border border-zinc-500 px-3 py-1 hover:border-cyan-300"
                disabled={zoom === 60}
                aria-label="Zoom out"
                onClick={() => setZoom(zoom - 10)}
              >
                −
              </button>
              <output aria-label="Preview zoom">{zoom}%</output>
              <button
                className="rounded border border-zinc-500 px-3 py-1 hover:border-cyan-300"
                disabled={zoom === 140}
                aria-label="Zoom in"
                onClick={() => setZoom(zoom + 10)}
              >
                +
              </button>
            </div>
          </div>
          <section
            aria-label="Preview"
            tabIndex={0}
            className="min-h-0 flex-1 overflow-auto bg-[url(/dots.svg)] p-4 focus-visible:-outline-offset-2 lg:p-8"
          >
            <div
              className="mx-auto min-h-full max-w-160 bg-white p-5 text-zinc-900 lg:p-8 xl:p-12"
              style={{ zoom: zoom / 100 }}
            >
              <PreviewPane markdown={markdown} styles={styles} image={image} />
            </div>
          </section>
        </div>
      </div>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        {...REPLACE_ACTIONS[replaceAction]}
        onConfirm={() => replaceText(replaceAction)}
        confirmFocusRef={textareaRef}
      />
    </main>
  );
}
