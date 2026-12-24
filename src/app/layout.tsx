import type { Metadata } from 'next';
import { IBM_Plex_Mono } from 'next/font/google';
import './globals.css';

const mono = IBM_Plex_Mono({
  weight: ['400', '700'],
  subsets: ['latin'],
  variable: '--font-plex',
});

export const metadata: Metadata = {
  title: 'Markdown to PDF/DOCX Converter',
  description: 'Convert markdown with custom styling to PDF and DOCX',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${mono.variable} antialiased`}
    >
      <body>{children}</body>
    </html>
  );
}
