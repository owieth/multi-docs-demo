import { ExportFormat } from '@/types';
import { useId } from 'react';
import { DocIcon } from './icons/DocIcon';
import { PDFIcon } from './icons/PDFIcon';
import { Spinner } from './icons/Spinner';

interface MarkdownEditorProps {
  markdown: string;
  onMarkdownChange: (markdown: string) => void;
  loading: ExportFormat | null;
  error: string | null;
  exported: ExportFormat | null;
  onExport: (format: ExportFormat) => void;
}

export function MarkdownEditor({
  markdown,
  onMarkdownChange,
  loading,
  error,
  exported,
  onExport,
}: MarkdownEditorProps) {
  const textareaId = useId();

  return (
    <div className="rounded-lg border border-zinc-200 bg-white shadow-sm">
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
              disabled={loading !== null}
              className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading === 'pdf' ? <Spinner /> : <PDFIcon />}
              Export PDF
            </button>
            <button
              onClick={() => onExport('docx')}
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

      <textarea
        id={textareaId}
        value={markdown}
        onChange={e => onMarkdownChange(e.target.value)}
        className="block h-[300px] w-full resize-none rounded-b-lg p-4 font-mono text-sm text-zinc-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 lg:h-[500px]"
        placeholder="Enter your markdown here..."
      />
    </div>
  );
}
