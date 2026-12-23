import { StyleConfig } from '@/types';
import { GoogleFont } from './GoogleFont';

interface StylePreviewProps {
  styles: StyleConfig;
}

export function StylePreview({ styles }: StylePreviewProps) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
      <GoogleFont family={styles.fontFamily} />
      <label className="mb-3 block text-sm font-medium text-zinc-700">
        Style Preview
      </label>
      <div className="space-y-2 rounded-md border border-zinc-200 p-3">
        <h1
          style={{
            fontFamily: `'${styles.fontFamily}', sans-serif`,
            color: styles.primaryColor,
            fontSize: '18px',
            fontWeight: 700,
          }}
        >
          Heading 1
        </h1>
        <h2
          style={{
            fontFamily: `'${styles.fontFamily}', sans-serif`,
            color: styles.secondaryColor,
            fontSize: '14px',
            fontWeight: 600,
          }}
        >
          Heading 2
        </h2>
        <p
          style={{
            fontFamily: `'${styles.fontFamily}', sans-serif`,
            fontSize: '12px',
            color: '#1a1a1a',
          }}
        >
          Body text example
        </p>
        <ul
          className="list-disc pl-5"
          style={{
            fontFamily: `'${styles.fontFamily}', sans-serif`,
            fontSize: '12px',
            color: '#1a1a1a',
          }}
        >
          <li>List item</li>
        </ul>
        <pre
          className="overflow-x-auto rounded-md p-3 font-mono"
          style={{
            fontSize: '11px',
            color: '#1a1a1a',
            backgroundColor: '#f4f4f5',
          }}
        >
          <code>const code = true;</code>
        </pre>
        <blockquote
          className="pl-3 italic"
          style={{
            fontFamily: `'${styles.fontFamily}', sans-serif`,
            fontSize: '12px',
            color: '#4a4a4a',
            borderLeft: `4px solid ${styles.secondaryColor}`,
          }}
        >
          Blockquote
        </blockquote>
      </div>
    </div>
  );
}
