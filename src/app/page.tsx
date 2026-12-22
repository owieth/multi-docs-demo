import { DocumentConverter } from '@/components/DocumentConverter';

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

export default function Home() {
  return (
    <div className="min-h-dvh bg-zinc-50 p-8">
      <div className="mx-auto max-w-5xl">
        <header className="mb-8">
          <h1 className="text-2xl font-semibold text-balance text-zinc-900">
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
