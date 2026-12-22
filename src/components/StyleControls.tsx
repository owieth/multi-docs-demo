import { FontOption, StyleConfig } from '@/types';

interface StyleControlsProps {
  fonts: FontOption[];
  styles: StyleConfig;
  onStylesChange: (styles: StyleConfig) => void;
}

export function StyleControls({
  fonts,
  styles,
  onStylesChange,
}: StyleControlsProps) {
  return (
    <>
      {/* Font Selector */}
      <div className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
        <label className="mb-2 block text-sm font-medium text-zinc-700">
          Font Family
        </label>
        <select
          value={styles.fontFamily}
          onChange={e =>
            onStylesChange({ ...styles, fontFamily: e.target.value })
          }
          className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
        >
          {fonts.map(font => (
            <option key={font.value} value={font.value}>
              {font.name}
            </option>
          ))}
        </select>
      </div>

      {/* Color Pickers */}
      <div className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
        <div className="mb-4">
          <label className="mb-2 block text-sm font-medium text-zinc-700">
            H1 Color (Primary)
          </label>
          <div className="flex items-center gap-3">
            <input
              type="color"
              value={styles.primaryColor}
              onChange={e =>
                onStylesChange({ ...styles, primaryColor: e.target.value })
              }
              className="size-10 cursor-pointer rounded border border-zinc-300"
            />
            <input
              type="text"
              value={styles.primaryColor}
              onChange={e =>
                onStylesChange({ ...styles, primaryColor: e.target.value })
              }
              className="flex-1 rounded-md border border-zinc-300 bg-white px-3 py-2 font-mono text-sm text-zinc-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>
        </div>

        <div>
          <label className="mb-2 block text-sm font-medium text-zinc-700">
            H2 Color (Secondary)
          </label>
          <div className="flex items-center gap-3">
            <input
              type="color"
              value={styles.secondaryColor}
              onChange={e =>
                onStylesChange({ ...styles, secondaryColor: e.target.value })
              }
              className="size-10 cursor-pointer rounded border border-zinc-300"
            />
            <input
              type="text"
              value={styles.secondaryColor}
              onChange={e =>
                onStylesChange({ ...styles, secondaryColor: e.target.value })
              }
              className="flex-1 rounded-md border border-zinc-300 bg-white px-3 py-2 font-mono text-sm text-zinc-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>
        </div>
      </div>
    </>
  );
}
