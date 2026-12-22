import { FontOption, StyleConfig } from '@/types';
import { ColorField } from './ColorField';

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
        <label
          htmlFor="font-family"
          className="mb-2 block text-sm font-medium text-zinc-700"
        >
          Font Family
        </label>
        <select
          id="font-family"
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
      <div className="space-y-4 rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
        <ColorField
          id="primary-color"
          label="H1 Color (Primary)"
          pickerLabel="Pick primary heading color"
          value={styles.primaryColor}
          onChange={primaryColor => onStylesChange({ ...styles, primaryColor })}
        />
        <ColorField
          id="secondary-color"
          label="H2 Color (Secondary)"
          pickerLabel="Pick secondary heading color"
          value={styles.secondaryColor}
          onChange={secondaryColor =>
            onStylesChange({ ...styles, secondaryColor })
          }
        />
      </div>
    </>
  );
}
