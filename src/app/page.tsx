import { DocumentConverter } from '@/components/DocumentConverter';
import { FONTS } from '@/lib/constants';

export default function Home() {
  return (
    <div className="min-h-dvh bg-zinc-50 p-8">
      <div className="mx-auto max-w-5xl">
        <header className="mb-8">
          <h1 className="text-3xl font-bold text-balance text-zinc-900">
            Markdown to PDF/DOCX
          </h1>
          <p className="mt-1 text-pretty text-zinc-600">
            Convert markdown with custom styling to identical PDF and DOCX
            output
          </p>
        </header>

        <DocumentConverter fonts={FONTS} />

        <footer className="mt-6 text-center text-sm text-zinc-500">
          Using Pandoc for conversion
        </footer>
      </div>
    </div>
  );
}
